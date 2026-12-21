import { NextRequest, NextResponse } from "next/server";
import {
  DEALUZ_BFF_COOKIES,
  getApiBaseUrl,
  getExpiredCookieOptions,
  getHttpOnlyCookieOptions,
  QUICK_ORDER_CLIENT_ID,
} from "@/lib/dealuz-oauth";

export async function GET(request: NextRequest) {
  let accessToken = request.cookies.get(DEALUZ_BFF_COOKIES.ACCESS_TOKEN)?.value;
  const refreshToken = request.cookies.get(DEALUZ_BFF_COOKIES.REFRESH_TOKEN)?.value;
  let rotatedTokens: { access_token: string; refresh_token: string; expires_in?: number; workspace_id?: string | null } | null = null;

  if (!accessToken && !refreshToken) {
    return NextResponse.json(
      { success: false, message: "Not authenticated" },
      { status: 401 }
    );
  }

  const fetchUserInfo = (token: string) =>
    fetch(`${getApiBaseUrl()}/oauth/userinfo`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });

  let upstreamRes = accessToken ? await fetchUserInfo(accessToken) : null;

  // Attempt single server-side refresh ONLY when access token is missing or expired (401)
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
        upstreamRes = await fetchUserInfo(td.access_token);
      }
    }
  }

  if (!upstreamRes || !upstreamRes.ok) {
    const failRes = NextResponse.json(
      { success: false, message: "Session invalid or expired" },
      { status: upstreamRes?.status === 403 ? 403 : 401 }
    );
    if (!upstreamRes || upstreamRes.status === 401) {
      failRes.cookies.set(DEALUZ_BFF_COOKIES.ACCESS_TOKEN, "", getExpiredCookieOptions());
      failRes.cookies.set(DEALUZ_BFF_COOKIES.REFRESH_TOKEN, "", getExpiredCookieOptions());
      failRes.cookies.set(DEALUZ_BFF_COOKIES.WORKSPACE_ID, "", getExpiredCookieOptions());
      failRes.cookies.set(DEALUZ_BFF_COOKIES.SESSION_FLAG, "", getExpiredCookieOptions(false));
    }
    return failRes;
  }

  const body = await upstreamRes.json();
  const res = NextResponse.json(body, { status: 200 });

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
    if (rotatedTokens.workspace_id) {
      res.cookies.set(
        DEALUZ_BFF_COOKIES.WORKSPACE_ID,
        String(rotatedTokens.workspace_id),
        getHttpOnlyCookieOptions(refreshMaxAge)
      );
    }
  }

  return res;
}
