import { NextRequest, NextResponse } from "next/server";
import {
  DEALUZ_BFF_COOKIES,
  getApiBaseUrl,
  getExpiredCookieOptions,
  getHttpOnlyCookieOptions,
  QUICK_ORDER_CLIENT_ID,
} from "@/lib/dealuz-oauth";

export async function POST(request: NextRequest) {
  const refreshToken = request.cookies.get(DEALUZ_BFF_COOKIES.REFRESH_TOKEN)?.value;
  if (!refreshToken) {
    return NextResponse.json(
      { success: false, message: "No active session" },
      { status: 401 }
    );
  }

  try {
    const tokenRes = await fetch(`${getApiBaseUrl()}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        grant_type: "refresh_token",
        client_id: QUICK_ORDER_CLIENT_ID,
        refresh_token: refreshToken,
      }),
      cache: "no-store",
    });

    const payload = (await tokenRes.json()) as any;
    const tokenData = payload?.data ?? payload;

    if (!tokenRes.ok || !tokenData?.access_token || !tokenData?.refresh_token) {
      const failRes = NextResponse.json(
        { success: false, message: payload?.message || "Session expired" },
        { status: 401 }
      );
      failRes.cookies.set(DEALUZ_BFF_COOKIES.ACCESS_TOKEN, "", getExpiredCookieOptions());
      failRes.cookies.set(DEALUZ_BFF_COOKIES.REFRESH_TOKEN, "", getExpiredCookieOptions());
      failRes.cookies.set(DEALUZ_BFF_COOKIES.WORKSPACE_ID, "", getExpiredCookieOptions());
      failRes.cookies.set(DEALUZ_BFF_COOKIES.SESSION_FLAG, "", getExpiredCookieOptions(false));
      return failRes;
    }

    const res = NextResponse.json({ success: true });
    const accessMaxAge = Number(tokenData.expires_in) || 900;
    const refreshMaxAge = 30 * 24 * 60 * 60;
    res.cookies.set(
      DEALUZ_BFF_COOKIES.ACCESS_TOKEN,
      tokenData.access_token,
      getHttpOnlyCookieOptions(accessMaxAge)
    );
    res.cookies.set(
      DEALUZ_BFF_COOKIES.REFRESH_TOKEN,
      tokenData.refresh_token,
      getHttpOnlyCookieOptions(refreshMaxAge)
    );
    if (tokenData.workspace_id) {
      res.cookies.set(
        DEALUZ_BFF_COOKIES.WORKSPACE_ID,
        String(tokenData.workspace_id),
        getHttpOnlyCookieOptions(refreshMaxAge)
      );
    }
    res.cookies.set(DEALUZ_BFF_COOKIES.SESSION_FLAG, "true", {
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: refreshMaxAge,
    });
    return res;
  } catch {
    return NextResponse.json(
      { success: false, message: "Refresh network error" },
      { status: 502 }
    );
  }
}
