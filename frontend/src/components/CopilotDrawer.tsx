"use client";

import { useEffect, useRef, useState } from "react";
import {
  Bot,
  CalendarCheck,
  ImagePlus,
  Loader2,
  Send,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import { api } from "@/lib/api";
import type { AIUsageSummary, CopilotMessage, InstagramAccount } from "@/lib/types";

interface CopilotDrawerProps {
  open: boolean;
  account: InstagramAccount;
  onClose: () => void;
  onPostsUpdated: () => void;
  onLoadDraft: (draft: {
    caption: string;
    hashtags: string[];
    mediaType: "REELS" | "IMAGE" | "CAROUSEL" | "STORIES";
    mediaUrls?: string[];
    scheduledFor?: string;
  }) => void;
}

const STARTER_PROMPTS = [
  "I want to post a Reel today — suggest trending hashtags and the best reach time",
  "Create a bold behind-the-scenes Instagram Story with an interactive poll idea",
  "Should I post today or wait for a better reach window?",
];

export function CopilotDrawer({
  open,
  account,
  onClose,
  onPostsUpdated,
  onLoadDraft,
}: CopilotDrawerProps) {
  const [messages, setMessages] = useState<CopilotMessage[]>([]);
  const [input, setInput] = useState("");
  const [attachedUrls, setAttachedUrls] = useState<string[]>([]);
  const [attachedType, setAttachedType] = useState<
    "" | "REELS" | "IMAGE" | "CAROUSEL" | "STORIES"
  >("");
  const [mediaWarnings, setMediaWarnings] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState("");
  const [error, setError] = useState("");
  const [aiUsage, setAiUsage] = useState<AIUsageSummary | null>(null);
  const [showUsageDetails, setShowUsageDetails] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const fetchUsage = () => {
      api
        .getAiUsage(account.id)
        .then((u) => {
          if (active) setAiUsage(u);
        })
        .catch(() => {});
    };
    const fetchHistory = () => {
      api
        .getChatHistory(account.id)
        .then((res) => {
          if (!active) return;
          setMessages((prev) => {
            const latest = res.messages[res.messages.length - 1];
            const prevLatest = prev[prev.length - 1];
            if (latest?.id !== prevLatest?.id || res.messages.length !== prev.length) {
              if (latest?.structured_payload?.scheduled_post || latest?.structured_payload?.scheduled_posts) {
                onPostsUpdated();
              }
            }
            return res.messages;
          });
        })
        .catch(() => {});
    };
    fetchHistory();
    fetchUsage();
    const onActivity = () => {
      fetchHistory();
      fetchUsage();
    };
    window.addEventListener("socialmediaai:activity-updated", onActivity);
    const timer = setInterval(fetchHistory, 6000);
    return () => {
      active = false;
      window.removeEventListener("socialmediaai:activity-updated", onActivity);
      clearInterval(timer);
    };
  }, [open, account.id, onPostsUpdated]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  if (!open) return null;

  async function handleAttachFiles(files: FileList | File[] | null) {
    const fileArray = files ? Array.from(files) : [];
    if (fileArray.length === 0) return;
    setError("");
    setUploading(true);
    try {
      const urls: string[] = [];
      const warnings: string[] = [];
      let detected: "REELS" | "IMAGE" | "CAROUSEL" = "IMAGE";
      for (const f of fileArray) {
        const res = await api.uploadMedia(f, undefined, account.id);
        urls.push(res.url);
        if (res.warnings?.length) warnings.push(...res.warnings);
        detected = res.media_type;
      }
      const merged = [...attachedUrls, ...urls].slice(0, 10);
      setAttachedUrls(merged);
      setAttachedType(merged.length > 1 ? "CAROUSEL" : detected);
      setMediaWarnings(warnings);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Media upload failed.");
    } finally {
      setUploading(false);
    }
  }

  function handlePasteMedia(e: React.ClipboardEvent) {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === "file" && (item.type.startsWith("image/") || item.type.startsWith("video/"))) {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      handleAttachFiles(files);
    }
  }

  async function handleSend(overrideText?: string) {
    const text = (overrideText ?? input).trim();
    if (!text || sending) return;
    setError("");
    setStatusNote("");
    if (!overrideText) setInput("");

    const sendUrls = [...attachedUrls];
    const sendType = attachedType;
    setAttachedUrls([]);
    setAttachedType("");
    setMediaWarnings([]);

    const optimistic: CopilotMessage = {
      id: `tmp-${Date.now()}`,
      role: "user",
      content: text,
      structured_payload: sendUrls.length
        ? { media_urls: sendUrls, media_type: sendType || "REELS" }
        : null,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);
    setSending(true);
    try {
      const reply = await api.sendChatMessage(account.id, text, {
        media_urls: sendUrls,
        media_type: sendType,
      });
      setMessages((prev) => [...prev, reply]);
      api.getAiUsage(account.id).then(setAiUsage).catch(() => {});
      if (reply.structured_payload?.scheduled_post) {
        onPostsUpdated();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Copilot failed to respond.");
    } finally {
      setSending(false);
    }
  }

  async function handleQuickScheduleOrPublish(
    msg: CopilotMessage,
    mode: "schedule" | "now"
  ) {
    const draft = msg.structured_payload?.draft_post;
    const urls = draft?.media_urls || [];
    if (!draft || urls.length === 0) {
      onLoadDraft({
        caption: draft?.caption || "",
        mediaType: draft?.media_type || "REELS",
        mediaUrls: urls,
        hashtags: msg.structured_payload?.hashtags || [],
        scheduledFor: msg.structured_payload?.recommended_slots?.[0]?.scheduled_for,
      });
      return;
    }

    setError("");
    setStatusNote("");
    setActingId(msg.id);
    try {
      if (mode === "now") {
        const res = await api.publishNow(account.id, {
          media_type: draft.media_type,
          media_urls: urls,
          caption: draft.caption,
          hashtags: msg.structured_payload?.hashtags || [],
          share_to_feed: true,
        });
        setStatusNote(
          res.post.status === "PUBLISHED"
            ? "Post Instagram par live publish ho gayi!"
            : `Publish status: ${res.post.status} ${res.post.last_error || ""}`
        );
      } else {
        const slot = msg.structured_payload?.recommended_slots?.[0];
        await api.schedulePosts(account.id, [
          {
            media_type: draft.media_type,
            media_urls: urls,
            caption: draft.caption,
            hashtags: msg.structured_payload?.hashtags || [],
            share_to_feed: true,
            scheduled_for: slot?.scheduled_for || null,
            status: "QUEUED",
            ai_rationale: slot?.rationale || "",
            predicted_score: slot?.combined_score || 0,
          },
        ]);
        setStatusNote(
          slot
            ? `Queue ho gaya: ${slot.local_display}`
            : "Post smart queue me add ho gaya!"
        );
      }
      onPostsUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setActingId(null);
    }
  }

  return (
    <div className="fixed inset-y-0 right-0 z-50 flex w-full max-w-lg flex-col border-l border-slate-200 bg-white shadow-2xl">
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-100 to-indigo-100 text-emerald-700">
            <Bot className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">AI Social Media Manager</h3>
            <p className="text-[11px] text-slate-500">
              @{account.username} • Attach Reel/Photo &amp; chat naturally
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {aiUsage && (
            <button
              type="button"
              onClick={() => setShowUsageDetails((v) => !v)}
              title="View Gemini token usage breakdown"
              className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
            >
              <Zap className="h-3 w-3 text-amber-600" />
              {aiUsage.total_tokens.toLocaleString()} tokens
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {showUsageDetails && aiUsage && (
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3 text-[11px] text-slate-700">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-amber-800">
              Gemini Token Usage ({aiUsage.request_count} calls)
            </span>
            <span className="text-slate-500">
              {aiUsage.prompt_tokens.toLocaleString()} in
              {aiUsage.cached_tokens > 0
                ? ` (${aiUsage.cached_tokens.toLocaleString()} cached)`
                : ""}{" "}
              + {aiUsage.output_tokens.toLocaleString()} out
            </span>
          </div>
          {Object.keys(aiUsage.by_feature).length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {Object.entries(aiUsage.by_feature).map(([feat, stats]) => (
                <span
                  key={feat}
                  className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] text-slate-700"
                >
                  {feat.split("_").join(" ")}: {stats.total_tokens.toLocaleString()} ({stats.requests}x)
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex-1 space-y-4 overflow-y-auto bg-slate-50/40 p-5">
        {messages.length === 0 && (
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs leading-relaxed text-slate-700">
            <p className="font-semibold text-emerald-700">
              Attach or paste a Photo/Reel and talk naturally:
            </p>
            <p className="text-slate-600">
              Use the <ImagePlus className="inline h-3.5 w-3.5 text-emerald-600" /> button or press <kbd className="rounded border border-slate-300 bg-slate-100 px-1 py-0.5 text-[10px] text-slate-800">Ctrl+V</kbd> to attach media, then ask in any language — the bot analyzes your content, historical reach, and queue to suggest the best caption, trending hashtags, and optimal slot.
            </p>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {STARTER_PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handleSend(p)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left text-[11px] text-slate-700 hover:border-emerald-400 hover:bg-emerald-50 hover:text-slate-900"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => {
          const mediaUrls =
            m.structured_payload?.draft_post?.media_urls ||
            m.structured_payload?.media_urls ||
            [];
          return (
            <div
              key={m.id}
              className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
            >
              <div
                className={`max-w-[92%] rounded-2xl px-4 py-3 text-xs leading-relaxed ${
                  m.role === "user"
                    ? "bg-emerald-600 font-medium text-white shadow-sm"
                    : "border border-slate-200 bg-white text-slate-800 shadow-sm"
                }`}
              >
                {mediaUrls.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {mediaUrls.map((u) => (
                      <span
                        key={u}
                        className={`rounded-md px-2 py-0.5 text-[10px] ${
                          m.role === "user"
                            ? "bg-white/20 text-white"
                            : "border border-emerald-200 bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        Media attached ✓
                      </span>
                    ))}
                  </div>
                )}

                <p className="whitespace-pre-wrap">{m.content}</p>

                {m.structured_payload?.draft_posts &&
                  m.structured_payload.draft_posts.length > 1 &&
                  !m.structured_payload?.scheduled_posts && (
                    <div className="mt-3 space-y-2">
                      {m.structured_payload.draft_posts.map((dp, idx) => (
                        <div
                          key={`${m.id}-dp-${idx}`}
                          className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-800"
                        >
                          <div className="mb-1 flex items-center justify-between gap-2">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                              Post {idx + 1} ({dp.media_type})
                              {dp.recommended_slot?.local_display
                                ? ` • ${dp.recommended_slot.local_display}`
                                : ""}
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                onLoadDraft({
                                  caption: dp.caption || "",
                                  mediaType: dp.media_type || "IMAGE",
                                  mediaUrls: dp.media_urls || [],
                                  hashtags: dp.hashtags || m.structured_payload?.hashtags || [],
                                  scheduledFor: dp.recommended_slot?.scheduled_for,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-slate-800"
                            >
                              <Sparkles className="h-2.5 w-2.5" /> Edit
                            </button>
                          </div>
                          <p className="whitespace-pre-wrap">{dp.caption}</p>
                          {dp.hashtags && dp.hashtags.length > 0 && (
                            <p className="mt-1.5 text-[10px] font-medium text-indigo-600">
                              {dp.hashtags.join(" ")}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                {(!m.structured_payload?.draft_posts ||
                  m.structured_payload.draft_posts.length <= 1) &&
                  m.structured_payload?.draft_post?.caption && (
                    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-800">
                      <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        Proposed Caption ({m.structured_payload.draft_post.media_type})
                      </p>
                      <p className="whitespace-pre-wrap">
                        {m.structured_payload.draft_post.caption}
                      </p>
                    </div>
                  )}

                {(!m.structured_payload?.draft_posts ||
                  m.structured_payload.draft_posts.length <= 1) &&
                  m.structured_payload?.hashtags &&
                  m.structured_payload.hashtags.length > 0 && (
                    <p className="mt-2 text-[11px] font-medium text-indigo-600">
                      {m.structured_payload.hashtags.join(" ")}
                    </p>
                  )}

                {m.structured_payload?.recommended_slots &&
                  m.structured_payload.recommended_slots.length > 0 && (
                    <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 text-[11px] text-emerald-900">
                      <p className="font-semibold">
                        Best Slot: {m.structured_payload.recommended_slots[0].local_display}
                      </p>
                      <p className="mt-0.5 opacity-85">
                        {m.structured_payload.recommended_slots[0].rationale}
                      </p>
                    </div>
                  )}

                {m.structured_payload?.scheduled_posts &&
                m.structured_payload.scheduled_posts.length > 1 ? (
                  <div className="mt-3 space-y-1.5">
                    {m.structured_payload.scheduled_posts.map((sp, idx) => (
                      <div
                        key={sp.id || `${m.id}-sp-${idx}`}
                        className={`rounded-xl border p-2.5 text-[11px] ${
                          sp.status === "FAILED"
                            ? "border-rose-200 bg-rose-50 text-rose-800"
                            : "border-emerald-200 bg-emerald-50 text-emerald-800"
                        }`}
                      >
                        <p className="font-semibold">
                          Post {idx + 1} ({sp.media_type || "IMAGE"}): {sp.status} •{" "}
                          {sp.local_display}
                        </p>
                        {sp.last_error && <p className="mt-1">{sp.last_error}</p>}
                      </div>
                    ))}
                  </div>
                ) : (
                  m.structured_payload?.scheduled_post && (
                    <div
                      className={`mt-3 rounded-xl border p-2.5 text-[11px] ${
                        m.structured_payload.scheduled_post.status === "FAILED"
                          ? "border-rose-200 bg-rose-50 text-rose-800"
                          : "border-emerald-200 bg-emerald-50 text-emerald-800"
                      }`}
                    >
                      <p className="font-semibold">
                        Status: {m.structured_payload.scheduled_post.status} •{" "}
                        {m.structured_payload.scheduled_post.local_display}
                      </p>
                      {m.structured_payload.scheduled_post.published_permalink && (
                        <a
                          href={m.structured_payload.scheduled_post.published_permalink}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 inline-block underline"
                        >
                          View on Instagram →
                        </a>
                      )}
                      {m.structured_payload.scheduled_post.last_error && (
                        <p className="mt-1">{m.structured_payload.scheduled_post.last_error}</p>
                      )}
                    </div>
                  )
                )}

                {m.structured_payload?.draft_post && !m.structured_payload?.scheduled_post && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onLoadDraft({
                          caption: m.structured_payload?.draft_post?.caption || "",
                          mediaType:
                            m.structured_payload?.draft_post?.media_type || "REELS",
                          mediaUrls: m.structured_payload?.draft_post?.media_urls || [],
                          hashtags: m.structured_payload?.hashtags || [],
                          scheduledFor:
                            m.structured_payload?.recommended_slots?.[0]?.scheduled_for,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800"
                    >
                      <Sparkles className="h-3 w-3" /> Preview &amp; Edit
                    </button>

                    {(m.structured_payload.draft_post.media_urls?.length || 0) > 0 && (
                      <>
                        <button
                          type="button"
                          disabled={actingId === m.id}
                          onClick={() => handleQuickScheduleOrPublish(m, "schedule")}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                        >
                          <CalendarCheck className="h-3 w-3" /> Approve &amp; Queue
                        </button>
                        <button
                          type="button"
                          disabled={actingId === m.id}
                          onClick={() => handleQuickScheduleOrPublish(m, "now")}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                        >
                          <Zap className="h-3 w-3" /> Post Now
                        </button>
                      </>
                    )}
                  </div>
                )}

                {m.role === "assistant" && m.structured_payload?.token_usage && (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2 text-[10px] text-slate-500">
                    <span>
                      {m.structured_payload.token_usage.model}
                      {m.structured_payload.token_usage.tool_calls &&
                      m.structured_payload.token_usage.tool_calls.length > 0
                        ? ` • ${m.structured_payload.token_usage.tool_calls.join(", ")}`
                        : ""}
                    </span>
                    <span className="font-medium text-amber-700">
                      ⚡ {m.structured_payload.token_usage.prompt_tokens.toLocaleString()} in
                      {m.structured_payload.token_usage.cached_tokens
                        ? ` (${m.structured_payload.token_usage.cached_tokens.toLocaleString()} cached)`
                        : ""}{" "}
                      + {m.structured_payload.token_usage.output_tokens.toLocaleString()} out ={" "}
                      {m.structured_payload.token_usage.total_tokens.toLocaleString()} tokens
                    </span>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {sending && (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
            <span>Thinking — checking your reach windows, trends &amp; queue...</span>
          </div>
        )}
        {statusNote && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-800">
            {statusNote}
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
            {error}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Attachment preview + Chat Input */}
      <div className="border-t border-slate-200 bg-white p-4">
        {mediaWarnings.length > 0 && (
          <div className="mb-2 space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-800">
            {mediaWarnings.map((warn, i) => (
              <p key={i}>• {warn}</p>
            ))}
          </div>
        )}

        {attachedUrls.length > 0 && (
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800">
              {attachedType} ({attachedUrls.length} file ready)
              <button
                type="button"
                onClick={() => {
                  setAttachedUrls([]);
                  setAttachedType("");
                  setMediaWarnings([]);
                }}
                className="hover:text-rose-600"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="flex items-center gap-2"
        >
          <label
            title="Attach Photo, Carousel or Reel"
            className="flex cursor-pointer items-center justify-center rounded-xl border border-slate-300 bg-slate-50 p-2.5 text-slate-600 hover:border-emerald-500 hover:text-emerald-600"
          >
            {uploading ? (
              <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
            ) : (
              <ImagePlus className="h-4 w-4" />
            )}
            <input
              type="file"
              accept="image/*,video/mp4,video/quicktime"
              multiple
              className="hidden"
              onChange={(e) => handleAttachFiles(e.target.files)}
            />
          </label>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onPaste={handlePasteMedia}
            placeholder="Describe your post or paste an image (Ctrl+V) in any language..."
            className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs text-slate-900 placeholder-slate-400 outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            disabled={sending || uploading}
            className="rounded-xl bg-emerald-600 p-2.5 text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
