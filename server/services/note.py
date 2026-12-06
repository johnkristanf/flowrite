from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from models.note import Note
from models.profile import Profile
from schemas.note import NoteCreate, NoteUpdate


class NoteService:
    def list_notes(self, db: Session, user_id: str) -> list[Note]:
        stmt = (
            select(Note)
            .where(Note.user_id == user_id)
            .order_by(Note.updated_at.desc())
        )
        return list(db.scalars(stmt).all())

    def get_note(self, db: Session, user_id: str, note_id: str) -> Note:
        note = db.scalar(
            select(Note).where(Note.id == note_id, Note.user_id == user_id)
        )
        if note is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Note not found",
            )
        return note

    def create_note(self, db: Session, user_id: str, payload: NoteCreate) -> Note:
        # Ensure profile row exists if auth trigger or /auth/google sync did not run (e.g. SQLite tests).
        if db.get(Profile, user_id) is None:
            db.add(Profile(id=user_id))
            db.flush()

        note = Note(
            user_id=user_id,
            title=payload.title,
            content=payload.content,
            original_transcript=payload.original_transcript,
            status="draft",
        )
        db.add(note)
        db.commit()
        db.refresh(note)
        return note

    def update_note(
        self,
        db: Session,
        user_id: str,
        note_id: str,
        payload: NoteUpdate,
    ) -> Note:
        note = self.get_note(db, user_id, note_id)
        prev_title = note.title
        prev_content = note.content
        fields = payload.model_fields_set
        if "title" in fields:
            note.title = payload.title
        if "content" in fields:
            note.content = payload.content
        if payload.status is not None:
            note.status = payload.status
        if payload.applied_message_id:
            snapshot = (
                payload.previous_note.model_dump(mode="json")
                if payload.previous_note is not None
                else {"title": prev_title, "content": prev_content}
            )
            note.chat_history = [
                {**m, "applied": True, "previous_note": snapshot}
                if m.get("id") == payload.applied_message_id
                else m
                for m in (note.chat_history or [])
            ]
        elif payload.reverted_message_id:
            target = next(
                (m for m in (note.chat_history or []) if m.get("id") == payload.reverted_message_id),
                None,
            )
            prev_snapshot = target.get("previous_note") if target else None
            if not isinstance(prev_snapshot, dict):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="No previous note snapshot available to revert",
                )
            note.title = prev_snapshot.get("title")
            note.content = prev_snapshot.get("content")
            note.chat_history = [
                {**m, "applied": False, "previous_note": None}
                if m.get("id") == payload.reverted_message_id
                else m
                for m in (note.chat_history or [])
            ]
        db.commit()
        db.refresh(note)
        return note

    def delete_note(self, db: Session, user_id: str, note_id: str) -> None:
        note = self.get_note(db, user_id, note_id)
        db.delete(note)
        db.commit()


note_service = NoteService()
