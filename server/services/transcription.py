import logging

logger = logging.getLogger(__name__)


class TranscriptionService:
    """Handles audio transcription via Deepgram."""

    async def transcribe(self, audio_url: str) -> str | None:
        # TODO: implement Deepgram transcription
        raise NotImplementedError


transcription_service = TranscriptionService()
