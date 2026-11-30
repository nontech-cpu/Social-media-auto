import { NextRequest, NextResponse } from "next/server";
import { BACKEND_BASE, COOKIE_OPTIONS, SESSION_COOKIE_NAME } from "@/lib/serverBackend";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const upstream = await fetch(`${BACKEND_BASE}/api/users/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    const data = await upstream.json().catch(() => ({ detail: "Registration failed" }));
    if (!upstream.ok) {
      return NextResponse.json(data, { status: upstream.status });
    }
    const res = NextResponse.json({ user: data.user }, { status: 201 });
    if (data.access_token) {
      res.cookies.set(SESSION_COOKIE_NAME, data.access_token, COOKIE_OPTIONS);
    }
    return res;
  } catch (err) {
    return NextResponse.json(
      { detail: err instanceof Error ? err.message : "Could not reach backend auth service." },
      { status: 502 }
    );
  }
}
