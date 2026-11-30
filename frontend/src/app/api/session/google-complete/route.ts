import { NextRequest, NextResponse } from "next/server";
import { BACKEND_BASE, COOKIE_OPTIONS, SESSION_COOKIE_NAME } from "@/lib/serverBackend";

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token") || "";
  const rawNext = req.nextUrl.searchParams.get("next") || "/onboarding";
  const safeNext =
    rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/onboarding";

  if (!token) {
    const failUrl = req.nextUrl.clone();
    failUrl.pathname = "/login";
    failUrl.search = "?error=Google+sign-in+token+was+missing.";
    return NextResponse.redirect(failUrl);
  }

  try {
    const upstream = await fetch(`${BACKEND_BASE}/api/users/google/exchange`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
      cache: "no-store",
    });
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok || !data.access_token) {
      const failUrl = req.nextUrl.clone();
      failUrl.pathname = "/login";
      failUrl.search = `?error=${encodeURIComponent(data.detail || "Google sign-in failed.")}`;
      return NextResponse.redirect(failUrl);
    }

    const destUrl = req.nextUrl.clone();
    destUrl.pathname = safeNext.split("?")[0];
    destUrl.search = safeNext.includes("?") ? safeNext.slice(safeNext.indexOf("?")) : "";
    const res = NextResponse.redirect(destUrl);
    res.cookies.set(SESSION_COOKIE_NAME, data.access_token, COOKIE_OPTIONS);
    return res;
  } catch {
    const failUrl = req.nextUrl.clone();
    failUrl.pathname = "/login";
    failUrl.search = "?error=Could+not+complete+Google+sign-in.";
    return NextResponse.redirect(failUrl);
  }
}
