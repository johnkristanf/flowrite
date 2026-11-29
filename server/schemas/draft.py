from datetime import datetime
from pydantic import BaseModel, ConfigDict


class DraftCreate(BaseModel):
    recording_id: str | None = None
    title: str | None = None
    content: str | None = None
    original_transcript: str | None = None


class DraftUpdate(BaseModel):
    title: str | None = None
    content: str | None = None
    status: str | None = None


class DraftResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    recording_id: str | None = None
    title: str | None = None
    content: str | None = None
    original_transcript: str | None = None
    status: str
    created_at: datetime
    updated_at: datetime
