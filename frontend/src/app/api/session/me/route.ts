import { NextRequest, NextResponse } from "next/server";
import { BACKEND_BASE, SESSION_COOKIE_NAME } from "@/lib/serverBackend";

export async function GET(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value || "";
  if (!token) {
    return NextResponse.json({ authenticated: false, user: null }, { status: 401 });
  }
  try {
    const upstream = await fetch(`${BACKEND_BASE}/api/users/me`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!upstream.ok) {
      const res = NextResponse.json({ authenticated: false, user: null }, { status: 401 });
      if (upstream.status === 401) res.cookies.delete(SESSION_COOKIE_NAME);
      return res;
    }
    const data = await upstream.json();
    return NextResponse.json({ authenticated: true, user: data.user });
  } catch {
    return NextResponse.json(
      { authenticated: false, user: null, detail: "Backend unreachable" },
      { status: 502 }
    );
  }
}
