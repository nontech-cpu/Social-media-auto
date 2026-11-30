import { NextRequest, NextResponse } from "next/server";
import { BACKEND_BASE, SESSION_COOKIE_NAME } from "@/lib/serverBackend";

export async function POST(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value || "";
  if (token) {
    await fetch(`${BACKEND_BASE}/api/users/logout`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    }).catch(() => {});
  }
  const res = NextResponse.json({ logged_out: true });
  res.cookies.delete(SESSION_COOKIE_NAME);
  return res;
}
