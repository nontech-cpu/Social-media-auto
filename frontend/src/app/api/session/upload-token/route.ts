import { NextRequest, NextResponse } from "next/server";
import { BACKEND_BASE, SESSION_COOKIE_NAME } from "@/lib/serverBackend";

export async function POST(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value || "";
  if (!token) {
    return NextResponse.json({ detail: "Not authenticated." }, { status: 401 });
  }
  const upstream = await fetch(`${BACKEND_BASE}/api/users/upload-token`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  const data = await upstream.json().catch(() => ({ detail: "Upload token failed." }));
  return NextResponse.json(data, { status: upstream.status });
}
