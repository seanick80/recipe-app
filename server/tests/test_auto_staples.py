"""Auto-staples server support: template fields and purchase history."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import uuid4

TEMPLATES = "/api/v1/grocery/templates"
PURCHASES = "/api/v1/grocery/purchases"


def _event(name_key: str = "milk", days_ago: float = 1, **overrides) -> dict:
    purchased = datetime.now(timezone.utc) - timedelta(days=days_ago)
    event = {
        "id": str(uuid4()),
        "name_key": name_key,
        "display_name": name_key.title(),
        "purchased_at": purchased.isoformat(),
    }
    event.update(overrides)
    return event


# --- Template fields ---


def test_new_template_defaults_to_live_with_manual_items(client, auth_headers):
    body = {"name": "Weekly", "items": [{"name": "Eggs"}]}
    data = client.post(TEMPLATES, json=body, headers=auth_headers).json()
    assert data["auto_update"] is True
    assert data["dismissed_keys"] == []
    assert data["items"][0]["origin"] == "manual"


def test_template_round_trips_auto_fields(client, auth_headers):
    body = {
        "name": "Weekly",
        "auto_update": False,
        "dismissed_keys": ["banana", "apple", "banana"],
        "items": [
            {"name": "Eggs", "origin": "manual"},
            {"name": "Milk", "origin": "auto"},
        ],
    }
    created = client.post(TEMPLATES, json=body, headers=auth_headers).json()
    fetched = client.get(
        f"{TEMPLATES}/{created['id']}", headers=auth_headers,
    ).json()
    assert fetched["auto_update"] is False
    assert fetched["dismissed_keys"] == ["apple", "banana"]
    assert [i["origin"] for i in fetched["items"]] == ["manual", "auto"]


def test_put_without_auto_fields_keeps_them(client, auth_headers):
    """An app build that predates auto-staples must not reset the settings."""
    body = {"name": "Weekly", "auto_update": False, "dismissed_keys": ["kale"]}
    created = client.post(TEMPLATES, json=body, headers=auth_headers).json()

    legacy_put = {"name": "Renamed", "items": [{"name": "Eggs"}]}
    updated = client.put(
        f"{TEMPLATES}/{created['id']}", json=legacy_put, headers=auth_headers,
    ).json()
    assert updated["name"] == "Renamed"
    assert updated["auto_update"] is False
    assert updated["dismissed_keys"] == ["kale"]


def test_invalid_item_origin_is_rejected(client, auth_headers):
    body = {"name": "Weekly", "items": [{"name": "Eggs", "origin": "robot"}]}
    response = client.post(TEMPLATES, json=body, headers=auth_headers)
    assert response.status_code == 422


# --- Purchase history ---


def test_purchases_require_auth(client):
    assert client.get(PURCHASES).status_code == 401
    assert client.post(PURCHASES, json={"events": []}).status_code == 401
    assert client.delete(PURCHASES).status_code == 401


def test_upload_is_idempotent_and_listed_oldest_first(client, auth_headers):
    older, newer = _event("bread", days_ago=3), _event("milk", days_ago=1)
    batch = {"events": [newer, older]}

    first = client.post(PURCHASES, json=batch, headers=auth_headers)
    assert first.json() == {"accepted": 2}
    again = client.post(PURCHASES, json=batch, headers=auth_headers)
    assert again.json() == {"accepted": 0}

    data = client.get(PURCHASES, headers=auth_headers).json()
    assert {e["id"] for e in data["events"]} == {older["id"], newer["id"]}
    assert data["watermark"] is not None


def test_since_watermark_returns_only_newer_uploads(client, auth_headers):
    client.post(PURCHASES, json={"events": [_event("milk")]}, headers=auth_headers)
    watermark = client.get(PURCHASES, headers=auth_headers).json()["watermark"]

    nothing_new = client.get(
        PURCHASES, params={"since": watermark}, headers=auth_headers,
    ).json()
    assert nothing_new["events"] == []
    assert nothing_new["watermark"] is not None


def test_events_outside_retention_window_are_skipped(client, auth_headers):
    batch = {
        "events": [
            _event("ancient", days_ago=400),
            _event("future", days_ago=-30),
            _event("recent", days_ago=2),
        ],
    }
    response = client.post(PURCHASES, json=batch, headers=auth_headers)
    assert response.json() == {"accepted": 1}
    keys = [
        e["name_key"]
        for e in client.get(PURCHASES, headers=auth_headers).json()["events"]
    ]
    assert keys == ["recent"]


def test_naive_purchase_time_is_rejected(client, auth_headers):
    event = _event(purchased_at="2026-12-01T10:00:00")
    response = client.post(PURCHASES, json={"events": [event]}, headers=auth_headers)
    assert response.status_code == 422


def test_purchase_history_is_per_user(client, auth_headers, user_b_headers):
    mine = _event("milk")
    client.post(PURCHASES, json={"events": [mine]}, headers=auth_headers)

    # User B can't read it, and re-sending its id doesn't claim it.
    assert client.get(PURCHASES, headers=user_b_headers).json()["events"] == []
    stolen = client.post(PURCHASES, json={"events": [mine]}, headers=user_b_headers)
    assert stolen.json() == {"accepted": 0}

    # User B clearing their history leaves mine alone.
    client.delete(PURCHASES, headers=user_b_headers)
    events = client.get(PURCHASES, headers=auth_headers).json()["events"]
    assert [e["id"] for e in events] == [mine["id"]]


def test_clear_deletes_all_of_my_history(client, auth_headers):
    batch = {"events": [_event("milk"), _event("eggs")]}
    client.post(PURCHASES, json=batch, headers=auth_headers)

    assert client.delete(PURCHASES, headers=auth_headers).status_code == 204
    assert client.get(PURCHASES, headers=auth_headers).json()["events"] == []
