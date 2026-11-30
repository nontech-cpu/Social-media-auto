import { NextRequest, NextResponse } from "next/server";

const PROTECTED_PREFIXES = ["/onboarding", "/dashboard", "/planner", "/google-business"];

function decodeJwtExp(token: string): number | null {
  try {
    const [bodyB64] = token.split(".");
    if (!bodyB64) return null;
    const norm = bodyB64.replace(/-/g, "+").replace(/_/g, "/");
    const padded = norm + "=".repeat((4 - (norm.length % 4)) % 4);
    const json = JSON.parse(atob(padded)) as { exp?: number; sub?: string };
    if (!json.sub || typeof json.exp !== "number") return null;
    return json.exp;
  } catch {
    return null;
  }
}

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
  if (!isProtected) {
    return NextResponse.next();
  }

  const token = req.cookies.get("sm_session")?.value || "";
  const exp = token ? decodeJwtExp(token) : null;
  const nowSec = Math.floor(Date.now() / 1000);

  if (!token || !exp || exp <= nowSec) {
    const loginUrl = req.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    const res = NextResponse.redirect(loginUrl);
    if (token) {
      res.cookies.delete("sm_session");
    }
    return res;
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/onboarding/:path*",
    "/dashboard/:path*",
    "/planner/:path*",
    "/google-business/:path*",
  ],
};
