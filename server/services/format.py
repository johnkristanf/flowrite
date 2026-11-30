import logging
from pathlib import Path

from openai import AsyncOpenAI

from core.config import settings

logger = logging.getLogger(__name__)

_SYSTEM_PROMPT_PATH = Path(__file__).resolve().parent.parent / "prompts" / "format_system.md"


class FormatService:
    """Applies spoken formatting commands in transcripts using OpenAI Responses API."""

    def __init__(self) -> None:
        self._system_prompt = _SYSTEM_PROMPT_PATH.read_text(encoding="utf-8").strip()

    async def format_transcript(self, transcript: str | None) -> str | None:
        if not transcript or not transcript.strip():
            return transcript
        if not settings.OPENAI_API_KEY:
            logger.info("OPENAI_API_KEY not set — skipping transcript formatting")
            return transcript
        try:
            client = AsyncOpenAI(api_key=settings.OPENAI_API_KEY)
            response = await client.responses.create(
                model=settings.OPENAI_MODEL,
                reasoning={"effort": "low"},
                instructions=self._system_prompt,
                input=transcript,
            )
            out = response.output_text
            # Preserve intentional leading newlines (e.g. "\n- item" from "New line, dash").
            return out if out and out.strip() else transcript
        except Exception as e:
            logger.error("Transcript formatting failed: %s", e)
            return transcript


format_service = FormatService()
