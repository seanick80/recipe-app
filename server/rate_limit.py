from __future__ import annotations

import os

from fastapi import Request
from slowapi import Limiter
from slowapi.util import get_remote_address


def client_ip(request: Request) -> str:
    """Return the caller's IP for rate limiting.

    Behind Cloud Run the socket peer is Google's proxy, shared by every caller.
    Google appends the real client IP as the last X-Forwarded-For entry; earlier
    entries come from the client and can be forged, so only the last one is used.
    """
    forwarded = request.headers.get("x-forwarded-for", "")
    last_hop = forwarded.rsplit(",", 1)[-1].strip()
    return last_hop or get_remote_address(request)


limiter = Limiter(
    key_func=client_ip,
    enabled=os.environ.get("RATE_LIMIT_ENABLED", "1") != "0",
)
