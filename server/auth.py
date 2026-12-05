from __future__ import annotations

from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from config import GOOGLE_CLIENT_ID, JWT_SECRET
from database import get_db
from logging_config import get_audit_logger
from models.user import AllowedUser

audit = get_audit_logger()

JWT_ALGORITHM = "HS256"
JWT_EXPIRY_DAYS = 7


def create_jwt(email: str, name: str, role: str) -> str:
    """Create a JWT token with 7-day expiry."""
    payload = {
        "sub": email,
        "name": name,
        "role": role,
        "iat": datetime.now(timezone.utc),
        "exp": datetime.now(timezone.utc) + timedelta(days=JWT_EXPIRY_DAYS),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def decode_jwt(token: str) -> dict:
    """Decode and validate a JWT token."""
    try:
        return jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        audit.warning("JWT_EXPIRED token presented")
        raise HTTPException(401, detail="Token expired")
    except jwt.InvalidTokenError:
        audit.warning("JWT_INVALID token presented")
        raise HTTPException(401, detail="Invalid token")


def get_current_user(
    request: Request,
    db: Session = Depends(get_db),
) -> AllowedUser:
    """Authenticate via Bearer token, then the JWT session cookie.

    Returns the AllowedUser record for the authenticated user.
    """
    # Try Authorization: Bearer header first (mobile clients)
    auth_header = request.headers.get("Authorization", "")
    token: str | None = None
    if auth_header.startswith("Bearer "):
        token = auth_header[7:]

    # Fall back to JWT cookie (web clients)
    if not token:
        token = request.cookies.get("session_token")

    if token:
        payload = decode_jwt(token)
        email = payload.get("sub", "")
        user = db.query(AllowedUser).filter(AllowedUser.email == email).first()
        if user:
            return user
        audit.warning("AUTH_DENIED email=%s reason=not_in_allowlist", email)
        raise HTTPException(401, detail="User not found in allowlist")

    audit.warning("AUTH_MISSING no bearer token or session cookie")
    raise HTTPException(401, detail="Not authenticated")


def require_admin(
    user: AllowedUser = Depends(get_current_user),
) -> AllowedUser:
    """Require admin role."""
    if user.role != "admin":
        audit.warning(
            "ADMIN_DENIED email=%s role=%s", user.email, user.role,
        )
        raise HTTPException(403, detail="Admin access required")
    return user
