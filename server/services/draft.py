from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from models.draft import Draft
from models.profile import Profile
from schemas.draft import DraftCreate, DraftUpdate


class DraftService:
    def list_drafts(self, db: Session, user_id: str) -> list[Draft]:
        stmt = (
            select(Draft)
            .where(Draft.user_id == user_id)
            .order_by(Draft.updated_at.desc())
        )
        return list(db.scalars(stmt).all())

    def get_draft(self, db: Session, user_id: str, draft_id: str) -> Draft:
        draft = db.scalar(
            select(Draft).where(Draft.id == draft_id, Draft.user_id == user_id)
        )
        if draft is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Draft not found",
            )
        return draft

    def create_draft(self, db: Session, user_id: str, payload: DraftCreate) -> Draft:
        # Ensure profile row exists if auth trigger or /auth/google sync did not run (e.g. SQLite tests).
        if db.get(Profile, user_id) is None:
            db.add(Profile(id=user_id))
            db.flush()

        draft = Draft(
            user_id=user_id,
            title=payload.title,
            content=payload.content,
            original_transcript=payload.original_transcript,
            status="draft",
        )
        db.add(draft)
        db.commit()
        db.refresh(draft)
        return draft

    def update_draft(
        self,
        db: Session,
        user_id: str,
        draft_id: str,
        payload: DraftUpdate,
    ) -> Draft:
        draft = self.get_draft(db, user_id, draft_id)
        fields = payload.model_fields_set
        if "title" in fields:
            draft.title = payload.title
        if "content" in fields:
            draft.content = payload.content
        if payload.status is not None:
            draft.status = payload.status
        db.commit()
        db.refresh(draft)
        return draft

    def delete_draft(self, db: Session, user_id: str, draft_id: str) -> None:
        draft = self.get_draft(db, user_id, draft_id)
        db.delete(draft)
        db.commit()


draft_service = DraftService()
