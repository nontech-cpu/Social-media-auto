"""AI Copilot routes for captions, trending hashtags, smart batch spacing, and chat."""

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from google.genai.errors import APIError as GeminiAPIError
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import get_current_user, get_owned_account
from app.core.config import get_settings
from app.core.database import get_db
from app.models.entities import AIUsageLog, BrandProfile, CopilotMessage, InstagramAccount, User
from app.services.ai_copilot import AICopilotService
from app.services.hashtag_engine import HashtagEngine
from app.services.queue_planner import recommend_slots_for_batch

router = APIRouter(prefix="/api/ai", tags=["ai"])


class GeneratePostRequest(BaseModel):
    topic: str = Field(min_length=2, max_length=1500)
    media_type: Literal["REELS", "IMAGE", "CAROUSEL", "STORIES"] = "REELS"
    tone_override: str = ""
    hashtags_count: int = Field(default=15, ge=0, le=30)


class BatchPlanItemInput(BaseModel):
    topic: str = Field(min_length=2, max_length=1500)
    media_type: Literal["REELS", "IMAGE", "CAROUSEL", "STORIES"] = "REELS"
    media_urls: list[str] = Field(default_factory=list)


class PlanBatchRequest(BaseModel):
    items: list[BatchPlanItemInput] = Field(min_length=1, max_length=20)
    earliest_start: datetime | None = None
    min_gap_hours: int | None = Field(default=None, ge=6, le=168)
    generate_copy: bool = True


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=3000)
    media_urls: list[str] = Field(default_factory=list, max_length=10)
    media_type: Literal["", "REELS", "IMAGE", "CAROUSEL", "STORIES"] = ""


class HashtagLookupRequest(BaseModel):
    topic: str = Field(min_length=2, max_length=1000)
    media_type: Literal["REELS", "IMAGE", "CAROUSEL"] = "REELS"
    count: int = Field(default=15, ge=3, le=30)


async def _load_account_and_brand(
    db: AsyncSession, account_id: str, user: User
) -> tuple[InstagramAccount, BrandProfile | None]:
    account = await get_owned_account(db, account_id, user)
    brand = await db.get(BrandProfile, account.brand_id) if account.brand_id else None
    return account, brand


@router.post("/{account_id}/generate-post")
async def generate_post_package(
    account_id: str,
    body: GeneratePostRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    account, brand = await _load_account_and_brand(db, account_id, current_user)
    try:
        return await AICopilotService(get_settings()).generate_post_package(
            db,
            account,
            brand,
            topic=body.topic,
            media_type=body.media_type,
            tone_override=body.tone_override,
            include_hashtags_count=body.hashtags_count,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except GeminiAPIError as exc:
        raise HTTPException(status_code=502, detail=f"Gemini API error: {exc}") from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"AI generation error: {exc}") from exc


@router.post("/{account_id}/hashtags")
async def recommend_trending_hashtags(
    account_id: str,
    body: HashtagLookupRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    account, brand = await _load_account_and_brand(db, account_id, current_user)
    try:
        return await HashtagEngine(get_settings()).recommend_hashtags(
            db,
            account,
            brand,
            topic=body.topic,
            media_type=body.media_type,
            desired_count=body.count,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except GeminiAPIError as exc:
        raise HTTPException(status_code=502, detail=f"Gemini API error: {exc}") from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"AI generation error: {exc}") from exc


@router.post("/{account_id}/plan-batch")
async def plan_smart_batch_queue(
    account_id: str,
    body: PlanBatchRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    account, brand = await _load_account_and_brand(db, account_id, current_user)
    slots = await recommend_slots_for_batch(
        db,
        account,
        brand,
        count=len(body.items),
        earliest_start=body.earliest_start,
        min_gap_hours=body.min_gap_hours,
    )

    copilot = AICopilotService(get_settings())
    planned_items = []
    for idx, item in enumerate(body.items):
        slot = slots[idx]
        caption = ""
        hashtags: list[dict] = []
        reach_note = ""
        if body.generate_copy:
            try:
                pkg = await copilot.generate_post_package(
                    db,
                    account,
                    brand,
                    topic=item.topic,
                    media_type=item.media_type,
                    include_hashtags_count=12,
                )
                caption = pkg["recommended_caption"]
                hashtags = pkg["hashtags"]
                reach_note = pkg["reach_prediction_note"]
            except RuntimeError:
                pass

        planned_items.append(
            {
                "index": idx,
                "topic": item.topic,
                "media_type": item.media_type,
                "media_urls": item.media_urls,
                "recommended_caption": caption,
                "hashtags": hashtags,
                "reach_prediction_note": reach_note,
                "scheduled_for": slot.scheduled_for_utc.isoformat(),
                "local_display": slot.local_display,
                "combined_score": slot.combined_score,
                "confidence": slot.confidence,
                "rationale": slot.rationale,
            }
        )

    return {"account_id": account.id, "timezone": account.timezone, "planned_items": planned_items}


@router.get("/{account_id}/chat")
async def get_copilot_history(
    account_id: str,
    limit: int = Query(default=100, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    account, _ = await _load_account_and_brand(db, account_id, current_user)
    rows = list(
        reversed(
            (
                await db.execute(
                    select(CopilotMessage)
                    .where(CopilotMessage.account_id == account.id)
                    .order_by(CopilotMessage.created_at.desc())
                    .limit(limit)
                )
            )
            .scalars()
            .all()
        )
    )
    return {
        "messages": [
            {
                "id": m.id,
                "role": m.role,
                "content": m.content,
                "structured_payload": m.structured_payload_json,
                "created_at": m.created_at.isoformat(),
            }
            for m in rows
        ]
    }


@router.post("/{account_id}/chat")
async def send_copilot_message(
    account_id: str,
    body: ChatRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    account, brand = await _load_account_and_brand(db, account_id, current_user)
    try:
        return await AICopilotService(get_settings()).chat_with_copilot(
            db,
            account,
            brand,
            body.message,
            media_urls=body.media_urls,
            media_type=body.media_type,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except GeminiAPIError as exc:
        raise HTTPException(status_code=502, detail=f"Gemini API error: {exc}") from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"AI generation error: {exc}") from exc


@router.get("/{account_id}/usage")
async def get_ai_token_usage(
    account_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Return real Gemini token usage summary and recent request breakdown for an account."""
    account, _ = await _load_account_and_brand(db, account_id, current_user)
    rows = (
        await db.execute(
            select(AIUsageLog)
            .where(AIUsageLog.account_id == account.id)
            .order_by(AIUsageLog.created_at.desc())
            .limit(200)
        )
    ).scalars().all()

    by_feature: dict[str, dict[str, int]] = {}
    for row in rows:
        bucket = by_feature.setdefault(
            row.feature,
            {
                "requests": 0,
                "prompt_tokens": 0,
                "output_tokens": 0,
                "cached_tokens": 0,
                "total_tokens": 0,
            },
        )
        bucket["requests"] += 1
        bucket["prompt_tokens"] += row.prompt_tokens
        bucket["output_tokens"] += row.output_tokens
        bucket["cached_tokens"] += row.cached_tokens
        bucket["total_tokens"] += row.total_tokens

    return {
        "account_id": account.id,
        "request_count": len(rows),
        "prompt_tokens": sum(r.prompt_tokens for r in rows),
        "output_tokens": sum(r.output_tokens for r in rows),
        "thoughts_tokens": sum(r.thoughts_tokens for r in rows),
        "cached_tokens": sum(r.cached_tokens for r in rows),
        "total_tokens": sum(r.total_tokens for r in rows),
        "by_feature": by_feature,
        "recent_logs": [
            {
                "id": r.id,
                "feature": r.feature,
                "model": r.model,
                "prompt_tokens": r.prompt_tokens,
                "output_tokens": r.output_tokens,
                "cached_tokens": r.cached_tokens,
                "total_tokens": r.total_tokens,
                "created_at": r.created_at.isoformat(),
            }
            for r in rows[:15]
        ],
    }
