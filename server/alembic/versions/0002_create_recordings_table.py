"""create recordings table

Revision ID: 0002_recordings
Revises: 0001_users
Create Date: 2026-11-29 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0002_recordings'
down_revision: Union[str, Sequence[str], None] = '0001_users'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'recordings',
        sa.Column('id', sa.String(length=64), nullable=False),
        sa.Column('user_id', sa.String(length=64), nullable=False),
        sa.Column('audio_url', sa.String(length=1024), nullable=True),
        sa.Column('transcript', sa.Text, nullable=True),
        sa.Column('duration_seconds', sa.Float, nullable=True),
        sa.Column('status', sa.String(length=50), server_default='pending', nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_recordings_user_id'), 'recordings', ['user_id'], unique=False)

    op.execute("alter table public.recordings enable row level security")

    op.execute("""
    do $$
    begin
        if not exists (select 1 from pg_policies where tablename = 'recordings' and policyname = 'recordings_select_own') then
            create policy "recordings_select_own" on public.recordings for select to authenticated using (user_id = (select auth.uid())::text);
        end if;
        if not exists (select 1 from pg_policies where tablename = 'recordings' and policyname = 'recordings_insert_own') then
            create policy "recordings_insert_own" on public.recordings for insert to authenticated with check (user_id = (select auth.uid())::text);
        end if;
        if not exists (select 1 from pg_policies where tablename = 'recordings' and policyname = 'recordings_update_own') then
            create policy "recordings_update_own" on public.recordings for update to authenticated using (user_id = (select auth.uid())::text);
        end if;
        if not exists (select 1 from pg_policies where tablename = 'recordings' and policyname = 'recordings_delete_own') then
            create policy "recordings_delete_own" on public.recordings for delete to authenticated using (user_id = (select auth.uid())::text);
        end if;
    end $$;
    """)


def downgrade() -> None:
    op.drop_table('recordings')
