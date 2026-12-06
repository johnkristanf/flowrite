from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

NoteStatus = Literal["draft", "published", "archived"]


class ChatSuggestion(BaseModel):
    title: str | None = Field(default=None, max_length=512)
    content: str


class ChatNoteSnapshot(BaseModel):
    title: str | None = Field(default=None, max_length=512)
    content: str | None = None


class NoteChatMessage(BaseModel):
    id: str
    role: Literal["user", "assistant"]
    content: str
    suggestion: ChatSuggestion | None = None
    applied: bool = False
    previous_note: ChatNoteSnapshot | None = None
    created_at: str


class NoteChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)
    current_title: str | None = Field(default=None, max_length=512)
    current_content: str | None = None


class NoteChatResponse(BaseModel):
    note_id: str
    reply: NoteChatMessage
    chat_history: list[NoteChatMessage]


class NoteCreate(BaseModel):
    title: str | None = Field(default=None, max_length=512)
    content: str | None = None
    original_transcript: str | None = None


class NoteUpdate(BaseModel):
    title: str | None = Field(default=None, max_length=512)
    content: str | None = None
    status: NoteStatus | None = None
    applied_message_id: str | None = None
    previous_note: ChatNoteSnapshot | None = None
    reverted_message_id: str | None = None


class NoteResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    title: str | None = None
    content: str | None = None
    original_transcript: str | None = None
    status: NoteStatus
    chat_history: list[NoteChatMessage] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime
