"""Database fresh migration utility (Laravel migrate:fresh equivalent for Alembic).

Usage:
    uv run migrate-fresh
    uv run migrate-fresh --seed
    uv run python -m db.migrate_fresh --seed
"""

import argparse
import logging
import sys
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import text

from db.session import SessionLocal, engine

logging.basicConfig(level=logging.INFO, format="%(message)s")
logger = logging.getLogger("migrate_fresh")

PROJECT_ROOT = Path(__file__).resolve().parent.parent
ALEMBIC_INI = PROJECT_ROOT / "alembic.ini"


def drop_all_tables() -> None:
    """Fallback / force drop of all Flowrite application tables and alembic version."""
    logger.info("Dropping public tables with CASCADE...")
    with engine.begin() as conn:
        conn.execute(
            text(
                """
                drop trigger if exists on_auth_user_created on auth.users;
                drop function if exists public.handle_new_user();
                drop table if exists
                    public.linkedin_oauth_states,
                    public.linkedin_connections,
                    public.drafts,
                    public.profiles,
                    public.users,
                    public.alembic_version
                cascade;
                """
            )
        )


def run_migrate_fresh(seed: bool = False, force_drop: bool = False) -> None:
    """Rolls back and re-runs all Alembic migrations from scratch."""
    alembic_cfg = Config(str(ALEMBIC_INI))
    alembic_cfg.set_main_option("script_location", str(PROJECT_ROOT / "alembic"))

    if force_drop:
        drop_all_tables()
    else:
        try:
            logger.info("Rolling back migrations to base...")
            command.downgrade(alembic_cfg, "base")
        except Exception as exc:
            logger.warning(
                f"Downgrade encountered an error ({exc}). Falling back to clean table drop..."
            )
            drop_all_tables()

    logger.info("Running migrations to head...")
    command.upgrade(alembic_cfg, "head")
    logger.info("All migrations successfully applied.")

    logger.info("Database fresh migration complete.")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Fresh migration: rolls back all migrations and migrates from scratch."
    )
    parser.add_argument(
        "--seed",
        "-s",
        action="store_true",
        help="Seed initial data after migrating.",
    )
    parser.add_argument(
        "--force-drop",
        "-f",
        action="store_true",
        help="Force drop tables with CASCADE instead of running Alembic downgrade.",
    )

    args = parser.parse_args()
    try:
        run_migrate_fresh(seed=args.seed, force_drop=args.force_drop)
    except Exception as exc:
        logger.error(f"Migration failed: {exc}")
        sys.exit(1)


if __name__ == "__main__":
    main()
