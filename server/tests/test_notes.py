from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from core.security import get_current_user
from db.base import Base
from db.session import get_db
from main import app
from models.note import Note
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


def test_notes_require_bearer_token(make_client):
    client = make_client(None)
    res = client.get("/api/v1/notes")
    assert res.status_code == 401
    assert res.json()["detail"] == "Bearer token required"


def test_create_update_list_and_delete_note(make_client, db_session):
    client = make_client("user-1")

    created = client.post(
        "/api/v1/notes",
        json={
            "title": "Morning note",
            "content": "First note text",
            "original_transcript": "uh first note text",
        },
    )
    assert created.status_code == 201
    body = created.json()
    note_id = body["id"]
    assert Note.__tablename__ == "notes"
    assert body["user_id"] == "user-1"
    assert body["title"] == "Morning note"
    assert body["content"] == "First note text"
    assert body["original_transcript"] == "uh first note text"
    assert body["status"] == "draft"
    assert db_session.get(Profile, "user-1") is not None

    # Update title + content + status; original_transcript must remain immutable even if sent.
    updated = client.patch(
        f"/api/v1/notes/{note_id}",
        json={
            "title": "Updated note title",
            "content": "Edited note text",
            "status": "published",
            "original_transcript": "should be ignored",
        },
    )
    assert updated.status_code == 200
    assert updated.json()["title"] == "Updated note title"
    assert updated.json()["content"] == "Edited note text"
    assert updated.json()["status"] == "published"
    assert updated.json()["original_transcript"] == "uh first note text"

    listed = client.get("/api/v1/notes")
    assert listed.status_code == 200
    assert [n["id"] for n in listed.json()] == [note_id]

    deleted = client.delete(f"/api/v1/notes/{note_id}")
    assert deleted.status_code == 204
    assert client.get(f"/api/v1/notes/{note_id}").status_code == 404


def test_notes_are_scoped_to_owner(make_client):
    owner_client = make_client("owner-1")
    created = owner_client.post("/api/v1/notes", json={"content": "Private note"})
    assert created.status_code == 201
    note_id = created.json()["id"]

    other_client = make_client("other-2")
    assert other_client.get("/api/v1/notes").json() == []
    assert other_client.get(f"/api/v1/notes/{note_id}").status_code == 404
    assert (
        other_client.patch(f"/api/v1/notes/{note_id}", json={"content": "Hack"}).status_code
        == 404
    )
    assert other_client.delete(f"/api/v1/notes/{note_id}").status_code == 404
    assert (
        other_client.post(
            f"/api/v1/notes/{note_id}/chat",
            json={"message": "Summarize this"},
        ).status_code
        == 404
    )


def test_note_chat_persists_context_and_applies_suggestion(make_client, monkeypatch):
    monkeypatch.setattr("services.assistant.settings.OPENAI_API_KEY", "sk-test")
    monkeypatch.setattr("services.assistant.settings.OPENAI_MODEL", "gpt-6-luna")

    owner_client = make_client("user-chat-1")
    created = owner_client.post(
        "/api/v1/notes",
        json={
            "title": "Launch thoughts",
            "content": "We shipped fast this week.",
            "original_transcript": "uh we shipped fast this week",
        },
    )
    assert created.status_code == 201
    note_id = created.json()["id"]
    assert created.json()["chat_history"] == []

    captured_calls: list[dict] = []

    async def fake_parse(**kwargs):
        captured_calls.append(kwargs)
        if len(captured_calls) == 1:
            return SimpleNamespace(
                output_parsed=SimpleNamespace(
                    reply="Who is this for, and what goal should the note achieve?",
                    suggestion=None,
                ),
                output_text="",
            )
        return SimpleNamespace(
            output_parsed=SimpleNamespace(
                reply="Tightened for LinkedIn founders with a clear takeaway.",
                suggestion=SimpleNamespace(
                    title="Shipping Fast Matters",
                    content="We shipped fast this week—speed compounds learning.",
                ),
            ),
            output_text="",
        )

    with patch("services.assistant.AsyncOpenAI") as MockOpenAI:
        MockOpenAI.return_value.responses.parse = AsyncMock(side_effect=fake_parse)

        turn1 = owner_client.post(
            f"/api/v1/notes/{note_id}/chat",
            json={"message": "Help me improve this note."},
        )
        assert turn1.status_code == 200
        body1 = turn1.json()
        assert body1["reply"]["suggestion"] is None
        assert "Who is this for" in body1["reply"]["content"]
        assert len(body1["chat_history"]) == 2

        turn2 = owner_client.post(
            f"/api/v1/notes/{note_id}/chat",
            json={
                "message": "Founders on LinkedIn, crisp punchy tone.",
                "current_title": "Launch thoughts v2",
                "current_content": "We shipped fast this week and learned a ton.",
            },
        )
        assert turn2.status_code == 200
        body2 = turn2.json()
        assert len(body2["chat_history"]) == 4
        assert body2["reply"]["suggestion"] == {
            "title": "Shipping Fast Matters",
            "content": "We shipped fast this week—speed compounds learning.",
        }

    assert captured_calls[0]["model"] == "gpt-6-luna"
    assert captured_calls[1]["model"] == "gpt-6-luna"
    # Second turn receives live edited content and persisted conversation history.
    assert "Launch thoughts v2" in captured_calls[1]["input"][0]["content"]
    assert any(m["role"] == "assistant" and "Who is this for" in m["content"] for m in captured_calls[1]["input"])

    suggestion_msg_id = body2["reply"]["id"]
    applied = owner_client.patch(
        f"/api/v1/notes/{note_id}",
        json={
            "title": "Shipping Fast Matters",
            "content": "We shipped fast this week—speed compounds learning.",
            "applied_message_id": suggestion_msg_id,
            "previous_note": {
                "title": "Launch thoughts v2",
                "content": "We shipped fast this week and learned a ton.",
            },
        },
    )
    assert applied.status_code == 200
    applied_body = applied.json()
    assert applied_body["original_transcript"] == "uh we shipped fast this week"
    assert applied_body["chat_history"][-1]["applied"] is True
    assert applied_body["chat_history"][-1]["previous_note"] == {
        "title": "Launch thoughts v2",
        "content": "We shipped fast this week and learned a ton.",
    }

    fetched = owner_client.get(f"/api/v1/notes/{note_id}")
    assert fetched.status_code == 200
    assert len(fetched.json()["chat_history"]) == 4
    assert fetched.json()["chat_history"][-1]["applied"] is True

    reverted = owner_client.patch(
        f"/api/v1/notes/{note_id}",
        json={"reverted_message_id": suggestion_msg_id},
    )
    assert reverted.status_code == 200
    reverted_body = reverted.json()
    assert reverted_body["title"] == "Launch thoughts v2"
    assert reverted_body["content"] == "We shipped fast this week and learned a ton."
    assert reverted_body["original_transcript"] == "uh we shipped fast this week"
    assert reverted_body["chat_history"][-1]["applied"] is False
    assert reverted_body["chat_history"][-1]["previous_note"] is None

    # Reverting again without an active snapshot returns 400.
    revert_again = owner_client.patch(
        f"/api/v1/notes/{note_id}",
        json={"reverted_message_id": suggestion_msg_id},
    )
    assert revert_again.status_code == 400


def test_note_chat_requires_openai_key(make_client, monkeypatch):
    monkeypatch.setattr("services.assistant.settings.OPENAI_API_KEY", None)
    client = make_client("user-no-key")
    note_id = client.post("/api/v1/notes", json={"content": "Draft"}).json()["id"]
    res = client.post(f"/api/v1/notes/{note_id}/chat", json={"message": "What is this?"})
    assert res.status_code == 503
