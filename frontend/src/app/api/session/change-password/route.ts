import { NextRequest, NextResponse } from "next/server";
import { BACKEND_BASE, SESSION_COOKIE_NAME } from "@/lib/serverBackend";

export async function POST(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value || "";
  if (!token) {
    return NextResponse.json({ detail: "Not authenticated." }, { status: 401 });
  }
  const body = await req.json();
  const upstream = await fetch(`${BACKEND_BASE}/api/users/change-password`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = await upstream.json().catch(() => ({ detail: "Password change failed." }));
  return NextResponse.json(data, { status: upstream.status });
}
