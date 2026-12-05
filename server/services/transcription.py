import logging

from deepgram import AsyncDeepgramClient

from constants.transcription import DEEPGRAM_MODEL
from core.config import settings

logger = logging.getLogger(__name__)


class TranscriptionService:
    async def transcribe_bytes(self, audio_bytes: bytes, content_type: str = "audio/webm") -> str | None:
        if not settings.DEEPGRAM_API_KEY:
            logger.info("DEEPGRAM_API_KEY not set — skipping transcription")
            return None
        try:
            client = AsyncDeepgramClient(api_key=settings.DEEPGRAM_API_KEY)
            response = await client.listen.v1.media.transcribe_file(
                request=audio_bytes,
                model=DEEPGRAM_MODEL,
                smart_format=True,
                punctuate=True,
            )
            transcript = response.results.channels[0].alternatives[0].transcript
            logger.info("Deepgram raw transcript: %s", transcript)
            return transcript
        except Exception as e:
            logger.error("Transcription failed: %s", e)
            return None


transcription_service = TranscriptionService()
