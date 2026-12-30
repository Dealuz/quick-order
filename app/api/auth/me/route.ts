import { NextRequest, NextResponse } from "next/server";
import {
  applyBffTokenCookies,
  clearBffAuthCookies,
  DEALUZ_BFF_COOKIES,
  getApiBaseUrl,
  refreshOAuthTokenSingleFlight,
  TransientOAuthError,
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

  const withRotatedCookies = (res: NextResponse) => {
    if (rotatedTokens) {
      applyBffTokenCookies(res, rotatedTokens);
    }
    return res;
  };

  const fetchUserInfo = (token: string) =>
    fetch(`${getApiBaseUrl()}/oauth/userinfo`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });

  try {
    let upstreamRes: Response | null = null;
    if (accessToken) {
      try {
        upstreamRes = await fetchUserInfo(accessToken);
      } catch {
        return NextResponse.json(
          { success: false, message: "Authentication service temporarily unavailable" },
          { status: 502 }
        );
      }
    }

    if ((!upstreamRes || upstreamRes.status === 401) && refreshToken) {
      const td = await refreshOAuthTokenSingleFlight(refreshToken);
      if (td) {
        rotatedTokens = td;
        upstreamRes = await fetchUserInfo(td.access_token);
      } else {
        const failRes = NextResponse.json(
          { success: false, message: "Session expired" },
          { status: 401 }
        );
        clearBffAuthCookies(failRes);
        return failRes;
      }
    }

    if (!upstreamRes) {
      const failRes = NextResponse.json(
        { success: false, message: "Session invalid or expired" },
        { status: 401 }
      );
      clearBffAuthCookies(failRes);
      return failRes;
    }

    if (!upstreamRes.ok) {
      const isAuthFailure = upstreamRes.status === 401;
      const status =
        upstreamRes.status === 403
          ? 403
          : isAuthFailure
            ? 401
            : upstreamRes.status >= 500
              ? upstreamRes.status
              : 502;
      const failRes = NextResponse.json(
        {
          success: false,
          message: isAuthFailure
            ? "Session invalid or expired"
            : "Failed to load user profile",
        },
        { status }
      );
      // Always persist rotated cookies if a rotation succeeded; only clear cookies on 401 without fresh rotation
      if (rotatedTokens) {
        applyBffTokenCookies(failRes, rotatedTokens);
      } else if (isAuthFailure) {
        clearBffAuthCookies(failRes);
      }
      return failRes;
    }

    const body = await upstreamRes.json();
    return withRotatedCookies(NextResponse.json(body, { status: 200 }));
  } catch (err) {
    const status = err instanceof TransientOAuthError ? err.status : 502;
    return withRotatedCookies(
      NextResponse.json(
        { success: false, message: "Temporary authentication service error" },
        { status }
      )
    );
  }
}
