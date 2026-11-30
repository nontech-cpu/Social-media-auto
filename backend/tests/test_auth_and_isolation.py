"""Tests for multi-tenant user authentication, strict workspace isolation, and clean onboarding."""

from datetime import datetime, timezone

import httpx
import pytest

from app.core.database import get_db
from app.core.security import (
    create_session_token,
    get_token_cipher,
    hash_password,
    verify_password,
    verify_session_token,
)
from app.main import app
from app.models.entities import InstagramAccount, ScheduledPost
from app.services.brand_scraper import ScrapedBrand


@pytest.mark.asyncio
async def test_password_hashing_and_session_tokens() -> None:
    pw_hash = hash_password("MySecurePass#99")
    assert pw_hash.startswith("scrypt$")
    assert verify_password("MySecurePass#99", pw_hash) is True
    assert verify_password("wrong-password", pw_hash) is False

    tok = create_session_token("user-123", "user@example.com")
    decoded = verify_session_token(tok)
    assert decoded["sub"] == "user-123"
    assert decoded["email"] == "user@example.com"


@pytest.mark.asyncio
async def test_strict_multi_user_isolation_and_non_mutating_fetch(
    db_session_factory, monkeypatch
) -> None:
    async def override_get_db():
        async with db_session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    try:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # 1. Anonymous user is blocked from all workspace endpoints
            for path in (
                "/api/users/me",
                "/api/auth/accounts",
                "/api/onboarding/brand",
                "/api/onboarding/brands",
                "/api/google-business/profiles",
            ):
                res = await client.get(path)
                assert res.status_code == 401, f"{path} should reject unauthenticated access"

            # 2. Register User A and User B
            r_a = await client.post(
                "/api/users/register",
                json={"email": "alice@example.com", "password": "AlicePassword1!", "full_name": "Alice"},
            )
            assert r_a.status_code == 201
            h_a = {"Authorization": f"Bearer {r_a.json()['access_token']}"}
            user_a_id = r_a.json()["user"]["id"]

            r_b = await client.post(
                "/api/users/register",
                json={"email": "bob@example.com", "password": "BobPassword1!", "full_name": "Bob"},
            )
            assert r_b.status_code == 201
            h_b = {"Authorization": f"Bearer {r_b.json()['access_token']}"}

            # 3. User B starts completely blank — no leaked brand or accounts
            assert (await client.get("/api/onboarding/brand", headers=h_b)).json()["brand"] is None
            assert (await client.get("/api/auth/accounts", headers=h_b)).json()["accounts"] == []

            # 4. Website fetch returns draft preview WITHOUT saving into DB
            async def fake_scrape(_url: str) -> ScrapedBrand:
                return ScrapedBrand(
                    website_url="https://acme-bakery.example",
                    brand_name="Acme Bakery",
                    description="Fresh sourdough & pastries",
                    logo_url="https://acme-bakery.example/logo.png",
                    colors=["#D97706"],
                    raw_text_snippet="Sourdough bread daily",
                )

            from app.api.routes import onboarding as onboarding_route

            monkeypatch.setattr(onboarding_route, "scrape_brand_from_website", fake_scrape)

            fetch_res = await client.post(
                "/api/onboarding/fetch-brand",
                headers=h_a,
                json={"website_url": "https://acme-bakery.example", "language": "English"},
            )
            assert fetch_res.status_code == 200
            preview = fetch_res.json()["brand"]
            assert preview["brand_name"] == "Acme Bakery"
            assert preview["id"] == ""
            assert (await client.get("/api/onboarding/brand", headers=h_a)).json()["brand"] is None

            # 5. Explicitly save Brand Kit under User A; User B still sees None and cannot read/edit A's brand
            saved = await client.put(
                "/api/onboarding/brand",
                headers=h_a,
                json={"brand_name": "Acme Bakery", "niche": "Artisan Bakery", "language": "English"},
            )
            assert saved.status_code == 200
            brand_a_id = saved.json()["brand"]["id"]
            assert (await client.get("/api/onboarding/brand", headers=h_b)).json()["brand"] is None
            assert (
                await client.get(f"/api/onboarding/brand?brand_id={brand_a_id}", headers=h_b)
            ).status_code == 403

            # 6. Connect multiple IG accounts to User A; User B cannot list, read posts, or delete User A's accounts
            cipher = get_token_cipher()
            async with db_session_factory() as db:
                acc1 = InstagramAccount(
                    user_id=user_a_id,
                    brand_id=brand_a_id,
                    ig_user_id="ig_multi_1",
                    username="alice_one",
                    encrypted_access_token=cipher.encrypt("tok1"),
                )
                acc2 = InstagramAccount(
                    user_id=user_a_id,
                    brand_id=brand_a_id,
                    ig_user_id="ig_multi_2",
                    username="alice_two",
                    encrypted_access_token=cipher.encrypt("tok2"),
                )
                db.add_all([acc1, acc2])
                await db.flush()
                post = ScheduledPost(
                    account_id=acc1.id,
                    media_type="IMAGE",
                    media_urls_json=["https://res.cloudinary.com/demo/image/upload/p.jpg"],
                    caption="Private post",
                    hashtags_json=[],
                    scheduled_for=datetime.now(timezone.utc),
                    status="QUEUED",
                )
                db.add(post)
                await db.commit()
                acc1_id, post_id = acc1.id, post.id

            accs_a = (await client.get("/api/auth/accounts", headers=h_a)).json()["accounts"]
            assert len(accs_a) == 2
            assert (await client.get("/api/auth/accounts", headers=h_b)).json()["accounts"] == []

            assert (await client.get(f"/api/posts/{acc1_id}", headers=h_b)).status_code == 403
            assert (await client.delete(f"/api/posts/item/{post_id}", headers=h_b)).status_code == 403
            assert (await client.delete(f"/api/auth/accounts/{acc1_id}", headers=h_b)).status_code == 403

            # 7. Google Sign-In URL uses account picker (prompt=select_account) + callback & exchange work
            from app.core.config import get_settings
            from app.services.google_business_client import GoogleBusinessClient

            settings = get_settings()
            prev_cid, prev_csec = settings.google_client_id, settings.google_client_secret
            settings.google_client_id = "test-google-cid"
            settings.google_client_secret = "test-google-csec"
            try:
                g_url_res = await client.get("/api/users/google/url?next=/planner")
                assert g_url_res.status_code == 200
                g_url = g_url_res.json()["oauth_url"]
                g_state = g_url_res.json()["state"]
                assert "prompt=select_account" in g_url
                assert "openid" in g_url

                async def fake_exchange(self, code: str):
                    return {"access_token": "ya29.test", "refresh_token": "", "expires_at": None, "scope": "openid email profile"}

                async def fake_userinfo(self, token: str):
                    return {"email": "google.user@example.com", "name": "Google Tester"}

                monkeypatch.setattr(GoogleBusinessClient, "exchange_code_for_tokens", fake_exchange)
                monkeypatch.setattr(GoogleBusinessClient, "fetch_userinfo", fake_userinfo)

                cb_res = await client.get(
                    f"/api/auth/google-business/callback?code=g-code&state={g_state}&format=json"
                )
                assert cb_res.status_code == 200
                exchange_tok = cb_res.json()["exchange_token"]
                assert cb_res.json()["email"] == "google.user@example.com"

                ex_res = await client.post("/api/users/google/exchange", json={"token": exchange_tok})
                assert ex_res.status_code == 200
                assert ex_res.json()["user"]["email"] == "google.user@example.com"
                assert "access_token" in ex_res.json()
            finally:
                settings.google_client_id = prev_cid
                settings.google_client_secret = prev_csec
    finally:
        app.dependency_overrides.clear()
