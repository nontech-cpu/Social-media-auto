"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Globe,
  Instagram,
  Loader2,
  Palette,
  Plus,
  Share2,
  Sparkles,
  Store,
  Trash2,
} from "lucide-react";
import { api } from "@/lib/api";
import { pickInitialAccountId, saveSelectedAccountId } from "@/lib/selectedAccount";
import type {
  BrandProfile,
  GoogleBusinessProfileSummary,
  InstagramAccount,
} from "@/lib/types";
import { Navbar } from "@/components/Navbar";

const TIMEZONES = [
  "Asia/Kolkata",
  "UTC",
  "America/New_York",
  "America/Los_Angeles",
  "Europe/London",
  "Asia/Dubai",
  "Asia/Singapore",
];

function emptyBrandDraft(lang = "English"): Partial<BrandProfile> {
  return {
    id: undefined,
    website_url: "",
    brand_name: "",
    niche: "",
    description: "",
    tone_of_voice: "",
    target_audience: "",
    language: lang,
    logo_url: "",
    colors: [],
    content_pillars: [],
    posting_goal_per_week: 4,
  };
}

function OnboardingWizard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [language, setLanguage] = useState("English");
  const [savedBrands, setSavedBrands] = useState<BrandProfile[]>([]);
  const [brand, setBrand] = useState<Partial<BrandProfile>>(emptyBrandDraft("English"));
  const [suggesting, setSuggesting] = useState(false);
  const [previewNotice, setPreviewNotice] = useState("");
  const [accounts, setAccounts] = useState<InstagramAccount[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [selectedTz, setSelectedTz] = useState("UTC");
  const [loading, setLoading] = useState(false);
  const [gbpLoading, setGbpLoading] = useState(false);
  const [error, setError] = useState("");
  const [metaConfigured, setMetaConfigured] = useState(true);
  const [gbpConfigured, setGbpConfigured] = useState(true);
  const [gbpProfiles, setGbpProfiles] = useState<GoogleBusinessProfileSummary[]>([]);

  useEffect(() => {
    try {
      const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (browserTz) setSelectedTz(browserTz);
    } catch {
      // Fallback remains UTC
    }
    const errParam = searchParams.get("error") || searchParams.get("gbp_error");
    if (errParam) {
      setError(errParam);
      setStep(3);
    }

    Promise.all([
      api.listBrands().catch(() => ({ brands: [] })),
      api.listAccounts(),
      api.health(),
      api.listGoogleBusinessProfiles().catch(() => ({ profiles: [] })),
    ])
      .then(([brandsRes, accRes, healthRes, gbpRes]) => {
        const userBrands = brandsRes.brands || [];
        setSavedBrands(userBrands);
        if (userBrands.length > 0) {
          const activeBrand = userBrands[0];
          setBrand(activeBrand);
          setWebsiteUrl(activeBrand.website_url || "");
          setLanguage(activeBrand.language || "English");
        }
        setAccounts(accRes.accounts);
        if (accRes.accounts.length > 0) {
          setSelectedAccountId(pickInitialAccountId(accRes.accounts));
        }
        setMetaConfigured(healthRes.meta_configured);
        setGbpConfigured(Boolean(healthRes.google_business_configured));
        setGbpProfiles(gbpRes.profiles || []);
      })
      .catch(() => {
        // handled cleanly by api 401 redirect if unauthenticated
      });
  }, [searchParams]);

  function handleSelectExistingBrand(brandId: string) {
    setError("");
    setPreviewNotice("");
    if (!brandId) {
      handleStartBlankBrand();
      return;
    }
    const found = savedBrands.find((b) => b.id === brandId);
    if (found) {
      setBrand(found);
      setWebsiteUrl(found.website_url || "");
      setLanguage(found.language || "English");
    }
  }

  function handleStartBlankBrand() {
    setError("");
    setPreviewNotice("");
    setWebsiteUrl("");
    setBrand(emptyBrandDraft(language));
  }

  async function handleFetchBrand() {
    if (!websiteUrl.trim()) {
      setError("Enter a website URL or click Continue to fill your Brand Kit yourself.");
      return;
    }
    setError("");
    setPreviewNotice("");
    setLoading(true);
    try {
      const res = await api.fetchBrandFromWebsite(websiteUrl.trim(), language, false);
      setBrand((prev) => ({
        ...emptyBrandDraft(language),
        ...res.brand,
        id: prev.id || undefined,
      }));
      setPreviewNotice("Extracted website title, description & colors as a draft preview. Edit anything before saving.");
      setStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch website metadata.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSuggestBrandFromName() {
    const name = (brand.brand_name || "").trim();
    if (!name) {
      setError("Enter your Brand Name first, then click AI Suggest.");
      return;
    }
    setError("");
    setPreviewNotice("");
    setSuggesting(true);
    try {
      const { suggestion } = await api.suggestBrandFromName(
        name,
        language,
        brand.niche || ""
      );
      setBrand((prev) => ({
        ...prev,
        brand_name: prev.brand_name?.trim() || suggestion.brand_name,
        niche: suggestion.niche,
        description: suggestion.description,
        tone_of_voice: suggestion.tone_of_voice,
        target_audience: suggestion.target_audience,
        content_pillars: suggestion.content_pillars,
        posting_goal_per_week: suggestion.posting_goal_per_week,
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate AI brand suggestions.");
    } finally {
      setSuggesting(false);
    }
  }

  async function handleSaveBrandAndNext() {
    if (!brand.brand_name?.trim()) {
      setError("Please enter your Brand Name.");
      return;
    }
    setError("");
    setPreviewNotice("");
    setLoading(true);
    try {
      const res = await api.saveBrand({
        ...brand,
        brand_name: brand.brand_name.trim(),
        website_url: websiteUrl.trim(),
        language,
        account_id: selectedAccountId || undefined,
      });
      setBrand(res.brand);
      setSavedBrands((prev) => {
        const rest = prev.filter((b) => b.id !== res.brand.id);
        return [res.brand, ...rest];
      });
      setStep(3);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save Brand Kit.");
    } finally {
      setLoading(false);
    }
  }

  async function handleDisconnectAccount(accountId: string, username: string) {
    if (!window.confirm(`Disconnect @${username} from your workspace?`)) return;
    setError("");
    try {
      await api.disconnectAccount(accountId);
      const remaining = accounts.filter((a) => a.id !== accountId);
      setAccounts(remaining);
      if (selectedAccountId === accountId) {
        const nextId = remaining[0]?.id || "";
        saveSelectedAccountId(nextId);
        setSelectedAccountId(nextId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not disconnect account.");
    }
  }

  async function handleConnectInstagram() {
    setError("");
    setLoading(true);
    try {
      const { oauth_url } = await api.getInstagramOAuthUrl(brand.id || "", selectedTz);
      window.location.href = oauth_url;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start Instagram OAuth.");
      setLoading(false);
    }
  }

  async function handleConnectGoogleBusiness() {
    setError("");
    setGbpLoading(true);
    try {
      const { oauth_url } = await api.getGoogleBusinessOAuthUrl(brand.id || "", selectedTz);
      window.location.href = oauth_url;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not start Google Business OAuth."
      );
      setGbpLoading(false);
    }
  }

  const stepsMeta = [
    {
      num: 1 as const,
      title: "Website (Optional)",
      desc: "Optionally read public meta tags & colors from your site.",
      icon: Globe,
    },
    {
      num: 2 as const,
      title: "Your brand",
      desc: "Write your exact brand name, niche, voice & audience.",
      icon: Palette,
    },
    {
      num: 3 as const,
      title: "Connect Channels",
      desc: "Link one or more Instagram & Google Business accounts.",
      icon: Share2,
    },
  ];

  return (
    <div className="min-h-screen">
      <Navbar
        accounts={accounts}
        selectedAccountId={selectedAccountId}
        onSelectAccount={(id) => {
          saveSelectedAccountId(id);
          setSelectedAccountId(id);
        }}
      />

      <main className="mx-auto flex max-w-5xl items-center justify-center px-4 py-12">
        <div className="glass-panel grid w-full overflow-hidden rounded-3xl md:grid-cols-[270px_1fr]">
          <aside className="flex flex-col justify-between border-b border-slate-200 bg-slate-50/90 p-6 md:border-b-0 md:border-r">
            <div>
              <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
                <Sparkles className="h-3 w-3" />
                Brand &amp; Channel Setup
              </div>
              <h1 className="text-lg font-bold text-slate-900">Your Private Workspace</h1>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Configure your brand details in your own words and link your social channels.
              </p>

              <div className="mt-8 space-y-5">
                {stepsMeta.map((item) => {
                  const Icon = item.icon;
                  const done = step > item.num;
                  const active = step === item.num;
                  return (
                    <button
                      key={item.num}
                      type="button"
                      onClick={() => setStep(item.num)}
                      className="flex w-full items-start gap-3 text-left"
                    >
                      <div
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs transition ${
                          done
                            ? "border-emerald-600 bg-emerald-600 text-white"
                            : active
                              ? "border-emerald-600 bg-emerald-50 text-emerald-700"
                              : "border-slate-300 bg-white text-slate-500"
                        }`}
                      >
                        {done ? <CheckCircle2 className="h-4 w-4" /> : <Icon className="h-3.5 w-3.5" />}
                      </div>
                      <div>
                        <p
                          className={`text-xs font-semibold ${
                            active || done ? "text-slate-900" : "text-slate-500"
                          }`}
                        >
                          {item.title}
                        </p>
                        <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                          {item.desc}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <p className="mt-8 text-[11px] font-medium text-slate-500">Step {step} of 3</p>
          </aside>

          <section className="flex flex-col justify-between bg-white p-6 sm:p-8">
            <div>
              {error && (
                <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <span>{error}</span>
                </div>
              )}

              {previewNotice && (
                <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                  {previewNotice}
                </div>
              )}

              {step === 1 && (
                <div className="space-y-5">
                  {savedBrands.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
                      <div>
                        <p className="text-xs font-semibold text-slate-900">Your Saved Brand Kits</p>
                        <p className="text-[11px] text-slate-500">Switch between your brands or start a blank one.</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          value={brand.id || ""}
                          onChange={(e) => handleSelectExistingBrand(e.target.value)}
                          className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-emerald-500"
                        >
                          <option value="">-- New Blank Brand --</option>
                          {savedBrands.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.brand_name || "Untitled Brand"}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={handleStartBlankBrand}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Plus className="h-3.5 w-3.5" /> New
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Globe className="h-4 w-4 text-emerald-600" />
                    <span>Website (Optional)</span>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-700">
                      Website URL (Optional)
                    </label>
                    <p className="mt-1 text-xs text-slate-500">
                      Pulls only your real page title, meta description &amp; colors into a draft preview — nothing is saved until you confirm. No website? Click Continue.
                    </p>
                    <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
                      <input
                        type="url"
                        value={websiteUrl}
                        onChange={(e) => setWebsiteUrl(e.target.value)}
                        placeholder="https://your-website.com"
                        className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder-slate-400 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                      />
                      <button
                        type="button"
                        onClick={handleFetchBrand}
                        disabled={loading}
                        className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-100 disabled:opacity-50"
                      >
                        {loading ? (
                          <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
                        ) : (
                          <Globe className="h-4 w-4 text-emerald-600" />
                        )}
                        Fetch Preview
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-700">
                      Preferred Content Language
                    </label>
                    <select
                      value={language}
                      onChange={(e) => setLanguage(e.target.value)}
                      className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 sm:w-64"
                    >
                      <option value="English">English</option>
                      <option value="Hinglish">Hinglish (Hindi + English)</option>
                      <option value="Hindi">Hindi</option>
                    </select>
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <Palette className="h-4 w-4 text-emerald-600" />
                      <span>Your Brand Kit</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleStartBlankBrand}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        + Clear / New Brand
                      </button>
                      <button
                        type="button"
                        onClick={handleSuggestBrandFromName}
                        disabled={suggesting || !(brand.brand_name || "").trim()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-40"
                      >
                        {suggesting ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Sparkles className="h-3 w-3" />
                        )}
                        AI Suggest (Optional)
                      </button>
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="text-xs font-medium text-slate-700">Brand Name *</label>
                      <input
                        value={brand.brand_name || ""}
                        onChange={(e) => setBrand({ ...brand, brand_name: e.target.value })}
                        placeholder="Enter your brand or page name"
                        className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder-slate-400 outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-700">Niche / Industry</label>
                      <input
                        value={brand.niche || ""}
                        onChange={(e) => setBrand({ ...brand, niche: e.target.value })}
                        placeholder="Enter your niche or category"
                        className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder-slate-400 outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-700">Brand Description</label>
                    <textarea
                      rows={2}
                      value={brand.description || ""}
                      onChange={(e) => setBrand({ ...brand, description: e.target.value })}
                      placeholder="Briefly describe what your brand or creator page offers"
                      className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder-slate-400 outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-700">Tone of Voice</label>
                    <input
                      value={brand.tone_of_voice || ""}
                      onChange={(e) => setBrand({ ...brand, tone_of_voice: e.target.value })}
                      placeholder="Write your preferred writing style"
                      className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder-slate-400 outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-700">Target Audience</label>
                    <input
                      value={brand.target_audience || ""}
                      onChange={(e) => setBrand({ ...brand, target_audience: e.target.value })}
                      placeholder="Who is your primary audience?"
                      className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder-slate-400 outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="text-xs font-medium text-slate-700">
                        Weekly Posting Goal (posts/week)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={14}
                        value={brand.posting_goal_per_week || 4}
                        onChange={(e) =>
                          setBrand({
                            ...brand,
                            posting_goal_per_week: Math.max(1, Math.min(14, Number(e.target.value) || 4)),
                          })
                        }
                        className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-700">Extracted Brand Colors</label>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {brand.colors && brand.colors.length > 0 ? (
                          brand.colors.map((hex) => (
                            <span
                              key={hex}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700"
                            >
                              <span
                                className="h-3 w-3 rounded-full border border-slate-300"
                                style={{ backgroundColor: hex }}
                              />
                              {hex}
                            </span>
                          ))
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            Optional — populated if extracted from website
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Share2 className="h-4 w-4 text-emerald-600" />
                    <span>Connect Channels to Your Workspace</span>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-600">
                    Connect one or multiple Instagram Business / Creator accounts under your personal login. Everything remains strictly private to your account.
                  </p>

                  {!metaConfigured && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800">
                      <strong>Setup Required in `.env`:</strong> `META_APP_ID` and `META_APP_SECRET` are currently empty.
                    </div>
                  )}

                  <div>
                    <label className="text-xs font-medium text-slate-700">
                      Account Timezone (for Best-Time Heatmap &amp; Scheduling)
                    </label>
                    <select
                      value={selectedTz}
                      onChange={(e) => setSelectedTz(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500 sm:w-72"
                    >
                      {(TIMEZONES.includes(selectedTz) ? TIMEZONES : [selectedTz, ...TIMEZONES]).map(
                        (tz) => (
                          <option key={tz} value={tz}>
                            {tz}
                          </option>
                        )
                      )}
                    </select>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5">
                    <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
                      <div className="flex items-center gap-3.5">
                        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600 text-white shadow-md">
                          <Instagram className="h-6 w-6" />
                        </div>
                        <div>
                          <h3 className="text-sm font-semibold text-slate-900">
                            IG Business / Creator
                          </h3>
                          <p className="text-xs text-slate-500">
                            Facebook Login for Business • Insights + Hashtags + Reels Auto-Publish
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleConnectInstagram}
                        disabled={loading}
                        className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
                      >
                        {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        Connect Instagram
                      </button>
                    </div>

                    {accounts.length > 0 && (
                      <div className="mt-4 space-y-2 border-t border-slate-200 pt-4">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                          Your Connected Accounts ({accounts.length})
                        </p>
                        {accounts.map((acc) => (
                          <div
                            key={acc.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs"
                          >
                            <span className="font-semibold text-slate-900">
                              @{acc.username} ({acc.followers_count.toLocaleString()} followers)
                            </span>
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => {
                                  saveSelectedAccountId(acc.id);
                                  router.push("/dashboard");
                                }}
                                className="font-medium text-emerald-700 hover:underline"
                              >
                                Open Analytics →
                              </button>
                              <button
                                type="button"
                                title={`Disconnect @${acc.username}`}
                                onClick={() => handleDisconnectAccount(acc.id, acc.username)}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100"
                              >
                                <Trash2 className="h-3 w-3" /> Disconnect
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5">
                    {!gbpConfigured && (
                      <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                        <strong>Setup Required in `.env`:</strong> `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are currently empty.
                      </div>
                    )}
                    <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
                      <div className="flex items-center gap-3.5">
                        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-tr from-sky-500 via-blue-600 to-emerald-500 text-white shadow-md">
                          <Store className="h-6 w-6" />
                        </div>
                        <div>
                          <h3 className="text-sm font-semibold text-slate-900">
                            Google Business Profile
                          </h3>
                          <p className="text-xs text-slate-500">
                            Google OAuth • Maps &amp; Search Growth Metrics + Polite AI Review Replies
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleConnectGoogleBusiness}
                        disabled={gbpLoading}
                        className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-sky-700 disabled:opacity-50"
                      >
                        {gbpLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        Connect Google Business
                      </button>
                    </div>

                    {gbpProfiles.length > 0 && (
                      <div className="mt-4 space-y-2 border-t border-slate-200 pt-4">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-sky-700">
                          Connected Business Locations
                        </p>
                        {gbpProfiles.map((p) => (
                          <div
                            key={p.id}
                            className="flex items-center justify-between rounded-xl border border-sky-200 bg-white px-3 py-2 text-xs"
                          >
                            <span className="font-semibold text-slate-900">
                              {p.title} ({p.average_rating?.toFixed(1) || "—"}★ • {p.total_review_count || 0} reviews)
                            </span>
                            <button
                              type="button"
                              onClick={() => router.push("/google-business")}
                              className="font-medium text-sky-700 hover:underline"
                            >
                              Open GBP Dashboard →
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="mt-8 flex items-center justify-between border-t border-slate-200 pt-5">
              {step > 1 ? (
                <button
                  type="button"
                  onClick={() => setStep((step - 1) as 1 | 2)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  ← Back
                </button>
              ) : (
                <span className="text-xs text-slate-500">Private Multi-Channel Setup</span>
              )}

              {step === 1 && (
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-800"
                >
                  Continue <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}

              {step === 2 && (
                <button
                  type="button"
                  onClick={handleSaveBrandAndNext}
                  disabled={loading}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                >
                  {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Save Brand Kit &amp; Continue <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}

              {step === 3 && accounts.length > 0 && (
                <button
                  type="button"
                  onClick={() => router.push("/planner")}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-700"
                >
                  Go to Smart Planner <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense fallback={<div className="min-h-screen" />}>
      <OnboardingWizard />
    </Suspense>
  );
}
