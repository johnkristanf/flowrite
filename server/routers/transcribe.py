from fastapi import APIRouter, File, UploadFile
from pydantic import BaseModel

from services.format import format_service
from services.transcription import transcription_service

router = APIRouter(prefix="/transcribe", tags=["transcribe"])


class TranscribeResponse(BaseModel):
    transcript: str | None
    raw_transcript: str | None = None


@router.post("", response_model=TranscribeResponse)
async def transcribe_audio(audio: UploadFile = File(...)):
    audio_bytes = await audio.read()
    ct = audio.content_type or "audio/mp4"
    raw_transcript = await transcription_service.transcribe_bytes(audio_bytes, ct)
    transcript = await format_service.format_transcript(raw_transcript)
    return TranscribeResponse(transcript=transcript, raw_transcript=raw_transcript)
