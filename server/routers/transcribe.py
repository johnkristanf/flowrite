from fastapi import APIRouter, File, UploadFile
from pydantic import BaseModel

from constants.transcription import DEFAULT_AUDIO_CONTENT_TYPE
from services.format import format_service
from services.transcription import transcription_service

router = APIRouter(prefix="/transcribe", tags=["transcribe"])


class TranscribeResponse(BaseModel):
    transcript: str | None
    raw_transcript: str | None = None


@router.post("", response_model=TranscribeResponse)
async def transcribe_audio(audio: UploadFile = File(...)):
    audio_bytes = await audio.read()
    ct = audio.content_type or DEFAULT_AUDIO_CONTENT_TYPE
    raw_transcript = await transcription_service.transcribe_bytes(audio_bytes, ct)
    transcript = await format_service.format_transcript(raw_transcript)
    return TranscribeResponse(transcript=transcript, raw_transcript=raw_transcript)
