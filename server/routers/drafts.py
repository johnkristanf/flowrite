from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from core.security import get_current_user
from db.session import get_db
from schemas.draft import DraftCreate, DraftResponse, DraftUpdate
from services.draft import draft_service

router = APIRouter(prefix="/drafts", tags=["drafts"])


@router.get("", response_model=list[DraftResponse])
def list_drafts(
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[DraftResponse]:
    return [DraftResponse.model_validate(d) for d in draft_service.list_drafts(db, user_id)]


@router.get("/{draft_id}", response_model=DraftResponse)
def get_draft(
    draft_id: str,
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DraftResponse:
    return DraftResponse.model_validate(draft_service.get_draft(db, user_id, draft_id))


@router.post("", response_model=DraftResponse, status_code=status.HTTP_201_CREATED)
def create_draft(
    payload: DraftCreate,
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DraftResponse:
    return DraftResponse.model_validate(draft_service.create_draft(db, user_id, payload))


@router.patch("/{draft_id}", response_model=DraftResponse)
def update_draft(
    draft_id: str,
    payload: DraftUpdate,
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DraftResponse:
    return DraftResponse.model_validate(
        draft_service.update_draft(db, user_id, draft_id, payload)
    )


@router.delete("/{draft_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_draft(
    draft_id: str,
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    draft_service.delete_draft(db, user_id, draft_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
