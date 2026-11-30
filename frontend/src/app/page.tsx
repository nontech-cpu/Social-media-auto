"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  CalendarClock,
  Lock,
  ShieldCheck,
  Sparkles,
  Store,
} from "lucide-react";
import { api } from "@/lib/api";
import type { AuthUser } from "@/lib/types";

export default function HomePage() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    api
      .me()
      .then((res) => setUser(res.user))
      .catch(() => setUser(null))
      .finally(() => setChecked(true));
  }, []);

  return (
    <div className="min-h-screen text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-indigo-600 text-white shadow-md shadow-emerald-500/20">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <span className="text-sm font-bold tracking-tight text-slate-900">
                SocialMedia<span className="text-emerald-600">AI</span>
              </span>
              <span className="block text-[11px] text-slate-500">
                Multi-Brand Growth &amp; Auto-Planner
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {checked && user ? (
              <Link
                href="/planner"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700"
              >
                Open Workspace <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  Sign In
                </Link>
                <Link
                  href="/login?mode=register"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700"
                >
                  Get Started <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-24">
        <div className="mx-auto max-w-3xl text-center">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
            <ShieldCheck className="h-3.5 w-3.5" />
            Private Multi-Account Workspaces • Zero Data Sharing
          </div>
          <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
            Plan, Optimize &amp; Auto-Publish All Your{" "}
            <span className="bg-gradient-to-r from-emerald-600 to-indigo-600 bg-clip-text text-transparent">
              Instagram &amp; Google Business
            </span>{" "}
            Channels
          </h1>
          <p className="mt-5 text-base leading-relaxed text-slate-600">
            Connect multiple Instagram Business accounts inside your own private workspace. Get personalized best-time reach heatmaps, AI-crafted captions &amp; hashtags tailored to your brand kit, and automatic publishing.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            {checked && user ? (
              <Link
                href="/planner"
                className="inline-flex items-center gap-2 rounded-2xl bg-emerald-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-emerald-600/20 transition hover:bg-emerald-700"
              >
                Continue as {user.full_name || user.email}
                <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="inline-flex items-center gap-2 rounded-2xl bg-emerald-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-emerald-600/20 transition hover:bg-emerald-700"
                >
                  Sign In to Workspace <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/login?mode=register"
                  className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-6 py-3 text-sm font-semibold text-slate-800 shadow-sm transition hover:bg-slate-50"
                >
                  Create Individual Account
                </Link>
              </>
            )}
          </div>
        </div>

        <div className="mt-16 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              icon: Lock,
              title: "Strict Account Isolation",
              desc: "Every login gets its own encrypted OAuth tokens, brand kits, media library, and schedule.",
              color: "text-emerald-600 bg-emerald-50 border-emerald-200",
            },
            {
              icon: BarChart3,
              title: "Reach & Best-Time AI",
              desc: "Weighted engagement analytics & 7-stage scoring find your peak Reels and Post windows.",
              color: "text-indigo-600 bg-indigo-50 border-indigo-200",
            },
            {
              icon: CalendarClock,
              title: "Smart Auto-Scheduler",
              desc: "Drag-and-drop calendar, batch queue spacing, and automated live Instagram publishing.",
              color: "text-sky-600 bg-sky-50 border-sky-200",
            },
            {
              icon: Store,
              title: "Google Business Suite",
              desc: "Track local Maps/Search visibility and craft polite AI review replies across locations.",
              color: "text-amber-600 bg-amber-50 border-amber-200",
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.title}
                className="glass-panel rounded-2xl p-5 transition hover:-translate-y-0.5"
              >
                <div
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border ${card.color}`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <h2 className="mt-4 text-sm font-bold text-slate-900">{card.title}</h2>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{card.desc}</p>
              </div>
            );
          })}
        </div>

        <footer className="mt-16 flex flex-wrap items-center justify-center gap-6 border-t border-slate-200 pt-8 text-xs text-slate-500">
          <Link href="/privacy" className="hover:text-slate-900">
            Privacy Policy
          </Link>
          <Link href="/data-deletion" className="hover:text-slate-900">
            Data Deletion Instructions
          </Link>
        </footer>
      </main>
    </div>
  );
}
