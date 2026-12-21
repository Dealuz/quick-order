import { NextRequest, NextResponse } from "next/server";
import {
  DEALUZ_BFF_COOKIES,
  getApiBaseUrl,
  isSafeProxyPathSegments,
} from "@/lib/dealuz-oauth";

/**
 * First-party Next.js BFF API proxy.
 *
 * Security & Concurrency Design:
 * - Rejects path traversal segments (.. / .) before forwarding to ims-server.
 * - Attaches the HttpOnly access token server-side so JWTs never reach client JS.
 * - Does NOT independently call `/oauth/token` refresh on 401 — instead returns
 *   HTTP 401 cleanly (preserving `dealuz_bff_rt`) so `lib/api.ts`'s single-flight
 *   `POST /api/auth/refresh` performs ONE serialized rotation without racing and
 *   triggering refresh-token reuse detection.
 */
async function proxyRequest(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  if (!isSafeProxyPathSegments(path)) {
    return NextResponse.json(
      { success: false, message: "Invalid proxy path" },
      { status: 400 }
    );
  }

  const accessToken = request.cookies.get(DEALUZ_BFF_COOKIES.ACCESS_TOKEN)?.value;
  if (!accessToken) {
    return NextResponse.json(
      { success: false, message: "Authentication required" },
      { status: 401 }
    );
  }

  const workspaceId = request.cookies.get(DEALUZ_BFF_COOKIES.WORKSPACE_ID)?.value;
  const joinedPath = path.join("/");
  const search = new URL(request.url).search;
  const targetUrl = `${getApiBaseUrl()}/${joinedPath}${search}`;

  const hasBody = !["GET", "HEAD"].includes(request.method.toUpperCase());
  const rawBody = hasBody ? await request.arrayBuffer() : undefined;
  const contentType = request.headers.get("content-type");

  const headers = new Headers();
  if (contentType) headers.set("content-type", contentType);
  headers.set("authorization", `Bearer ${accessToken}`);
  if (workspaceId) headers.set("x-workspace-id", workspaceId);

  const upstreamRes = await fetch(targetUrl, {
    method: request.method,
    headers,
    body: rawBody && rawBody.byteLength > 0 ? rawBody : undefined,
    cache: "no-store",
  });

  const responseText = await upstreamRes.text();
  return new NextResponse(responseText, {
    status: upstreamRes.status,
    headers: {
      "content-type":
        upstreamRes.headers.get("content-type") || "application/json",
    },
  });
}

export const GET = proxyRequest;
export const POST = proxyRequest;
export const PUT = proxyRequest;
export const PATCH = proxyRequest;
export const DELETE = proxyRequest;
