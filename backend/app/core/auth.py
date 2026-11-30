"""Authentication dependencies and per-user resource ownership checks."""

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import verify_session_token
from app.models.entities import (
    BrandProfile,
    GoogleBusinessProfile,
    InstagramAccount,
    ScheduledPost,
    User,
)

SESSION_COOKIE_NAME = "sm_session"


def extract_request_token(request: Request) -> str:
    """Extract session token from Authorization Bearer header or HttpOnly cookie."""
    auth_header = (request.headers.get("authorization") or "").strip()
    if auth_header.lower().startswith("bearer "):
        return auth_header[7:].strip()
    return (request.cookies.get(SESSION_COOKIE_NAME) or "").strip()


async def _resolve_user_from_request(
    request: Request,
    db: AsyncSession,
    *,
    allowed_scopes: tuple[str, ...],
) -> User:
    token = extract_request_token(request)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please sign in.",
        )
    try:
        payload = verify_session_token(token, expected_scopes=allowed_scopes)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid or expired session: {exc}",
        ) from exc

    user = await db.get(User, str(payload["sub"]))
    if user is None or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account not found or inactive.",
        )
    return user


async def get_current_user(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> User:
    """Require an active authenticated user session."""
    return await _resolve_user_from_request(request, db, allowed_scopes=("session",))


async def get_current_upload_user(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> User:
    """Accept either a normal session token or a short-lived upload-scoped token."""
    return await _resolve_user_from_request(
        request, db, allowed_scopes=("session", "upload")
    )


async def get_owned_account(
    db: AsyncSession, account_id: str, user: User
) -> InstagramAccount:
    account = await db.get(InstagramAccount, account_id)
    if account is None:
        raise HTTPException(status_code=404, detail="Instagram account not found.")
    if account.user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied for this Instagram account.")
    return account


async def get_owned_brand(
    db: AsyncSession, brand_id: str, user: User
) -> BrandProfile:
    brand = await db.get(BrandProfile, brand_id)
    if brand is None:
        raise HTTPException(status_code=404, detail="Brand profile not found.")
    if brand.user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied for this brand profile.")
    return brand


async def get_owned_gbp_profile(
    db: AsyncSession, profile_id: str, user: User
) -> GoogleBusinessProfile:
    profile = await db.get(GoogleBusinessProfile, profile_id)
    if profile is None:
        raise HTTPException(status_code=404, detail="Google Business Profile not found.")
    if profile.user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied for this Google Business Profile.")
    return profile


async def get_owned_post(
    db: AsyncSession, post_id: str, user: User
) -> tuple[ScheduledPost, InstagramAccount]:
    post = await db.get(ScheduledPost, post_id)
    if post is None:
        raise HTTPException(status_code=404, detail="Scheduled post not found.")
    account = await get_owned_account(db, post.account_id, user)
    return post, account
