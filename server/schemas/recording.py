from datetime import datetime
from pydantic import BaseModel, ConfigDict


class RecordingCreate(BaseModel):
    audio_url: str | None = None
    duration_seconds: float | None = None


class RecordingResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    audio_url: str | None = None
    transcript: str | None = None
    duration_seconds: float | None = None
    status: str
    created_at: datetime
    updated_at: datetime
