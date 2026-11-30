"""One-off CLI tool to provision a user account and assign/prune legacy records cleanly."""

import argparse
import asyncio
import sys
from pathlib import Path

from sqlalchemy import delete, select

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.database import get_session_factory, init_db  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.models.entities import (  # noqa: E402
    BrandProfile,
    GoogleBusinessProfile,
    InstagramAccount,
    MediaAsset,
    User,
)


async def run(
    *,
    email: str,
    password: str,
    full_name: str,
    keep_usernames: list[str],
    drop_usernames: list[str],
    prune_orphan_brands: bool,
) -> None:
    await init_db()
    factory = get_session_factory()
    norm_email = email.strip().lower()
    keep_set = {u.strip().lower() for u in keep_usernames if u.strip()}
    drop_set = {u.strip().lower() for u in drop_usernames if u.strip()}

    async with factory() as db:
        user = (await db.execute(select(User).where(User.email == norm_email))).scalar_one_or_none()
        if user is None:
            user = User(
                email=norm_email,
                full_name=full_name.strip(),
                password_hash=hash_password(password),
                is_active=True,
            )
            db.add(user)
            await db.flush()
            print(f"Created user: {user.email} (id={user.id})")
        else:
            user.password_hash = hash_password(password)
            if full_name.strip():
                user.full_name = full_name.strip()
            print(f"Updated password for existing user: {user.email} (id={user.id})")

        accounts = (await db.execute(select(InstagramAccount))).scalars().all()
        kept_account_ids: set[str] = set()
        kept_brand_ids: set[str] = set()
        for acc in accounts:
            uname = (acc.username or "").strip().lower()
            if uname in drop_set:
                print(f"Deleting unwanted Instagram account: @{acc.username} ({acc.id})")
                await db.delete(acc)
            elif not keep_set or uname in keep_set or acc.user_id == user.id:
                acc.user_id = user.id
                kept_account_ids.add(acc.id)
                if acc.brand_id:
                    kept_brand_ids.add(acc.brand_id)
                print(f"Assigned @{acc.username} ({acc.id}) -> {user.email}")

        if prune_orphan_brands:
            brands = (await db.execute(select(BrandProfile))).scalars().all()
            for brand in brands:
                if brand.id in kept_brand_ids or brand.user_id == user.id:
                    brand.user_id = user.id
                    print(f"Assigned BrandProfile '{brand.brand_name}' ({brand.id}) -> {user.email}")
                elif brand.user_id is None:
                    print(f"Deleting unassigned BrandProfile '{brand.brand_name}' ({brand.id})")
                    await db.delete(brand)

        assets = (await db.execute(select(MediaAsset))).scalars().all()
        for asset in assets:
            if asset.account_id in kept_account_ids:
                asset.user_id = user.id
            elif asset.account_id is None and asset.user_id is None:
                asset.user_id = user.id

        gbps = (await db.execute(select(GoogleBusinessProfile))).scalars().all()
        for prof in gbps:
            if prof.user_id is None:
                prof.user_id = user.id

        # Remove media assets whose dropped account cascade-deleted
        if drop_set:
            await db.execute(
                delete(MediaAsset).where(
                    MediaAsset.user_id.is_(None),
                    MediaAsset.account_id.is_(None),
                )
            )

        await db.commit()
        print("Migration completed cleanly.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Provision user and assign workspace data.")
    parser.add_argument("--email", required=True)
    parser.add_argument("--password", required=True)
    parser.add_argument("--full-name", default="")
    parser.add_argument("--keep-username", action="append", default=[])
    parser.add_argument("--drop-username", action="append", default=[])
    parser.add_argument("--prune-orphan-brands", action="store_true")
    args = parser.parse_args()

    asyncio.run(
        run(
            email=args.email,
            password=args.password,
            full_name=args.full_name,
            keep_usernames=args.keep_username,
            drop_usernames=args.drop_username,
            prune_orphan_brands=args.prune_orphan_brands,
        )
    )


if __name__ == "__main__":
    main()
