import { NextRequest, NextResponse } from "next/server";
import {
  DEALUZ_BFF_COOKIES,
  getApiBaseUrl,
  getExpiredCookieOptions,
  getHttpOnlyCookieOptions,
  QUICK_ORDER_CLIENT_ID,
} from "@/lib/dealuz-oauth";

async function proxyRequest(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const joinedPath = (path || []).join("/");
  const search = new URL(request.url).search;
  const targetUrl = `${getApiBaseUrl()}/${joinedPath}${search}`;

  let accessToken = request.cookies.get(DEALUZ_BFF_COOKIES.ACCESS_TOKEN)?.value;
  const refreshToken = request.cookies.get(DEALUZ_BFF_COOKIES.REFRESH_TOKEN)?.value;
  const workspaceId = request.cookies.get(DEALUZ_BFF_COOKIES.WORKSPACE_ID)?.value;

  const hasBody = !["GET", "HEAD"].includes(request.method.toUpperCase());
  const rawBody = hasBody ? await request.arrayBuffer() : undefined;
  const contentType = request.headers.get("content-type");

  const forward = (token?: string) => {
    const headers = new Headers();
    if (contentType) headers.set("content-type", contentType);
    if (token) headers.set("authorization", `Bearer ${token}`);
    if (workspaceId) headers.set("x-workspace-id", workspaceId);
    return fetch(targetUrl, {
      method: request.method,
      headers,
      body: rawBody && rawBody.byteLength > 0 ? rawBody : undefined,
      cache: "no-store",
    });
  };

  let upstreamRes = accessToken ? await forward(accessToken) : null;
  let rotatedTokens: { access_token: string; refresh_token: string; expires_in?: number } | null = null;

  // Retry ONCE on HTTP 401 only (NEVER refresh on HTTP 403!)
  if ((!upstreamRes || upstreamRes.status === 401) && refreshToken) {
    const refreshRes = await fetch(`${getApiBaseUrl()}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        grant_type: "refresh_token",
        client_id: QUICK_ORDER_CLIENT_ID,
        refresh_token: refreshToken,
      }),
      cache: "no-store",
    });

    if (refreshRes.ok) {
      const refreshJson = (await refreshRes.json()) as any;
      const td = refreshJson?.data ?? refreshJson;
      if (td?.access_token && td?.refresh_token) {
        rotatedTokens = td;
        accessToken = td.access_token;
        upstreamRes = await forward(td.access_token);
      }
    }
  }

  if (!upstreamRes) {
    return NextResponse.json(
      { success: false, message: "Authentication required" },
      { status: 401 }
    );
  }

  const responseText = await upstreamRes.text();
  const res = new NextResponse(responseText, {
    status: upstreamRes.status,
    headers: {
      "content-type":
        upstreamRes.headers.get("content-type") || "application/json",
    },
  });

  if (rotatedTokens) {
    const accessMaxAge = Number(rotatedTokens.expires_in) || 900;
    const refreshMaxAge = 30 * 24 * 60 * 60;
    res.cookies.set(
      DEALUZ_BFF_COOKIES.ACCESS_TOKEN,
      rotatedTokens.access_token,
      getHttpOnlyCookieOptions(accessMaxAge)
    );
    res.cookies.set(
      DEALUZ_BFF_COOKIES.REFRESH_TOKEN,
      rotatedTokens.refresh_token,
      getHttpOnlyCookieOptions(refreshMaxAge)
    );
  } else if (upstreamRes.status === 401) {
    res.cookies.set(DEALUZ_BFF_COOKIES.ACCESS_TOKEN, "", getExpiredCookieOptions());
    res.cookies.set(DEALUZ_BFF_COOKIES.REFRESH_TOKEN, "", getExpiredCookieOptions());
    res.cookies.set(DEALUZ_BFF_COOKIES.WORKSPACE_ID, "", getExpiredCookieOptions());
    res.cookies.set(DEALUZ_BFF_COOKIES.SESSION_FLAG, "", getExpiredCookieOptions(false));
  }

  return res;
}

export const GET = proxyRequest;
export const POST = proxyRequest;
export const PUT = proxyRequest;
export const PATCH = proxyRequest;
export const DELETE = proxyRequest;
