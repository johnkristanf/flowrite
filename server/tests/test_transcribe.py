import os
import tempfile
import atexit
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

# Isolate test DB
_tmp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp_db.close()
atexit.register(lambda: os.path.exists(_tmp_db.name) and os.unlink(_tmp_db.name))
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp_db.name}"

from fastapi.testclient import TestClient  # noqa: E402
from main import app  # noqa: E402
from services.format import FormatService  # noqa: E402
from services.transcription import TranscriptionService  # noqa: E402

client = TestClient(app)


def test_transcribe_audio_returns_formatted_and_raw_transcript():
    with (
        patch(
            "routers.transcribe.transcription_service.transcribe_bytes",
            new=AsyncMock(return_value="Make this a bulleted list apples bananas"),
        ),
        patch(
            "routers.transcribe.format_service.format_transcript",
            new=AsyncMock(return_value="  - apples\n  - bananas"),
        ),
    ):
        res = client.post(
            "/api/v1/transcribe",
            files={"audio": ("capture.m4a", b"fake-audio-bytes", "audio/mp4")},
        )
    assert res.status_code == 200
    assert res.json() == {
        "transcript": "  - apples\n  - bananas",
        "raw_transcript": "Make this a bulleted list apples bananas",
    }


def test_transcribe_returns_null_when_no_transcript():
    with (
        patch(
            "routers.transcribe.transcription_service.transcribe_bytes",
            new=AsyncMock(return_value=None),
        ),
        patch(
            "routers.transcribe.format_service.format_transcript",
            new=AsyncMock(return_value=None),
        ),
    ):
        res = client.post(
            "/api/v1/transcribe",
            files={"audio": ("capture.webm", b"fake", "audio/webm")},
        )
    assert res.status_code == 200
    assert res.json() == {"transcript": None, "raw_transcript": None}


@pytest.mark.asyncio
async def test_transcription_service_skips_without_key(monkeypatch):
    monkeypatch.setattr("services.transcription.settings.DEEPGRAM_API_KEY", None)
    svc = TranscriptionService()
    assert await svc.transcribe_bytes(b"audio", "audio/mp4") is None


@pytest.mark.asyncio
async def test_transcription_service_parses_deepgram_response(monkeypatch):
    monkeypatch.setattr("services.transcription.settings.DEEPGRAM_API_KEY", "dg-test-key")

    mock_alternative = MagicMock()
    mock_alternative.transcript = "Spoken note"
    mock_channel = MagicMock()
    mock_channel.alternatives = [mock_alternative]
    mock_results = MagicMock()
    mock_results.channels = [mock_channel]
    mock_response = MagicMock()
    mock_response.results = mock_results

    mock_transcribe = AsyncMock(return_value=mock_response)

    with patch("services.transcription.AsyncDeepgramClient") as MockClient:
        MockClient.return_value.listen.v1.media.transcribe_file = mock_transcribe
        svc = TranscriptionService()
        out = await svc.transcribe_bytes(b"audio", "audio/mp4")

    assert out == "Spoken note"
    mock_transcribe.assert_awaited_once_with(
        request=b"audio",
        model="nova-3",
        smart_format=True,
        punctuate=True,
    )


@pytest.mark.asyncio
async def test_format_service_skips_without_key(monkeypatch):
    monkeypatch.setattr("services.format.settings.OPENAI_API_KEY", None)
    svc = FormatService()
    assert await svc.format_transcript("One, cat, Two, dogs") == "One, cat, Two, dogs"
    assert await svc.format_transcript(None) is None


@pytest.mark.asyncio
async def test_format_service_calls_responses_api_and_preserves_leading_newline(monkeypatch):
    monkeypatch.setattr("services.format.settings.OPENAI_API_KEY", "sk-test")
    monkeypatch.setattr("services.format.settings.OPENAI_MODEL", "gpt-6-luna")

    mock_resp = MagicMock()
    mock_resp.output_text = "\n  - milk"
    mock_create = AsyncMock(return_value=mock_resp)

    with patch("services.format.AsyncOpenAI") as MockOpenAI:
        MockOpenAI.return_value.responses.create = mock_create
        svc = FormatService()
        out = await svc.format_transcript("New line, dash milk")

    assert out == "\n  - milk"
    MockOpenAI.assert_called_once_with(api_key="sk-test")
    mock_create.assert_awaited_once_with(
        model="gpt-6-luna",
        reasoning={"effort": "low"},
        instructions=svc._system_prompt,
        input="New line, dash milk",
    )


@pytest.mark.asyncio
async def test_format_service_falls_back_on_error(monkeypatch):
    monkeypatch.setattr("services.format.settings.OPENAI_API_KEY", "sk-test")

    with patch("services.format.AsyncOpenAI") as MockOpenAI:
        MockOpenAI.return_value.responses.create = AsyncMock(side_effect=RuntimeError("boom"))
        svc = FormatService()
        out = await svc.format_transcript("Raw text")

    assert out == "Raw text"
