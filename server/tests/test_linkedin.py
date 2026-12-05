import hashlib
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from cryptography.fernet import Fernet
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from db.base import Base
from models.linkedin import LinkedInConnection, LinkedInOAuthState
from schemas.linkedin import LinkedInPublishRequest
from services.linkedin import LinkedInService
from main import app


@pytest.fixture
def db_session():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    with Session(engine) as session:
        yield session
    engine.dispose()


def test_authorization_url_persists_only_hashed_single_use_state(
    db_session, monkeypatch
):
    key = Fernet.generate_key().decode("ascii")
    monkeypatch.setattr("services.linkedin.settings.LINKEDIN_CLIENT_ID", "client-id")
    monkeypatch.setattr("services.linkedin.settings.LINKEDIN_CLIENT_SECRET", "client-secret")
    monkeypatch.setattr(
        "services.linkedin.settings.LINKEDIN_REDIRECT_URI",
        "https://api.example.com/api/v1/linkedin/callback",
    )
    monkeypatch.setattr("services.linkedin.settings.LINKEDIN_TOKEN_ENCRYPTION_KEY", key)

    url = LinkedInService().create_authorization_url(db_session, "user-123")
    params = parse_qs(urlparse(url).query)
    state = params["state"][0]

    assert params["scope"] == ["openid profile w_member_social"]
    state_row = db_session.get(
        LinkedInOAuthState,
        hashlib.sha256(state.encode()).hexdigest(),
    )
    assert state_row is not None
    assert state_row.user_id == "user-123"
    assert state_row.state_hash != state


@pytest.mark.asyncio
async def test_callback_redirects_to_validated_app_redirect_uri(
    db_session, monkeypatch
):
    key = Fernet.generate_key().decode("ascii")
    monkeypatch.setattr("services.linkedin.settings.LINKEDIN_CLIENT_ID", "client-id")
    monkeypatch.setattr("services.linkedin.settings.LINKEDIN_CLIENT_SECRET", "client-secret")
    monkeypatch.setattr(
        "services.linkedin.settings.LINKEDIN_REDIRECT_URI",
        "https://api.example.com/api/v1/linkedin/callback",
    )
    monkeypatch.setattr("services.linkedin.settings.LINKEDIN_TOKEN_ENCRYPTION_KEY", key)
    monkeypatch.setattr("services.linkedin.httpx.AsyncClient", lambda **_: _MockOAuthClient())

    expo_uri = "exp://192.168.52.130:8081/--/"
    url = LinkedInService().create_authorization_url(
        db_session,
        "user-123",
        app_redirect_uri=expo_uri,
    )
    state = parse_qs(urlparse(url).query)["state"][0]

    redirect_uri = await LinkedInService().handle_callback(db_session, "oauth-code", state)

    assert redirect_uri == expo_uri


def test_authorization_url_rejects_untrusted_app_redirect_uri(db_session, monkeypatch):
    key = Fernet.generate_key().decode("ascii")
    monkeypatch.setattr("services.linkedin.settings.LINKEDIN_CLIENT_ID", "client-id")
    monkeypatch.setattr("services.linkedin.settings.LINKEDIN_CLIENT_SECRET", "client-secret")
    monkeypatch.setattr(
        "services.linkedin.settings.LINKEDIN_REDIRECT_URI",
        "https://api.example.com/api/v1/linkedin/callback",
    )
    monkeypatch.setattr("services.linkedin.settings.LINKEDIN_TOKEN_ENCRYPTION_KEY", key)

    with pytest.raises(HTTPException) as exc_info:
        LinkedInService().create_authorization_url(
            db_session,
            "user-123",
            app_redirect_uri="https://evil.example.com/steal",
        )

    assert exc_info.value.status_code == 400


@pytest.mark.asyncio
async def test_callback_rejects_expired_oauth_state(db_session, monkeypatch):
    monkeypatch.setattr("services.linkedin.settings.LINKEDIN_CLIENT_ID", "client-id")
    monkeypatch.setattr("services.linkedin.settings.LINKEDIN_CLIENT_SECRET", "client-secret")
    monkeypatch.setattr(
        "services.linkedin.settings.LINKEDIN_REDIRECT_URI",
        "https://api.example.com/api/v1/linkedin/callback",
    )
    db_session.add(
        LinkedInOAuthState(
            state_hash="expired-state-hash",
            user_id="user-123",
            expires_at=datetime.now(timezone.utc) - timedelta(seconds=1),
        )
    )
    db_session.commit()

    with pytest.raises(HTTPException) as exc_info:
        await LinkedInService().handle_callback(db_session, "oauth-code", "state")

    assert exc_info.value.status_code == 400


@pytest.mark.asyncio
async def test_callback_encrypts_linkedin_token_and_binds_connection(
    db_session, monkeypatch
):
    key = Fernet.generate_key()
    monkeypatch.setattr("services.linkedin.settings.LINKEDIN_CLIENT_ID", "client-id")
    monkeypatch.setattr("services.linkedin.settings.LINKEDIN_CLIENT_SECRET", "client-secret")
    monkeypatch.setattr(
        "services.linkedin.settings.LINKEDIN_REDIRECT_URI",
        "https://api.example.com/api/v1/linkedin/callback",
    )
    monkeypatch.setattr(
        "services.linkedin.settings.LINKEDIN_TOKEN_ENCRYPTION_KEY",
        key.decode("ascii"),
    )
    monkeypatch.setattr(
        "services.linkedin.settings.LINKEDIN_APP_REDIRECT_URI",
        "flowrite://",
    )
    db_session.add(
        LinkedInOAuthState(
            state_hash=hashlib.sha256(b"valid-state").hexdigest(),
            user_id="user-123",
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=5),
        )
    )
    db_session.commit()
    mock_client = _MockOAuthClient()
    monkeypatch.setattr("services.linkedin.httpx.AsyncClient", lambda **_: mock_client)

    redirect_uri = await LinkedInService().handle_callback(
        db_session,
        "oauth-code",
        "valid-state",
    )

    connection = db_session.get(LinkedInConnection, "user-123")
    assert redirect_uri == "flowrite://"
    assert connection is not None
    assert connection.linkedin_member_id == "member-456"
    assert Fernet(key).decrypt(connection.encrypted_access_token.encode()) == b"linkedin-token"
    assert connection.encrypted_access_token != "linkedin-token"
    assert db_session.get(
        LinkedInOAuthState,
        hashlib.sha256(b"valid-state").hexdigest(),
    ) is None


@pytest.mark.asyncio
async def test_publish_sends_authorized_public_text_post(
    db_session, monkeypatch
):
    key = Fernet.generate_key()
    fernet = Fernet(key)
    monkeypatch.setattr(
        "services.linkedin.settings.LINKEDIN_TOKEN_ENCRYPTION_KEY",
        key.decode("ascii"),
    )
    monkeypatch.setattr("services.linkedin.settings.LINKEDIN_API_VERSION", "202611")
    db_session.add(
        LinkedInConnection(
            user_id="user-123",
            linkedin_member_id="member-456",
            encrypted_access_token=fernet.encrypt(b"linkedin-token").decode("ascii"),
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=5),
        )
    )
    db_session.commit()

    mock_response = httpx.Response(
        201,
        headers={"x-restli-id": "urn:li:share:post-789"},
        request=httpx.Request("POST", "https://api.linkedin.com/rest/posts"),
    )
    mock_client = _MockAsyncClient(mock_response)
    monkeypatch.setattr("services.linkedin.httpx.AsyncClient", lambda **_: mock_client)

    url = await LinkedInService().publish(db_session, "user-123", "A test post")

    assert url == "https://www.linkedin.com/feed/update/urn:li:share:post-789/"
    request = mock_client.post_call
    assert request is not None
    assert request["json"]["author"] == "urn:li:person:member-456"
    assert request["json"]["commentary"] == "A test post"
    assert request["headers"]["Authorization"] == "Bearer linkedin-token"
    assert request["headers"]["Linkedin-Version"] == "202611"


def test_publish_request_rejects_blank_or_oversized_content():
    with pytest.raises(ValueError):
        LinkedInPublishRequest(content="   ")
    with pytest.raises(ValueError):
        LinkedInPublishRequest(content="x" * 3001)


def test_linkedin_endpoints_require_supabase_bearer_token():
    response = TestClient(app).get("/api/v1/linkedin/status")

    assert response.status_code == 401
    assert response.json()["detail"] == "Bearer token required"


class _MockAsyncClient:
    def __init__(self, response: httpx.Response):
        self.response = response
        self.post_call: dict | None = None

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return None

    async def post(self, url: str, **kwargs) -> httpx.Response:
        self.post_call = {"url": url, **kwargs}
        return self.response


class _MockOAuthClient:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return None

    async def post(self, url: str, **kwargs) -> httpx.Response:
        assert url == "https://www.linkedin.com/oauth/v2/accessToken"
        assert kwargs["data"]["code"] == "oauth-code"
        return httpx.Response(
            200,
            json={"access_token": "linkedin-token", "expires_in": 3600},
            request=httpx.Request("POST", url),
        )

    async def get(self, url: str, **kwargs) -> httpx.Response:
        assert url == "https://api.linkedin.com/v2/userinfo"
        assert kwargs["headers"]["Authorization"] == "Bearer linkedin-token"
        return httpx.Response(
            200,
            json={"sub": "member-456"},
            request=httpx.Request("GET", url),
        )
