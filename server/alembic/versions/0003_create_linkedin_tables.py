"""create linkedin tables

Revision ID: 0003_linkedin
Revises: 0002_drafts
Create Date: 2026-12-04 00:00:02.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0003_linkedin"
down_revision: Union[str, Sequence[str], None] = "0002_drafts"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "linkedin_connections",
        sa.Column("user_id", sa.String(length=64), nullable=False),
        sa.Column("linkedin_member_id", sa.String(length=255), nullable=False),
        sa.Column("encrypted_access_token", sa.Text(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("user_id"),
    )
    op.create_table(
        "linkedin_oauth_states",
        sa.Column("state_hash", sa.String(length=64), nullable=False),
        sa.Column("user_id", sa.String(length=64), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("state_hash"),
    )
    op.create_index(
        op.f("ix_linkedin_oauth_states_user_id"),
        "linkedin_oauth_states",
        ["user_id"],
        unique=False,
    )

    op.execute("alter table public.linkedin_connections enable row level security")
    op.execute("alter table public.linkedin_oauth_states enable row level security")
    op.execute("revoke all on public.linkedin_connections from anon, authenticated")
    op.execute("revoke all on public.linkedin_oauth_states from anon, authenticated")


def downgrade() -> None:
    op.drop_index(op.f("ix_linkedin_oauth_states_user_id"), table_name="linkedin_oauth_states")
    op.drop_table("linkedin_oauth_states")
    op.drop_table("linkedin_connections")
