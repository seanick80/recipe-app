"""Grocery data is scoped to the signed-in user (issue #40).

`auth_headers` (API key) authenticates as the admin; `user_b_headers` is a
second allowlisted user. Another user's rows must read as 404, never leak.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

BASE = "/api/v1/grocery"


def _make_list_with_item(client: TestClient, headers: dict[str, str]) -> tuple[str, str]:
    list_id = client.post(f"{BASE}/lists", json={"name": "Mine"}, headers=headers).json()["id"]
    item = client.post(
        f"{BASE}/lists/{list_id}/items",
        json={"name": "Milk", "quantity": 1, "unit": "", "category": "Dairy"},
        headers=headers,
    )
    assert item.status_code == 201
    return list_id, item.json()["id"]


def _make_template(client: TestClient, headers: dict[str, str]) -> str:
    resp = client.post(
        f"{BASE}/templates",
        json={"name": "Staples", "sort_order": 0, "items": []},
        headers=headers,
    )
    assert resp.status_code == 201
    return resp.json()["id"]


@pytest.mark.parametrize(
    "path",
    ["/lists", "/lists?fields=id,updated_at", "/templates", "/templates?fields=id,updated_at"],
)
def test_reads_require_auth(client: TestClient, path: str) -> None:
    assert client.get(f"{BASE}{path}").status_code == 401


def test_get_by_id_requires_auth(client: TestClient, auth_headers: dict[str, str]) -> None:
    list_id, _ = _make_list_with_item(client, auth_headers)
    template_id = _make_template(client, auth_headers)
    assert client.get(f"{BASE}/lists/{list_id}").status_code == 401
    assert client.get(f"{BASE}/templates/{template_id}").status_code == 401


def test_listings_only_show_own_rows(
    client: TestClient,
    auth_headers: dict[str, str],
    user_b_headers: dict[str, str],
) -> None:
    admin_list, _ = _make_list_with_item(client, auth_headers)
    admin_template = _make_template(client, auth_headers)
    b_list, _ = _make_list_with_item(client, user_b_headers)
    b_template = _make_template(client, user_b_headers)

    for headers, own_list, other_list in (
        (auth_headers, admin_list, b_list),
        (user_b_headers, b_list, admin_list),
    ):
        full = {gl["id"] for gl in client.get(f"{BASE}/lists", headers=headers).json()}
        sync = {
            r["id"]
            for r in client.get(f"{BASE}/lists?fields=id,updated_at", headers=headers).json()
        }
        assert full == sync == {own_list}
        assert other_list not in full

    admin_templates = {t["id"] for t in client.get(f"{BASE}/templates", headers=auth_headers).json()}
    b_templates = {
        r["id"]
        for r in client.get(f"{BASE}/templates?fields=id,updated_at", headers=user_b_headers).json()
    }
    assert admin_templates == {admin_template}
    assert b_templates == {b_template}


def test_other_users_list_and_items_are_not_found(
    client: TestClient,
    auth_headers: dict[str, str],
    user_b_headers: dict[str, str],
) -> None:
    list_id, item_id = _make_list_with_item(client, auth_headers)
    h = user_b_headers

    assert client.get(f"{BASE}/lists/{list_id}", headers=h).status_code == 404
    assert client.patch(f"{BASE}/lists/{list_id}/archive", headers=h).status_code == 404
    assert client.patch(f"{BASE}/lists/{list_id}/restore", headers=h).status_code == 404
    assert (
        client.post(f"{BASE}/lists/{list_id}/items", json={"name": "Eggs"}, headers=h).status_code
        == 404
    )
    assert client.patch(f"{BASE}/items/{item_id}/toggle", headers=h).status_code == 404
    assert (
        client.patch(f"{BASE}/items/{item_id}", json={"name": "Hacked"}, headers=h).status_code
        == 404
    )
    assert client.delete(f"{BASE}/items/{item_id}", headers=h).status_code == 404
    assert client.delete(f"{BASE}/lists/{list_id}", headers=h).status_code == 404

    # The owner's data is untouched.
    owned = client.get(f"{BASE}/lists/{list_id}", headers=auth_headers).json()
    assert owned["archived_at"] is None
    assert [(i["id"], i["name"], i["is_checked"]) for i in owned["items"]] == [
        (item_id, "Milk", False),
    ]


def test_other_users_template_is_not_found(
    client: TestClient,
    auth_headers: dict[str, str],
    user_b_headers: dict[str, str],
) -> None:
    template_id = _make_template(client, auth_headers)
    h = user_b_headers
    replace = {"name": "Hacked", "sort_order": 0, "items": []}

    assert client.get(f"{BASE}/templates/{template_id}", headers=h).status_code == 404
    assert client.put(f"{BASE}/templates/{template_id}", json=replace, headers=h).status_code == 404
    assert client.delete(f"{BASE}/templates/{template_id}", headers=h).status_code == 404
    owned = client.get(f"{BASE}/templates/{template_id}", headers=auth_headers).json()
    assert owned["name"] == "Staples"
