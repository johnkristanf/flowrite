"""create notes table

Revision ID: 0002_notes
Revises: 0001_profiles
Create Date: 2026-12-04 00:00:01.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "0002_notes"
down_revision: Union[str, Sequence[str], None] = "0001_profiles"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "notes",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=False), nullable=False),
        sa.Column("title", sa.String(length=512), nullable=True),
        sa.Column("content", sa.Text(), nullable=True),
        sa.Column("original_transcript", sa.Text(), nullable=True),
        sa.Column("status", sa.String(length=50), server_default="draft", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["profiles.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_notes_user_id"), "notes", ["user_id"], unique=False)

    op.execute("alter table public.notes enable row level security")

    op.execute("""
    do $$
    begin
        if not exists (select 1 from pg_policies where tablename = 'notes' and policyname = 'notes_select_own') then
            create policy "notes_select_own" on public.notes for select to authenticated using (user_id = (select auth.uid()));
        end if;
        if not exists (select 1 from pg_policies where tablename = 'notes' and policyname = 'notes_insert_own') then
            create policy "notes_insert_own" on public.notes for insert to authenticated with check (user_id = (select auth.uid()));
        end if;
        if not exists (select 1 from pg_policies where tablename = 'notes' and policyname = 'notes_update_own') then
            create policy "notes_update_own" on public.notes for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
        end if;
        if not exists (select 1 from pg_policies where tablename = 'notes' and policyname = 'notes_delete_own') then
            create policy "notes_delete_own" on public.notes for delete to authenticated using (user_id = (select auth.uid()));
        end if;
    end $$;
    """)


def downgrade() -> None:
    op.drop_index(op.f("ix_notes_user_id"), table_name="notes")
    op.drop_table("notes")
