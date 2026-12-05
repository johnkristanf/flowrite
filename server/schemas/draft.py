from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

DraftStatus = Literal["draft", "published", "archived"]


class DraftCreate(BaseModel):
    title: str | None = Field(default=None, max_length=512)
    content: str | None = None
    original_transcript: str | None = None


class DraftUpdate(BaseModel):
    title: str | None = Field(default=None, max_length=512)
    content: str | None = None
    status: DraftStatus | None = None


class DraftResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    title: str | None = None
    content: str | None = None
    original_transcript: str | None = None
    status: DraftStatus
    created_at: datetime
    updated_at: datetime
