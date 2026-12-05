"""create auth user profile trigger

Revision ID: 0004_profiles_trigger
Revises: 0003_linkedin
Create Date: 2026-12-05 00:00:03.000000

"""
from typing import Sequence, Union

from alembic import op


revision: str = "0004_profiles_trigger"
down_revision: Union[str, Sequence[str], None] = "0003_linkedin"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("""
    create or replace function public.handle_new_user()
    returns trigger
    language plpgsql
    security definer
    set search_path = ''
    as $$
    begin
        insert into public.profiles (id, full_name, avatar_url, email)
        values (
            new.id,
            coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
            coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture'),
            new.email
        )
        on conflict (id) do nothing;
        return new;
    end;
    $$;
    """)

    op.execute("revoke execute on function public.handle_new_user() from public, anon, authenticated")
    op.execute("drop trigger if exists on_auth_user_created on auth.users")
    op.execute("""
    create trigger on_auth_user_created
        after insert on auth.users
        for each row execute function public.handle_new_user()
    """)

    op.execute("""
    insert into public.profiles (id, full_name, avatar_url, email)
    select
        id,
        coalesce(raw_user_meta_data ->> 'full_name', raw_user_meta_data ->> 'name'),
        coalesce(raw_user_meta_data ->> 'avatar_url', raw_user_meta_data ->> 'picture'),
        email
    from auth.users
    on conflict (id) do nothing
    """)


def downgrade() -> None:
    op.execute("drop trigger if exists on_auth_user_created on auth.users")
    op.execute("drop function if exists public.handle_new_user()")
