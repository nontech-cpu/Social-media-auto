"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  Calendar,
  CheckCircle2,
  ExternalLink,
  Instagram,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Rocket,
  Sparkles,
  Store,
  User,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import { saveSelectedAccountId } from "@/lib/selectedAccount";
import type { AuthUser, InstagramAccount, PublishActivityEvent } from "@/lib/types";

interface NavbarProps {
  accounts?: InstagramAccount[];
  selectedAccountId?: string;
  onSelectAccount?: (id: string) => void;
}

export function Navbar({
  accounts = [],
  selectedAccountId,
  onSelectAccount,
}: NavbarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const activeAccountId = selectedAccountId || accounts[0]?.id || "";

  const [user, setUser] = useState<AuthUser | null>(null);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwStatus, setPwStatus] = useState("");
  const [pwError, setPwError] = useState("");

  const [events, setEvents] = useState<PublishActivityEvent[]>([]);
  const [seenKeys, setSeenKeys] = useState<Record<string, boolean>>({});
  const [bellOpen, setBellOpen] = useState(false);
  const [toastEvent, setToastEvent] = useState<PublishActivityEvent | null>(null);
  const [browserAlertsEnabled, setBrowserAlertsEnabled] = useState(false);
  const initializedForAccRef = useRef<string>("");

  useEffect(() => {
    api
      .me()
      .then((res) => {
        if (res.authenticated && res.user) {
          setUser(res.user);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      setBrowserAlertsEnabled(Notification.permission === "granted");
    }
  }, []);

  useEffect(() => {
    if (!activeAccountId) {
      setEvents([]);
      return;
    }
    const storageKey = `socialmediaai_seen_activity_${activeAccountId}`;
    let storedMap: Record<string, boolean> = {};
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) storedMap = JSON.parse(raw) as Record<string, boolean>;
    } catch {
      storedMap = {};
    }
    setSeenKeys(storedMap);
    initializedForAccRef.current = "";

    let cancelled = false;
    const poll = () => {
      api
        .getPublishActivity(activeAccountId)
        .then(({ events: list }) => {
          if (cancelled) return;
          setEvents(list);

          let currentSeen: Record<string, boolean> = {};
          try {
            const raw = window.localStorage.getItem(storageKey);
            if (raw) currentSeen = JSON.parse(raw) as Record<string, boolean>;
          } catch {
            currentSeen = {};
          }

          if (!initializedForAccRef.current) {
            initializedForAccRef.current = activeAccountId;
            if (Object.keys(currentSeen).length === 0 && list.length > 0) {
              const tenMinsAgo = Date.now() - 10 * 60 * 1000;
              const seeded: Record<string, boolean> = {};
              for (const ev of list) {
                const ts = new Date(ev.published_at || ev.updated_at).getTime();
                if (ts < tenMinsAgo) {
                  seeded[`${ev.id}:${ev.status}`] = true;
                }
              }
              currentSeen = seeded;
              try {
                window.localStorage.setItem(storageKey, JSON.stringify(seeded));
              } catch {
                // ignore
              }
              setSeenKeys(seeded);
            }
          }

          const newestUnseen = list.find((ev) => !currentSeen[`${ev.id}:${ev.status}`]);
          if (newestUnseen) {
            setToastEvent((prev) => {
              if (prev && prev.id === newestUnseen.id && prev.status === newestUnseen.status) {
                return prev;
              }
              if (typeof window !== "undefined") {
                window.dispatchEvent(new CustomEvent("socialmediaai:activity-updated"));
                if (
                  "Notification" in window &&
                  Notification.permission === "granted"
                ) {
                  try {
                    const n = new Notification(
                      newestUnseen.status === "PUBLISHED"
                        ? `Live on @${newestUnseen.username}!`
                        : `Publish Failed (@${newestUnseen.username})`,
                      {
                        body:
                          newestUnseen.status === "PUBLISHED"
                            ? `Your scheduled ${newestUnseen.media_type} was auto-published to Instagram.`
                            : newestUnseen.last_error || "Scheduled post failed.",
                      }
                    );
                    if (newestUnseen.published_permalink) {
                      n.onclick = () => window.open(newestUnseen.published_permalink, "_blank");
                    }
                  } catch {
                    // ignore
                  }
                }
              }
              return newestUnseen;
            });
          }
        })
        .catch(() => {});
    };

    poll();
    const timer = setInterval(poll, 10000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [activeAccountId]);

  const unreadCount = events.filter((ev) => !seenKeys[`${ev.id}:${ev.status}`]).length;

  function markAllRead() {
    if (!activeAccountId) return;
    const next: Record<string, boolean> = { ...seenKeys };
    for (const ev of events) {
      next[`${ev.id}:${ev.status}`] = true;
    }
    setSeenKeys(next);
    setToastEvent(null);
    try {
      window.localStorage.setItem(
        `socialmediaai_seen_activity_${activeAccountId}`,
        JSON.stringify(next)
      );
    } catch {
      // ignore
    }
  }

  function dismissToast(ev: PublishActivityEvent) {
    setToastEvent(null);
    if (!activeAccountId) return;
    const next = { ...seenKeys, [`${ev.id}:${ev.status}`]: true };
    setSeenKeys(next);
    try {
      window.localStorage.setItem(
        `socialmediaai_seen_activity_${activeAccountId}`,
        JSON.stringify(next)
      );
    } catch {
      // ignore
    }
  }

  async function enableDesktopAlerts() {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    const perm = await Notification.requestPermission();
    setBrowserAlertsEnabled(perm === "granted");
  }

  async function handleLogout() {
    await api.logout().catch(() => {});
    router.replace("/login");
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError("");
    setPwStatus("");
    if (newPassword.length < 8) {
      setPwError("New password must be at least 8 characters.");
      return;
    }
    try {
      await api.changePassword(currentPassword, newPassword);
      setPwStatus("Password updated successfully.");
      setCurrentPassword("");
      setNewPassword("");
    } catch (err) {
      setPwError(err instanceof Error ? err.message : "Could not update password.");
    }
  }

  const navItems = [
    { href: "/onboarding", label: "Setup & Brand", icon: Rocket },
    { href: "/dashboard", label: "Analytics & Best Times", icon: LayoutDashboard },
    { href: "/planner", label: "Smart Planner", icon: Calendar },
    { href: "/google-business", label: "Google Business", icon: Store },
  ];

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-slate-200/90 bg-white/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link href="/planner" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-indigo-600 text-white shadow-md shadow-emerald-500/20">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <span className="text-sm font-bold tracking-tight text-slate-900">
                SocialMedia<span className="text-emerald-600">AI</span>
              </span>
              <span className="block text-[11px] text-slate-500">
                Instagram Growth &amp; Auto-Planner
              </span>
            </div>
          </Link>

          <nav className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = pathname?.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            {accounts.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    const nextOpen = !bellOpen;
                    setBellOpen(nextOpen);
                    setUserMenuOpen(false);
                    if (nextOpen && unreadCount > 0) markAllRead();
                  }}
                  title="Publish Notifications"
                  className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-emerald-600 px-1 text-[10px] font-bold text-white">
                      {unreadCount}
                    </span>
                  )}
                </button>

                {bellOpen && (
                  <div className="absolute right-0 mt-2 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
                    <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
                      <span className="text-xs font-semibold text-slate-900">
                        Publish Alerts
                      </span>
                      <div className="flex items-center gap-2">
                        {!browserAlertsEnabled &&
                          typeof window !== "undefined" &&
                          "Notification" in window && (
                            <button
                              type="button"
                              onClick={enableDesktopAlerts}
                              className="rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700 hover:bg-indigo-100"
                            >
                              Enable Browser Alerts
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={() => setBellOpen(false)}
                          className="text-slate-400 hover:text-slate-700"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                      {events.length === 0 ? (
                        <p className="p-4 text-center text-xs text-slate-500">
                          No published or failed posts yet. When a scheduled post goes live, you&apos;ll see its link right here!
                        </p>
                      ) : (
                        events.map((ev) => (
                          <div key={`${ev.id}-${ev.status}`} className="p-3 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`inline-flex items-center gap-1 font-semibold ${
                                  ev.status === "PUBLISHED"
                                    ? "text-emerald-700"
                                    : "text-rose-700"
                                }`}
                              >
                                {ev.status === "PUBLISHED" ? (
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                ) : (
                                  <AlertTriangle className="h-3.5 w-3.5" />
                                )}
                                {ev.status === "PUBLISHED"
                                  ? `${ev.media_type} is live!`
                                  : `${ev.media_type} failed`}
                              </span>
                              <span className="text-[10px] text-slate-400">
                                {new Date(ev.published_at || ev.updated_at).toLocaleTimeString([], {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </span>
                            </div>
                            {ev.caption_preview && (
                              <p className="mt-1 truncate text-[11px] text-slate-500">
                                {ev.caption_preview}
                              </p>
                            )}
                            {ev.last_error && (
                              <p className="mt-1 text-[11px] text-rose-600">{ev.last_error}</p>
                            )}
                            {ev.published_permalink && (
                              <a
                                href={ev.published_permalink}
                                target="_blank"
                                rel="noreferrer"
                                className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 hover:underline"
                              >
                                View on Instagram <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {accounts.length > 0 ? (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5">
                <Instagram className="h-4 w-4 text-pink-600" />
                <select
                  value={selectedAccountId || accounts[0]?.id}
                  onChange={(e) => {
                    saveSelectedAccountId(e.target.value);
                    onSelectAccount?.(e.target.value);
                  }}
                  className="bg-transparent text-xs font-semibold text-slate-900 outline-none"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id} className="bg-white text-slate-900">
                      @{acc.username}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <Link
                href="/onboarding"
                className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700"
              >
                Connect IG Business
              </Link>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setUserMenuOpen((v) => !v);
                  setBellOpen(false);
                }}
                title={user?.email || "Account"}
                className="flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <User className="h-3.5 w-3.5 text-slate-500" />
                <span className="hidden max-w-[110px] truncate md:inline">
                  {user?.full_name || user?.email?.split("@")[0] || "Account"}
                </span>
              </button>

              {userMenuOpen && (
                <div className="absolute right-0 mt-2 w-60 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
                  {user && (
                    <div className="border-b border-slate-100 px-3 py-2">
                      <p className="truncate text-xs font-semibold text-slate-900">
                        {user.full_name || "Workspace Owner"}
                      </p>
                      <p className="truncate text-[11px] text-slate-500">{user.email}</p>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      setPwModalOpen(true);
                      setPwError("");
                      setPwStatus("");
                    }}
                    className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-100"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-slate-500" />
                    Change Password
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-rose-600 hover:bg-rose-50"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {pwModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm">
          <div className="glass-panel w-full max-w-sm rounded-3xl p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Change Password</h2>
              <button
                type="button"
                onClick={() => setPwModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleChangePassword} className="mt-4 space-y-3">
              {pwError && (
                <p className="rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
                  {pwError}
                </p>
              )}
              {pwStatus && (
                <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-700">
                  {pwStatus}
                </p>
              )}
              <div>
                <label className="text-xs font-medium text-slate-700">Current Password</label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700">New Password</label>
                <input
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-xl bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                Update Password
              </button>
            </form>
          </div>
        </div>
      )}

      {toastEvent && (
        <div className="fixed bottom-5 left-5 z-50 flex max-w-sm items-start gap-3 rounded-2xl border border-slate-200 bg-white/95 p-3.5 text-xs shadow-xl backdrop-blur-xl">
          {toastEvent.status === "PUBLISHED" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          )}
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-slate-900">
              {toastEvent.status === "PUBLISHED"
                ? `Your ${toastEvent.media_type} is live on @${toastEvent.username}!`
                : `Scheduled ${toastEvent.media_type} failed`}
            </p>
            {toastEvent.caption_preview && (
              <p className="mt-0.5 truncate text-[11px] text-slate-500">
                {toastEvent.caption_preview}
              </p>
            )}
            {toastEvent.last_error && (
              <p className="mt-0.5 text-[11px] text-rose-600">{toastEvent.last_error}</p>
            )}
            {toastEvent.published_permalink && (
              <a
                href={toastEvent.published_permalink}
                target="_blank"
                rel="noreferrer"
                className="mt-1.5 inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
              >
                View Live Post <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
          <button
            type="button"
            onClick={() => dismissToast(toastEvent)}
            className="text-slate-400 hover:text-slate-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </>
  );
}
