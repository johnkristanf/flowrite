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


def test_publish_request_validates_media_urn():
    req = LinkedInPublishRequest(content="Post with image", media_urn="urn:li:image:abc")
    assert req.media_urn == "urn:li:image:abc"
    assert req.media_urns == ["urn:li:image:abc"]
    multi = LinkedInPublishRequest(
        content="Carousel",
        media_urns=["urn:li:image:a", "urn:li:image:b"],
    )
    assert multi.media_urns == ["urn:li:image:a", "urn:li:image:b"]
    with pytest.raises(ValueError):
        LinkedInPublishRequest(content="Bad media", media_urn="https://example.com/a.png")
    with pytest.raises(ValueError):
        LinkedInPublishRequest(
            content="Mixed media",
            media_urns=["urn:li:video:v1", "urn:li:image:i1"],
        )


@pytest.mark.asyncio
async def test_upload_image_initializes_uploads_and_polls(db_session, monkeypatch):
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

    mock_client = _MockMediaClient(
        init_json={
            "value": {
                "image": "urn:li:image:img-001",
                "uploadUrl": "https://www.linkedin.com/dms-uploads/img-001",
            }
        },
        status_responses=[{"status": "AVAILABLE"}],
    )
    monkeypatch.setattr("services.linkedin.httpx.AsyncClient", lambda **_: mock_client)

    media_urn, media_type = await LinkedInService().upload_media(
        db_session, "user-123", b"\x89PNG\r\n\x1a\n...", "image/png"
    )

    assert media_urn == "urn:li:image:img-001"
    assert media_type == "image"
    assert mock_client.post_calls[0]["url"] == "https://api.linkedin.com/rest/images"
    assert mock_client.post_calls[0]["params"] == {"action": "initializeUpload"}
    assert mock_client.put_calls[0]["url"] == "https://www.linkedin.com/dms-uploads/img-001"
    assert mock_client.put_calls[0]["content"] == b"\x89PNG\r\n\x1a\n..."
    assert mock_client.get_calls[0]["url"] == "https://api.linkedin.com/rest/images/urn%3Ali%3Aimage%3Aimg-001"


@pytest.mark.asyncio
async def test_upload_video_chunks_strips_etag_quotes_finalizes_and_polls(
    db_session, monkeypatch
):
    key = Fernet.generate_key()
    fernet = Fernet(key)
    monkeypatch.setattr(
        "services.linkedin.settings.LINKEDIN_TOKEN_ENCRYPTION_KEY",
        key.decode("ascii"),
    )
    monkeypatch.setattr("services.linkedin.settings.LINKEDIN_API_VERSION", "202611")
    monkeypatch.setattr("services.linkedin.LINKEDIN_MEDIA_POLL_INTERVAL_SECONDS", 0.0)
    db_session.add(
        LinkedInConnection(
            user_id="user-123",
            linkedin_member_id="member-456",
            encrypted_access_token=fernet.encrypt(b"linkedin-token").decode("ascii"),
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=5),
        )
    )
    db_session.commit()

    mock_client = _MockMediaClient(
        init_json={
            "value": {
                "video": "urn:li:video:vid-001",
                "uploadToken": "tok-123",
                "uploadInstructions": [
                    {"uploadUrl": "https://dms.example/part1", "firstByte": 0, "lastByte": 3},
                    {"uploadUrl": "https://dms.example/part2", "firstByte": 4, "lastByte": 7},
                ],
            }
        },
        put_etags=['"etag-1"', '"etag-2"'],
        status_responses=[{"status": "PROCESSING"}, {"status": "AVAILABLE"}],
    )
    monkeypatch.setattr("services.linkedin.httpx.AsyncClient", lambda **_: mock_client)

    media_urn, media_type = await LinkedInService().upload_media(
        db_session, "user-123", b"AAAABBBB", "video/mp4"
    )

    assert media_urn == "urn:li:video:vid-001"
    assert media_type == "video"
    assert [c["content"] for c in mock_client.put_calls] == [b"AAAA", b"BBBB"]
    finalize_call = mock_client.post_calls[1]
    assert finalize_call["params"] == {"action": "finalizeUpload"}
    assert finalize_call["json"]["finalizeUploadRequest"]["uploadedPartIds"] == [
        "etag-1",
        "etag-2",
    ]
    assert len(mock_client.get_calls) == 2


@pytest.mark.asyncio
async def test_publish_with_media_urn_attaches_content_media(db_session, monkeypatch):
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
        headers={"x-restli-id": "urn:li:share:post-media-1"},
        request=httpx.Request("POST", "https://api.linkedin.com/rest/posts"),
    )
    mock_client = _MockAsyncClient(mock_response)
    monkeypatch.setattr("services.linkedin.httpx.AsyncClient", lambda **_: mock_client)

    url = await LinkedInService().publish(
        db_session,
        "user-123",
        "Post with video",
        media_urn="urn:li:video:vid-001",
        media_title="Demo video",
    )

    assert url == "https://www.linkedin.com/feed/update/urn:li:share:post-media-1/"
    assert mock_client.post_call is not None
    assert mock_client.post_call["json"]["content"] == {
        "media": {"id": "urn:li:video:vid-001", "title": "Demo video"}
    }


@pytest.mark.asyncio
async def test_publish_with_multiple_images_uses_multi_image_payload(db_session, monkeypatch):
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
        headers={"x-restli-id": "urn:li:share:post-multi-1"},
        request=httpx.Request("POST", "https://api.linkedin.com/rest/posts"),
    )
    mock_client = _MockAsyncClient(mock_response)
    monkeypatch.setattr("services.linkedin.httpx.AsyncClient", lambda **_: mock_client)

    url = await LinkedInService().publish(
        db_session,
        "user-123",
        "Multi-image post",
        media_urns=["urn:li:image:img-1", "urn:li:image:img-2"],
    )

    assert url == "https://www.linkedin.com/feed/update/urn:li:share:post-multi-1/"
    assert mock_client.post_call is not None
    assert mock_client.post_call["json"]["content"] == {
        "multiImage": {
            "images": [
                {"id": "urn:li:image:img-1"},
                {"id": "urn:li:image:img-2"},
            ]
        }
    }


@pytest.mark.asyncio
async def test_upload_media_rejects_unsupported_mime(db_session):
    with pytest.raises(HTTPException) as exc_info:
        await LinkedInService().upload_media(
            db_session, "user-123", b"data", "application/pdf"
        )
    assert exc_info.value.status_code == 400


def test_linkedin_endpoints_require_supabase_bearer_token():
    response = TestClient(app).get("/api/v1/linkedin/status")

    assert response.status_code == 401
    assert response.json()["detail"] == "Bearer token required"

    media_response = TestClient(app).post(
        "/api/v1/linkedin/media",
        files={"file": ("test.png", b"123", "image/png")},
    )
    assert media_response.status_code == 401


class _MockMediaClient:
    def __init__(
        self,
        init_json: dict,
        put_etags: list[str] | None = None,
        status_responses: list[dict] | None = None,
    ):
        self.init_json = init_json
        self.put_etags = list(put_etags or [])
        self.status_responses = list(status_responses or [])
        self.post_calls: list[dict] = []
        self.put_calls: list[dict] = []
        self.get_calls: list[dict] = []

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return None

    async def post(self, url: str, **kwargs) -> httpx.Response:
        self.post_calls.append({"url": url, **kwargs})
        action = (kwargs.get("params") or {}).get("action")
        body = self.init_json if action == "initializeUpload" else {}
        return httpx.Response(200, json=body, request=httpx.Request("POST", url))

    async def put(self, url: str, **kwargs) -> httpx.Response:
        idx = len(self.put_calls)
        self.put_calls.append({"url": url, **kwargs})
        headers = {"ETag": self.put_etags[idx]} if idx < len(self.put_etags) else {}
        return httpx.Response(201, headers=headers, request=httpx.Request("PUT", url))

    async def get(self, url: str, **kwargs) -> httpx.Response:
        idx = len(self.get_calls)
        self.get_calls.append({"url": url, **kwargs})
        body = self.status_responses[idx] if idx < len(self.status_responses) else {"status": "AVAILABLE"}
        return httpx.Response(200, json=body, request=httpx.Request("GET", url))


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
