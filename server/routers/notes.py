from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from core.security import get_current_user
from db.session import get_db
from schemas.note import (
    NoteChatRequest,
    NoteChatResponse,
    NoteCreate,
    NoteResponse,
    NoteUpdate,
)
from services.assistant import assistant_service
from services.note import note_service

router = APIRouter(prefix="/notes", tags=["notes"])


@router.get("", response_model=list[NoteResponse])
def list_notes(
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[NoteResponse]:
    return [NoteResponse.model_validate(n) for n in note_service.list_notes(db, user_id)]


@router.get("/{note_id}", response_model=NoteResponse)
def get_note(
    note_id: str,
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NoteResponse:
    return NoteResponse.model_validate(note_service.get_note(db, user_id, note_id))


@router.post("", response_model=NoteResponse, status_code=status.HTTP_201_CREATED)
def create_note(
    payload: NoteCreate,
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NoteResponse:
    return NoteResponse.model_validate(note_service.create_note(db, user_id, payload))


@router.patch("/{note_id}", response_model=NoteResponse)
def update_note(
    note_id: str,
    payload: NoteUpdate,
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NoteResponse:
    return NoteResponse.model_validate(
        note_service.update_note(db, user_id, note_id, payload)
    )


@router.delete("/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_note(
    note_id: str,
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    note_service.delete_note(db, user_id, note_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{note_id}/chat", response_model=NoteChatResponse)
async def chat_on_note(
    note_id: str,
    payload: NoteChatRequest,
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NoteChatResponse:
    return await assistant_service.chat_on_note(db, user_id, note_id, payload)
