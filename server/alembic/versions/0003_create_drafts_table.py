"""create drafts table

Revision ID: 0003_drafts
Revises: 0002_recordings
Create Date: 2026-11-29 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0003_drafts'
down_revision: Union[str, Sequence[str], None] = '0002_recordings'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'drafts',
        sa.Column('id', sa.String(length=64), nullable=False),
        sa.Column('user_id', sa.String(length=64), nullable=False),
        sa.Column('recording_id', sa.String(length=64), nullable=True),
        sa.Column('title', sa.String(length=512), nullable=True),
        sa.Column('content', sa.Text, nullable=True),
        sa.Column('original_transcript', sa.Text, nullable=True),
        sa.Column('status', sa.String(length=50), server_default='draft', nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['recording_id'], ['recordings.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_drafts_user_id'), 'drafts', ['user_id'], unique=False)
    op.create_index(op.f('ix_drafts_recording_id'), 'drafts', ['recording_id'], unique=False)

    op.execute("alter table public.drafts enable row level security")

    op.execute("""
    do $$
    begin
        if not exists (select 1 from pg_policies where tablename = 'drafts' and policyname = 'drafts_select_own') then
            create policy "drafts_select_own" on public.drafts for select to authenticated using (user_id = (select auth.uid())::text);
        end if;
        if not exists (select 1 from pg_policies where tablename = 'drafts' and policyname = 'drafts_insert_own') then
            create policy "drafts_insert_own" on public.drafts for insert to authenticated with check (user_id = (select auth.uid())::text);
        end if;
        if not exists (select 1 from pg_policies where tablename = 'drafts' and policyname = 'drafts_update_own') then
            create policy "drafts_update_own" on public.drafts for update to authenticated using (user_id = (select auth.uid())::text);
        end if;
        if not exists (select 1 from pg_policies where tablename = 'drafts' and policyname = 'drafts_delete_own') then
            create policy "drafts_delete_own" on public.drafts for delete to authenticated using (user_id = (select auth.uid())::text);
        end if;
    end $$;
    """)


def downgrade() -> None:
    op.drop_table('drafts')
