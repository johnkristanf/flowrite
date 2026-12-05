"""
JWT verification using Supabase Auth asymmetric Signing Keys (JWKS).

Supabase signs user access tokens with asymmetric keys (e.g. ES256) published at
`{SUPABASE_URL}/auth/v1/.well-known/jwks.json`.

Verification flow:
  - decode_supabase_token() verifies signature, issuer, and expiry locally using JWKS
  - verify_supabase_user() in services/supabase.py falls back to Supabase Auth API
    using `SUPABASE_SECRET_KEY` (`sb_secret_...`) or `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`)
"""

from __future__ import annotations

from functools import lru_cache
import logging
from typing import Any

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from constants.auth import SUPABASE_JWT_ALGORITHMS
from core.config import settings

logger = logging.getLogger(__name__)

bearer_scheme = HTTPBearer(auto_error=False)


@lru_cache(maxsize=4)
def _get_jwks_client(jwks_url: str) -> jwt.PyJWKClient:
    return jwt.PyJWKClient(jwks_url, cache_keys=True)


def decode_supabase_token(access_token: str) -> dict[str, Any] | None:
    """
    Verifies and decodes a Supabase JWT locally via the project's JWKS endpoint.
    Returns the payload dict on success, None on any failure.
    """
    if not settings.SUPABASE_URL:
        logger.debug("SUPABASE_URL not set; skipping local JWKS verification")
        return None

    try:
        alg = jwt.get_unverified_header(access_token).get("alg")
    except jwt.InvalidTokenError as exc:
        logger.warning("Supabase JWT header invalid: %s", exc)
        return None

    if alg not in SUPABASE_JWT_ALGORITHMS:
        logger.warning("Unsupported Supabase JWT algorithm: %s", alg)
        return None

    base_auth_url = f"{settings.SUPABASE_URL.rstrip('/')}/auth/v1"
    try:
        signing_key = _get_jwks_client(
            f"{base_auth_url}/.well-known/jwks.json"
        ).get_signing_key_from_jwt(access_token)
        return jwt.decode(
            access_token,
            signing_key.key,
            algorithms=SUPABASE_JWT_ALGORITHMS,
            issuer=base_auth_url,
            options={"verify_aud": False},  # Supabase audience varies; skip aud check
            leeway=30,
        )
    except jwt.ExpiredSignatureError:
        logger.warning("Supabase JWT expired")
    except (jwt.InvalidTokenError, jwt.PyJWKClientError) as exc:
        logger.warning("Supabase JWT invalid: %s", exc)
    return None


def get_uid_from_token(access_token: str) -> str | None:
    """Returns the Supabase Auth user ID (sub claim) from a valid JWT, or None."""
    payload = decode_supabase_token(access_token)
    if payload:
        return payload.get("sub")
    return None


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> str:
    """Return verified Supabase user ID for an authenticated request."""
    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Bearer token required",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user_id = get_uid_from_token(credentials.credentials)
    if not user_id:
        from services.supabase import verify_supabase_user

        user = await verify_supabase_user(credentials.credentials)
        user_id = user.get("id") if user else None

    if not isinstance(user_id, str) or not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired Supabase access token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user_id
