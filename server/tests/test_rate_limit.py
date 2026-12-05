from __future__ import annotations

from collections.abc import Iterator
from uuid import uuid4

import pytest
from starlette.requests import Request

from rate_limit import client_ip, limiter


def _request(headers: dict[str, str], peer: str = "169.254.1.1") -> Request:
    scope = {
        "type": "http",
        "headers": [(k.lower().encode(), v.encode()) for k, v in headers.items()],
        "client": (peer, 12345),
    }
    return Request(scope)


def test_client_ip_uses_last_forwarded_hop() -> None:
    request = _request({"X-Forwarded-For": "6.6.6.6, 203.0.113.7"})
    assert client_ip(request) == "203.0.113.7"


def test_client_ip_ignores_forged_leading_entries() -> None:
    forged = _request({"X-Forwarded-For": "1.1.1.1, 2.2.2.2, 203.0.113.7"})
    assert client_ip(forged) == "203.0.113.7"


def test_client_ip_falls_back_to_socket_peer() -> None:
    assert client_ip(_request({})) == "169.254.1.1"


@pytest.fixture
def enabled_limiter() -> Iterator[None]:
    limiter.reset()
    limiter.enabled = True
    yield
    limiter.enabled = False
    limiter.reset()


def test_one_client_hitting_the_limit_does_not_block_another(
    client, enabled_limiter,
) -> None:
    url = f"/api/v1/recipes/{uuid4()}/public"  # limited to 120/minute
    abuser = {"X-Forwarded-For": "203.0.113.7"}
    for _ in range(120):
        assert client.get(url, headers=abuser).status_code == 404
    assert client.get(url, headers=abuser).status_code == 429

    bystander = {"X-Forwarded-For": "198.51.100.9"}
    assert client.get(url, headers=bystander).status_code == 404
