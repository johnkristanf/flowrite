import logging
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import HTTPException, status
from openai import AsyncOpenAI
from pydantic import BaseModel
from sqlalchemy.orm import Session

from core.config import settings
from schemas.note import ChatSuggestion, NoteChatMessage, NoteChatRequest, NoteChatResponse
from services.note import note_service

logger = logging.getLogger(__name__)

_PROMPT_PATH = Path(__file__).resolve().parent.parent / "prompts" / "assistant_system.md"
_MAX_HISTORY_FOR_MODEL = 20
# ponytail: cap stored chat_history at 50 messages per note; move to a note_messages table if unbounded threads are needed.
_MAX_STORED_MESSAGES = 50


class _AssistantSuggestion(BaseModel):
    title: str | None = None
    content: str


class _AssistantModelOutput(BaseModel):
    reply: str
    suggestion: _AssistantSuggestion | None = None


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class AssistantService:
    """Note-scoped writing assistant powered by the configured OpenAI model."""

    def __init__(self) -> None:
        self._system_prompt = _PROMPT_PATH.read_text(encoding="utf-8").strip()

    async def chat_on_note(
        self,
        db: Session,
        user_id: str,
        note_id: str,
        payload: NoteChatRequest,
    ) -> NoteChatResponse:
        user_text = payload.message.strip()
        if not user_text:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Message cannot be empty",
            )
        if not settings.OPENAI_API_KEY:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="AI assistant is not configured",
            )

        note = note_service.get_note(db, user_id, note_id)

        effective_title = payload.current_title if payload.current_title is not None else note.title
        effective_content = (
            payload.current_content if payload.current_content is not None else note.content
        )

        existing_history = [NoteChatMessage.model_validate(m) for m in (note.chat_history or [])]

        model_input: list[dict[str, str]] = [
            {
                "role": "developer",
                "content": (
                    "Current note context:\n"
                    f"Title: {effective_title or '(Untitled)'}\n"
                    f"Content:\n{effective_content or '(Empty note)'}\n\n"
                    f"Original transcript (immutable reference):\n"
                    f"{note.original_transcript or '(None)'}"
                ),
            }
        ]
        for msg in existing_history[-_MAX_HISTORY_FOR_MODEL:]:
            content = msg.content
            if msg.suggestion is not None:
                content = (
                    f"{content}\n[Proposed note revision — "
                    f"{'applied' if msg.applied else 'not yet applied'}]"
                )
            model_input.append({"role": msg.role, "content": content})
        model_input.append({"role": "user", "content": user_text})

        try:
            client = AsyncOpenAI(api_key=settings.OPENAI_API_KEY)
            response = await client.responses.parse(
                model=settings.OPENAI_MODEL,
                reasoning={"effort": "medium"},
                instructions=self._system_prompt,
                input=model_input,
                text_format=_AssistantModelOutput,
            )
        except HTTPException:
            raise
        except Exception as exc:
            logger.error("Assistant OpenAI request failed: %s", exc)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Assistant request failed",
            ) from exc

        parsed = response.output_parsed
        if parsed is not None and parsed.reply.strip():
            reply_text = parsed.reply.strip()
            suggestion = (
                ChatSuggestion(
                    title=parsed.suggestion.title,
                    content=parsed.suggestion.content,
                )
                if parsed.suggestion and parsed.suggestion.content.strip()
                else None
            )
        elif response.output_text and response.output_text.strip():
            reply_text = response.output_text.strip()
            suggestion = None
        else:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Assistant returned an empty response",
            )

        user_msg = NoteChatMessage(
            id=str(uuid.uuid4()),
            role="user",
            content=user_text,
            created_at=_utc_now_iso(),
        )
        assistant_msg = NoteChatMessage(
            id=str(uuid.uuid4()),
            role="assistant",
            content=reply_text,
            suggestion=suggestion,
            applied=False,
            created_at=_utc_now_iso(),
        )

        updated_history = [*existing_history, user_msg, assistant_msg][-_MAX_STORED_MESSAGES:]
        note.chat_history = [m.model_dump(mode="json") for m in updated_history]
        db.commit()
        db.refresh(note)

        return NoteChatResponse(
            note_id=note.id,
            reply=assistant_msg,
            chat_history=[NoteChatMessage.model_validate(m) for m in note.chat_history],
        )


assistant_service = AssistantService()
