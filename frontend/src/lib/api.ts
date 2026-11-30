import type {
  AIUsageSummary,
  AnalyticsOverview,
  AuthUser,
  BrandProfile,
  CopilotMessage,
  GeneratedPostPackage,
  GoogleBusinessOverview,
  GoogleBusinessProfileSummary,
  InstagramAccount,
  PublishActivityEvent,
  ScheduledPost,
} from "./types";

const DIRECT_BACKEND_BASE = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
).replace(/\/$/, "");

async function rawRequest<T>(url: string, init?: RequestInit, redirectOn401 = true): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });
  if (!res.ok) {
    if (res.status === 401 && redirectOn401 && typeof window !== "undefined") {
      const path = window.location.pathname;
      if (path !== "/login" && path !== "/") {
        const nextUrl = `${path}${window.location.search}`;
        window.location.href = `/login?next=${encodeURIComponent(nextUrl)}`;
      }
    }
    let detail = `Request failed (${res.status})`;
    try {
      const payload = await res.json();
      detail = payload.detail || payload.message || detail;
    } catch {
      // ignore json parse failure
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const normalized = path.startsWith("/api/") ? path.slice(5) : path.replace(/^\//, "");
  return rawRequest<T>(`/api/proxy/${normalized}`, init, true);
}

export const api = {
  baseUrl: DIRECT_BACKEND_BASE,

  // User Auth & Session (first-party HttpOnly cookie via Next.js Route Handlers)
  me: () =>
    rawRequest<{ authenticated: boolean; user: AuthUser | null }>(
      "/api/session/me",
      undefined,
      false
    ),
  login: (email: string, password: string) =>
    rawRequest<{ user: AuthUser }>(
      "/api/session/login",
      {
        method: "POST",
        body: JSON.stringify({ email, password }),
      },
      false
    ),
  register: (email: string, password: string, full_name = "") =>
    rawRequest<{ user: AuthUser }>(
      "/api/session/register",
      {
        method: "POST",
        body: JSON.stringify({ email, password, full_name }),
      },
      false
    ),
  logout: () =>
    rawRequest<{ logged_out: boolean }>(
      "/api/session/logout",
      { method: "POST" },
      false
    ),
  changePassword: (current_password: string, new_password: string) =>
    rawRequest<{ updated: boolean }>(
      "/api/session/change-password",
      {
        method: "POST",
        body: JSON.stringify({ current_password, new_password }),
      },
      false
    ),
  getGoogleLoginUrl: (nextPath = "") =>
    apiRequest<{ oauth_url: string; state: string }>(
      nextPath
        ? `/api/users/google/url?next=${encodeURIComponent(nextPath)}`
        : "/api/users/google/url"
    ),

  health: () =>
    apiRequest<{
      status: string;
      environment: string;
      media_storage_provider: string;
      meta_configured: boolean;
      google_business_configured?: boolean;
      gemini_configured: boolean;
    }>("/api/health"),

  // Onboarding & Brand Kit
  listBrands: () => apiRequest<{ brands: BrandProfile[] }>("/api/onboarding/brands"),
  getBrand: (brandId = "") =>
    apiRequest<{ brand: BrandProfile | null }>(
      brandId
        ? `/api/onboarding/brand?brand_id=${encodeURIComponent(brandId)}`
        : "/api/onboarding/brand"
    ),
  fetchBrandFromWebsite: (website_url: string, language: string, use_ai_enrichment = false) =>
    apiRequest<{ brand: BrandProfile }>("/api/onboarding/fetch-brand", {
      method: "POST",
      body: JSON.stringify({ website_url, language, use_ai_enrichment }),
    }),
  suggestBrandFromName: (brand_name: string, language: string, niche_hint = "") =>
    apiRequest<{
      suggestion: {
        brand_name: string;
        niche: string;
        description: string;
        tone_of_voice: string;
        target_audience: string;
        content_pillars: string[];
        posting_goal_per_week: number;
      };
    }>("/api/onboarding/suggest-brand", {
      method: "POST",
      body: JSON.stringify({ brand_name, language, niche_hint }),
    }),
  saveBrand: (brand: Partial<BrandProfile> & { brand_name: string; account_id?: string }) =>
    apiRequest<{ brand: BrandProfile }>("/api/onboarding/brand", {
      method: "PUT",
      body: JSON.stringify(brand),
    }),
  deleteBrand: (brandId: string) =>
    apiRequest<{ deleted: boolean }>(`/api/onboarding/brand/${brandId}`, {
      method: "DELETE",
    }),

  // Instagram OAuth & Accounts
  getInstagramOAuthUrl: (brandId = "", timezoneName?: string) => {
    const tz =
      timezoneName ||
      (typeof Intl !== "undefined"
        ? Intl.DateTimeFormat().resolvedOptions().timeZone
        : "UTC") ||
      "UTC";
    return apiRequest<{ oauth_url: string; state: string }>(
      `/api/auth/instagram/url?brand_id=${encodeURIComponent(brandId)}&timezone_name=${encodeURIComponent(tz)}`
    );
  },
  listAccounts: () => apiRequest<{ accounts: InstagramAccount[] }>("/api/auth/accounts"),
  updateTimezone: (accountId: string, timezone: string) =>
    apiRequest<{ id: string; timezone: string }>(`/api/auth/accounts/${accountId}/timezone`, {
      method: "PATCH",
      body: JSON.stringify({ timezone }),
    }),
  disconnectAccount: (accountId: string) =>
    apiRequest<{ deleted: boolean }>(`/api/auth/accounts/${accountId}`, { method: "DELETE" }),

  // Google Business Profile OAuth, Sync, Reviews & AI Replies
  getGoogleBusinessOAuthUrl: (brandId = "", timezoneName?: string) => {
    const tz =
      timezoneName ||
      (typeof Intl !== "undefined"
        ? Intl.DateTimeFormat().resolvedOptions().timeZone
        : "UTC") ||
      "UTC";
    return apiRequest<{ oauth_url: string; state: string }>(
      `/api/auth/google-business/url?brand_id=${encodeURIComponent(brandId)}&timezone_name=${encodeURIComponent(tz)}`
    );
  },
  listGoogleBusinessProfiles: () =>
    apiRequest<{ profiles: GoogleBusinessProfileSummary[] }>("/api/google-business/profiles"),
  syncGoogleBusinessProfile: (profileId: string) =>
    apiRequest<{
      synced: boolean;
      synced_days: number;
      synced_reviews: number;
      auto_replied: number;
      drafts_prepared: number;
      warnings: string[];
    }>(`/api/google-business/${profileId}/sync`, { method: "POST" }),
  getGoogleBusinessOverview: (profileId: string) =>
    apiRequest<GoogleBusinessOverview>(`/api/google-business/${profileId}/overview`),
  updateGoogleBusinessSettings: (
    profileId: string,
    patch: Partial<{
      auto_reply_enabled: boolean;
      auto_reply_min_stars: number;
      timezone: string;
    }>
  ) =>
    apiRequest<{
      id: string;
      auto_reply_enabled: boolean;
      auto_reply_min_stars: number;
      timezone: string;
    }>(`/api/google-business/${profileId}/settings`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  draftGoogleBusinessReviewReply: (
    profileId: string,
    reviewId: string,
    custom_instruction = ""
  ) =>
    apiRequest<{ reply_text: string; tone_note: string }>(
      `/api/google-business/${profileId}/reviews/${reviewId}/draft-reply`,
      {
        method: "POST",
        body: JSON.stringify({ custom_instruction }),
      }
    ),
  publishGoogleBusinessReviewReply: (
    profileId: string,
    reviewId: string,
    reply_text: string
  ) =>
    apiRequest<{
      id: string;
      reply_comment: string;
      reply_status: string;
      reply_updated_at: string;
    }>(`/api/google-business/${profileId}/reviews/${reviewId}/reply`, {
      method: "POST",
      body: JSON.stringify({ reply_text }),
    }),
  chatGoogleBusinessCopilot: (profileId: string, message: string) =>
    apiRequest<{
      reply: string;
      token_usage?: {
        model: string;
        prompt_tokens: number;
        output_tokens: number;
        cached_tokens?: number;
        total_tokens: number;
        tool_calls?: string[];
      };
    }>(`/api/google-business/${profileId}/chat`, {
      method: "POST",
      body: JSON.stringify({ message }),
    }),
  disconnectGoogleBusinessProfile: (profileId: string) =>
    apiRequest<{ deleted: boolean }>(`/api/google-business/${profileId}`, {
      method: "DELETE",
    }),

  // Analytics & Audit
  syncAccount: (accountId: string) =>
    apiRequest<{ synced: boolean; synced_media_count: number; computed_slots: number }>(
      `/api/analytics/${accountId}/sync`,
      { method: "POST" }
    ),
  getOverview: (accountId: string) =>
    apiRequest<AnalyticsOverview>(`/api/analytics/${accountId}/overview`),
  runAudit: (accountId: string) =>
    apiRequest<{ audit: AnalyticsOverview["ai_audit"] }>(`/api/analytics/${accountId}/audit`, {
      method: "POST",
    }),

  // Media Upload
  uploadMedia: async (
    file: File,
    targetFormat?: "IMAGE" | "REELS" | "CAROUSEL" | "STORIES",
    accountId?: string
  ) => {
    const form = new FormData();
    form.append("file", file);
    const params = new URLSearchParams();
    if (targetFormat) params.set("target_format", targetFormat);
    if (accountId) params.set("account_id", accountId);
    const qs = params.toString();
    const query = qs ? `?${qs}` : "";
    const { upload_token } = await rawRequest<{ upload_token: string }>(
      "/api/session/upload-token",
      { method: "POST" }
    );
    return rawRequest<{
      asset_id?: string;
      url: string;
      media_type: "IMAGE" | "REELS";
      filename: string;
      size_bytes: number;
      provider: string;
      is_public_https: boolean;
      width?: number | null;
      height?: number | null;
      aspect_ratio?: number | null;
      duration_seconds?: number | null;
      warnings?: string[];
    }>(`${DIRECT_BACKEND_BASE}/api/media/upload${query}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${upload_token}` },
      body: form,
    });
  },

  // AI Copilot & Batch Planner
  generatePostPackage: (
    accountId: string,
    payload: {
      topic: string;
      media_type: "REELS" | "IMAGE" | "CAROUSEL" | "STORIES";
      tone_override?: string;
      hashtags_count?: number;
    }
  ) =>
    apiRequest<GeneratedPostPackage>(`/api/ai/${accountId}/generate-post`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  planBatch: (
    accountId: string,
    payload: {
      items: Array<{
        topic: string;
        media_type: "REELS" | "IMAGE" | "CAROUSEL" | "STORIES";
        media_urls: string[];
      }>;
      min_gap_hours?: number;
      generate_copy?: boolean;
    }
  ) =>
    apiRequest<{
      account_id: string;
      timezone: string;
      planned_items: Array<{
        index: number;
        topic: string;
        media_type: "REELS" | "IMAGE" | "CAROUSEL" | "STORIES";
        media_urls: string[];
        recommended_caption: string;
        hashtags: Array<{ hashtag: string; tier: string; why_it_boosts_reach: string }>;
        reach_prediction_note: string;
        scheduled_for: string;
        local_display: string;
        combined_score: number;
        confidence: number;
        rationale: string;
      }>;
    }>(`/api/ai/${accountId}/plan-batch`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getChatHistory: (accountId: string) =>
    apiRequest<{ messages: CopilotMessage[] }>(`/api/ai/${accountId}/chat`),
  getAiUsage: (accountId: string) =>
    apiRequest<AIUsageSummary>(`/api/ai/${accountId}/usage`),
  sendChatMessage: (
    accountId: string,
    message: string,
    media?: {
      media_urls?: string[];
      media_type?: "" | "REELS" | "IMAGE" | "CAROUSEL" | "STORIES";
    }
  ) =>
    apiRequest<CopilotMessage>(`/api/ai/${accountId}/chat`, {
      method: "POST",
      body: JSON.stringify({
        message,
        media_urls: media?.media_urls || [],
        media_type: media?.media_type || "",
      }),
    }),

  // Posts & Queue
  listPosts: (accountId: string) =>
    apiRequest<{ posts: ScheduledPost[] }>(`/api/posts/${accountId}`),
  getPublishActivity: (accountId: string) =>
    apiRequest<{ events: PublishActivityEvent[] }>(`/api/posts/${accountId}/activity`),
  schedulePosts: (
    accountId: string,
    posts: Array<{
      media_type: "IMAGE" | "REELS" | "CAROUSEL" | "STORIES";
      media_urls: string[];
      cover_url?: string;
      caption: string;
      hashtags: string[];
      share_to_feed?: boolean;
      scheduled_for?: string | null;
      status?: "DRAFT" | "QUEUED";
      ai_rationale?: string;
      predicted_score?: number;
    }>
  ) =>
    apiRequest<{ posts: ScheduledPost[] }>(`/api/posts/${accountId}/schedule`, {
      method: "POST",
      body: JSON.stringify({ posts, auto_space_missing_times: true }),
    }),
  publishNow: (
    accountId: string,
    post: {
      media_type: "IMAGE" | "REELS" | "CAROUSEL" | "STORIES";
      media_urls: string[];
      cover_url?: string;
      caption: string;
      hashtags: string[];
      share_to_feed?: boolean;
      ai_rationale?: string;
    }
  ) =>
    apiRequest<{ post: ScheduledPost }>(`/api/posts/${accountId}/publish-now`, {
      method: "POST",
      body: JSON.stringify(post),
    }),
  updatePost: (
    postId: string,
    patch: Partial<{
      caption: string;
      hashtags: string[];
      media_urls: string[];
      scheduled_for: string;
      status: "DRAFT" | "QUEUED";
    }>
  ) =>
    apiRequest<{ post: ScheduledPost }>(`/api/posts/item/${postId}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deletePost: (postId: string) =>
    apiRequest<{ deleted: boolean }>(`/api/posts/item/${postId}`, { method: "DELETE" }),
};
