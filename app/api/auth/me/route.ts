import { NextRequest, NextResponse } from "next/server";
import {
  applyBffTokenCookies,
  clearBffAuthCookies,
  DEALUZ_BFF_COOKIES,
  getApiBaseUrl,
  refreshOAuthTokenSingleFlight,
  type BffTokenPayload,
} from "@/lib/dealuz-oauth";

export async function GET(request: NextRequest) {
  const accessToken = request.cookies.get(DEALUZ_BFF_COOKIES.ACCESS_TOKEN)?.value;
  const refreshToken = request.cookies.get(DEALUZ_BFF_COOKIES.REFRESH_TOKEN)?.value;
  let rotatedTokens: BffTokenPayload | null = null;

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

  if ((!upstreamRes || upstreamRes.status === 401) && refreshToken) {
    const td = await refreshOAuthTokenSingleFlight(refreshToken);
    if (td) {
      rotatedTokens = td;
      upstreamRes = await fetchUserInfo(td.access_token);
    }
  }

  if (!upstreamRes || !upstreamRes.ok) {
    const failRes = NextResponse.json(
      { success: false, message: "Session invalid or expired" },
      { status: upstreamRes?.status === 403 ? 403 : 401 }
    );
    if (!upstreamRes || upstreamRes.status === 401) {
      clearBffAuthCookies(failRes);
    }
    return failRes;
  }

  const body = await upstreamRes.json();
  const res = NextResponse.json(body, { status: 200 });
  if (rotatedTokens) {
    applyBffTokenCookies(res, rotatedTokens);
  }
  return res;
}
