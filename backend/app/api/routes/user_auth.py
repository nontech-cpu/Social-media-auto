"""User registration, login, session verification, and password management routes."""

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import SESSION_COOKIE_NAME, get_current_user
from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import (
    create_session_token,
    create_signed_state,
    hash_password,
    verify_password,
    verify_session_token,
)
from app.models.entities import User
from app.services.google_business_client import GoogleBusinessAPIError, GoogleBusinessClient

router = APIRouter(prefix="/api/users", tags=["users"])


class RegisterRequest(BaseModel):
    email: str = Field(min_length=5, max_length=255)
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(default="", max_length=150)


class LoginRequest(BaseModel):
    email: str = Field(min_length=5, max_length=255)
    password: str = Field(min_length=1, max_length=128)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


def _normalize_email(raw: str) -> str:
    email = raw.strip().lower()
    if "@" not in email or "." not in email.split("@", 1)[-1]:
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    return email


def _serialize_user(user: User) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "full_name": user.full_name,
        "created_at": user.created_at.isoformat() if user.created_at else None,
    }


def _set_session_cookie(response: Response, token: str) -> None:
    is_prod = get_settings().app_env == "production"
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        max_age=7 * 86400,
        httponly=True,
        secure=is_prod,
        samesite="none" if is_prod else "lax",
        path="/",
    )


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register_user(
    body: RegisterRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> dict:
    email = _normalize_email(body.email)
    existing = (await db.execute(select(User).where(User.email == email))).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists. Please sign in.",
        )

    try:
        pw_hash = hash_password(body.password)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    user = User(
        email=email,
        full_name=body.full_name.strip(),
        password_hash=pw_hash,
        is_active=True,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)

    token = create_session_token(user.id, user.email)
    _set_session_cookie(response, token)
    return {"user": _serialize_user(user), "access_token": token}


@router.post("/login")
async def login_user(
    body: LoginRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> dict:
    email = _normalize_email(body.email)
    user = (await db.execute(select(User).where(User.email == email))).scalar_one_or_none()
    if user is None or not verify_password(body.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been deactivated.",
        )

    token = create_session_token(user.id, user.email)
    _set_session_cookie(response, token)
    return {"user": _serialize_user(user), "access_token": token}


@router.post("/logout")
async def logout_user(response: Response) -> dict:
    response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")
    return {"logged_out": True}


@router.get("/me")
async def get_me(current_user: User = Depends(get_current_user)) -> dict:
    return {"user": _serialize_user(current_user)}


@router.post("/upload-token")
async def issue_upload_token(current_user: User = Depends(get_current_user)) -> dict:
    """Issue a short-lived upload-only token so large media uploads bypass serverless body limits."""
    token = create_session_token(
        current_user.id,
        current_user.email,
        ttl_seconds=600,
        scope="upload",
    )
    return {"upload_token": token, "expires_in": 600}


@router.post("/change-password")
async def change_password(
    body: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    if not verify_password(body.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    try:
        current_user.password_hash = hash_password(body.new_password)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    await db.commit()
    return {"updated": True}


class GoogleExchangeRequest(BaseModel):
    token: str = Field(min_length=10)


@router.get("/google/url")
async def get_google_login_url(next_path: str = Query(default="", alias="next")) -> dict:
    """Build a Google Sign-In OAuth URL with account picker (`prompt=select_account`)."""
    settings = get_settings()
    client = GoogleBusinessClient(settings)
    safe_next = next_path if next_path.startswith("/") and not next_path.startswith("//") else ""
    state = create_signed_state({"mode": "user_login", "next": safe_next})
    try:
        oauth_url = client.build_oauth_url(state, login_only=True)
    except GoogleBusinessAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    return {"oauth_url": oauth_url, "state": state}


@router.post("/google/exchange")
async def exchange_google_login_token(
    body: GoogleExchangeRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Exchange a short-lived Google OAuth handoff token for a full 7-day user session."""
    try:
        payload = verify_session_token(
            body.token.strip(), expected_scopes=("google_exchange",)
        )
    except ValueError as exc:
        raise HTTPException(status_code=401, detail=f"Invalid Google sign-in token: {exc}") from exc

    user = await db.get(User, str(payload["sub"]))
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail="User account not found or inactive.")

    session_token = create_session_token(user.id, user.email)
    _set_session_cookie(response, session_token)
    return {"user": _serialize_user(user), "access_token": session_token}

