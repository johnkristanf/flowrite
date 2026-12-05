from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.security import HTTPAuthorizationCredentials
import jwt
import pytest

from core import security
from services import supabase as supabase_service


def test_decode_es256_token_via_jwks(monkeypatch):
    private_key = ec.generate_private_key(ec.SECP256R1())
    public_key = private_key.public_key()
    token = jwt.encode(
        {
            "sub": "user-es256",
            "iss": "https://example.supabase.co/auth/v1",
            "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
        },
        private_key,
        algorithm="ES256",
        headers={"kid": "kid-1"},
    )

    monkeypatch.setattr(security.settings, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(
        security,
        "_get_jwks_client",
        lambda _url: SimpleNamespace(
            get_signing_key_from_jwt=lambda _tok: SimpleNamespace(key=public_key)
        ),
    )

    assert security.get_uid_from_token(token) == "user-es256"


def test_decode_rejects_legacy_hs256_token(monkeypatch):
    token = jwt.encode(
        {
            "sub": "user-hs256",
            "iss": "https://example.supabase.co/auth/v1",
            "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
        },
        "legacy-shared-secret-32-bytes-long",
        algorithm="HS256",
    )

    monkeypatch.setattr(security.settings, "SUPABASE_URL", "https://example.supabase.co")
    assert security.get_uid_from_token(token) is None


@pytest.mark.asyncio
async def test_get_current_user_accepts_es256_without_auth_api(monkeypatch):
    private_key = ec.generate_private_key(ec.SECP256R1())
    public_key = private_key.public_key()
    token = jwt.encode(
        {
            "sub": "user-123",
            "iss": "https://example.supabase.co/auth/v1",
            "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
        },
        private_key,
        algorithm="ES256",
        headers={"kid": "kid-1"},
    )

    monkeypatch.setattr(security.settings, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(
        security,
        "_get_jwks_client",
        lambda _url: SimpleNamespace(
            get_signing_key_from_jwt=lambda _tok: SimpleNamespace(key=public_key)
        ),
    )

    async def fail_if_called(_token: str):
        raise AssertionError("verify_supabase_user should not be called when JWKS succeeds")

    monkeypatch.setattr("services.supabase.verify_supabase_user", fail_if_called)

    user_id = await security.get_current_user(
        HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
    )
    assert user_id == "user-123"


@pytest.mark.asyncio
async def test_verify_supabase_user_rejects_legacy_jwt_api_key(monkeypatch):
    monkeypatch.setattr(supabase_service.settings, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(supabase_service.settings, "SUPABASE_SECRET_KEY", "eyJlegacy.service.role")
    monkeypatch.setattr(supabase_service.settings, "SUPABASE_PUBLISHABLE_KEY", None)

    assert await supabase_service.verify_supabase_user("user-token") is None


@pytest.mark.asyncio
async def test_verify_supabase_user_prefers_secret_key(monkeypatch):
    captured: dict[str, str] = {}

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def get(self, url, headers):
            captured["url"] = url
            captured.update(headers)
            return SimpleNamespace(status_code=200, json=lambda: {"id": "user-456"})

    monkeypatch.setattr(supabase_service.settings, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(supabase_service.settings, "SUPABASE_SECRET_KEY", "sb_secret_test")
    monkeypatch.setattr(supabase_service.settings, "SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test")
    monkeypatch.setattr(supabase_service.httpx, "AsyncClient", FakeClient)

    user = await supabase_service.verify_supabase_user("user-jwt")
    assert user == {"id": "user-456"}
    assert captured["apikey"] == "sb_secret_test"
    assert captured["Authorization"] == "Bearer user-jwt"
