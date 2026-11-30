"""Async SQLAlchemy engine, session lifecycle, and schema initialization."""

from collections.abc import AsyncGenerator

from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase

from app.core.config import get_settings


class Base(DeclarativeBase):
    """Base declarative class for all ORM entities."""


_engine: AsyncEngine | None = None
_session_factory: async_sessionmaker[AsyncSession] | None = None


def get_engine() -> AsyncEngine:
    global _engine
    if _engine is None:
        settings = get_settings()
        connect_args: dict[str, object] = {}
        if settings.database_url.startswith("sqlite"):
            connect_args = {"check_same_thread": False}
        elif settings.database_url.startswith("postgresql+asyncpg"):
            # Required for Neon/Supabase PgBouncer pooler endpoints to avoid DuplicatePreparedStatementError
            connect_args = {"statement_cache_size": 0}
        _engine = create_async_engine(
            settings.database_url,
            echo=False,
            pool_pre_ping=True,
            connect_args=connect_args,
        )
    return _engine


def get_session_factory() -> async_sessionmaker[AsyncSession]:
    global _session_factory
    if _session_factory is None:
        _session_factory = async_sessionmaker(
            bind=get_engine(),
            class_=AsyncSession,
            expire_on_commit=False,
        )
    return _session_factory


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    factory = get_session_factory()
    async with factory() as session:
        yield session


async def init_db() -> None:
    """Create database tables if they do not exist and apply safe column migrations."""
    import app.models.entities  # noqa: F401

    engine = get_engine()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        tables_with_user_id = (
            "brand_profiles",
            "instagram_accounts",
            "google_business_profiles",
            "media_assets",
        )
        if conn.dialect.name == "postgresql":
            await conn.execute(
                text(
                    "ALTER TABLE ai_usage_logs ADD COLUMN IF NOT EXISTS cached_tokens INTEGER DEFAULT 0"
                )
            )
            for table_name in tables_with_user_id:
                await conn.execute(
                    text(
                        f"ALTER TABLE {table_name} ADD COLUMN IF NOT EXISTS user_id VARCHAR(36)"
                    )
                )
                await conn.execute(
                    text(
                        f"CREATE INDEX IF NOT EXISTS ix_{table_name}_user_id ON {table_name} (user_id)"
                    )
                )
            # Replace legacy global unique constraints with per-user isolation constraints
            await conn.execute(
                text("DROP INDEX IF EXISTS ix_instagram_accounts_ig_user_id")
            )
            await conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_instagram_accounts_ig_user_id "
                    "ON instagram_accounts (ig_user_id)"
                )
            )
            await conn.execute(
                text(
                    "CREATE UNIQUE INDEX IF NOT EXISTS uq_user_ig_user "
                    "ON instagram_accounts (user_id, ig_user_id) WHERE user_id IS NOT NULL"
                )
            )
            await conn.execute(
                text("DROP INDEX IF EXISTS ix_google_business_profiles_location_name")
            )
            await conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_google_business_profiles_location_name "
                    "ON google_business_profiles (location_name)"
                )
            )
            await conn.execute(
                text(
                    "CREATE UNIQUE INDEX IF NOT EXISTS uq_user_gbp_location "
                    "ON google_business_profiles (user_id, location_name) WHERE user_id IS NOT NULL"
                )
            )
        elif conn.dialect.name == "sqlite":
            cols = (
                await conn.execute(text("PRAGMA table_info(ai_usage_logs)"))
            ).fetchall()
            col_names = {row[1] for row in cols}
            if "cached_tokens" not in col_names:
                await conn.execute(
                    text("ALTER TABLE ai_usage_logs ADD COLUMN cached_tokens INTEGER DEFAULT 0")
                )
            for table_name in tables_with_user_id:
                t_cols = (
                    await conn.execute(text(f"PRAGMA table_info({table_name})"))
                ).fetchall()
                t_names = {row[1] for row in t_cols}
                if "user_id" not in t_names:
                    await conn.execute(
                        text(f"ALTER TABLE {table_name} ADD COLUMN user_id VARCHAR(36)")
                    )


async def dispose_db() -> None:
    global _engine, _session_factory
    if _engine is not None:
        await _engine.dispose()
        _engine = None
        _session_factory = None
