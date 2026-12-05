"""create profiles table

Revision ID: 0001_profiles
Revises:
Create Date: 2026-12-05 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op


revision: str = "0001_profiles"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("""
    create table public.profiles (
        id          uuid primary key references auth.users on delete cascade,
        full_name   text,
        avatar_url  text,
        email       text,
        username    text unique,
        bio         text,
        website     text,
        created_at  timestamptz not null default now(),
        updated_at  timestamptz not null default now()
    )
    """)

    op.execute("grant select, update on public.profiles to authenticated")
    op.execute("grant select, insert, update, delete on public.profiles to service_role")
    op.execute("alter table public.profiles enable row level security")

    op.execute("""
    do $$
    begin
        if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'profiles' and policyname = 'profiles_select_own') then
            create policy "profiles_select_own" on public.profiles for select to authenticated using (id = (select auth.uid()));
        end if;
        if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'profiles' and policyname = 'profiles_update_own') then
            create policy "profiles_update_own" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
        end if;
    end $$;
    """)


def downgrade() -> None:
    op.execute("drop table if exists public.profiles")
