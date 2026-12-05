import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from core.security import get_current_user
from db.base import Base
from db.session import get_db
from main import app
from models.profile import Profile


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


@pytest.fixture
def make_client(db_session):
    def _build(user_id: str | None):
        def _override_db():
            yield db_session

        app.dependency_overrides[get_db] = _override_db
        if user_id is not None:
            app.dependency_overrides[get_current_user] = lambda: user_id
        else:
            app.dependency_overrides.pop(get_current_user, None)
        return TestClient(app)

    yield _build
    app.dependency_overrides.clear()


def test_drafts_require_bearer_token(make_client):
    client = make_client(None)
    res = client.get("/api/v1/drafts")
    assert res.status_code == 401
    assert res.json()["detail"] == "Bearer token required"


def test_create_update_list_and_delete_draft(make_client, db_session):
    client = make_client("user-1")

    created = client.post(
        "/api/v1/drafts",
        json={
            "title": "Morning note",
            "content": "First draft text",
            "original_transcript": "uh first draft text",
        },
    )
    assert created.status_code == 201
    body = created.json()
    draft_id = body["id"]
    assert body["user_id"] == "user-1"
    assert body["content"] == "First draft text"
    assert body["original_transcript"] == "uh first draft text"
    assert body["status"] == "draft"
    assert db_session.get(Profile, "user-1") is not None

    # Update content + status; original_transcript must remain immutable even if sent.
    updated = client.patch(
        f"/api/v1/drafts/{draft_id}",
        json={
            "content": "Edited draft text",
            "status": "published",
            "original_transcript": "should be ignored",
        },
    )
    assert updated.status_code == 200
    assert updated.json()["content"] == "Edited draft text"
    assert updated.json()["status"] == "published"
    assert updated.json()["original_transcript"] == "uh first draft text"

    listed = client.get("/api/v1/drafts")
    assert listed.status_code == 200
    assert [d["id"] for d in listed.json()] == [draft_id]

    deleted = client.delete(f"/api/v1/drafts/{draft_id}")
    assert deleted.status_code == 204
    assert client.get(f"/api/v1/drafts/{draft_id}").status_code == 404


def test_drafts_are_scoped_to_owner(make_client):
    owner_client = make_client("owner-1")
    created = owner_client.post("/api/v1/drafts", json={"content": "Private draft"})
    assert created.status_code == 201
    draft_id = created.json()["id"]

    other_client = make_client("other-2")
    assert other_client.get("/api/v1/drafts").json() == []
    assert other_client.get(f"/api/v1/drafts/{draft_id}").status_code == 404
    assert (
        other_client.patch(f"/api/v1/drafts/{draft_id}", json={"content": "Hack"}).status_code
        == 404
    )
    assert other_client.delete(f"/api/v1/drafts/{draft_id}").status_code == 404
