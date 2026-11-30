import { NextRequest, NextResponse } from "next/server";
import { BACKEND_BASE, SESSION_COOKIE_NAME } from "@/lib/serverBackend";

async function handleProxy(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const subPath = path.join("/");
  const search = req.nextUrl.search || "";
  const targetUrl = `${BACKEND_BASE}/api/${subPath}${search}`;

  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value || "";
  const headers = new Headers();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const contentType = req.headers.get("content-type");
  if (contentType) {
    headers.set("Content-Type", contentType);
  }

  let body: BodyInit | undefined = undefined;
  if (req.method !== "GET" && req.method !== "HEAD") {
    body = await req.arrayBuffer();
  }

  try {
    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers,
      body,
      cache: "no-store",
    });

    const respHeaders = new Headers();
    const outType = upstream.headers.get("content-type");
    if (outType) respHeaders.set("Content-Type", outType);
    const buf = await upstream.arrayBuffer();
    return new NextResponse(buf, { status: upstream.status, headers: respHeaders });
  } catch (err) {
    return NextResponse.json(
      { detail: err instanceof Error ? err.message : "Backend API unreachable." },
      { status: 502 }
    );
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  return handleProxy(req, context);
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  return handleProxy(req, context);
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  return handleProxy(req, context);
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  return handleProxy(req, context);
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  return handleProxy(req, context);
}
