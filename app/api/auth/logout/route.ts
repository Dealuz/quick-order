import { NextRequest, NextResponse } from "next/server";
import {
  DEALUZ_BFF_COOKIES,
  getApiBaseUrl,
  getExpiredCookieOptions,
  QUICK_ORDER_CLIENT_ID,
} from "@/lib/dealuz-oauth";

export async function POST(request: NextRequest) {
  const refreshToken = request.cookies.get(DEALUZ_BFF_COOKIES.REFRESH_TOKEN)?.value;

  if (refreshToken) {
    try {
      await fetch(`${getApiBaseUrl()}/oauth/revoke`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_id: QUICK_ORDER_CLIENT_ID,
          token: refreshToken,
        }),
        cache: "no-store",
      });
    } catch {
      // Best-effort server-side revocation; always clear local cookies below
    }
  }

  const res = NextResponse.json({ success: true });
  res.cookies.set(DEALUZ_BFF_COOKIES.ACCESS_TOKEN, "", getExpiredCookieOptions());
  res.cookies.set(DEALUZ_BFF_COOKIES.REFRESH_TOKEN, "", getExpiredCookieOptions());
  res.cookies.set(DEALUZ_BFF_COOKIES.WORKSPACE_ID, "", getExpiredCookieOptions());
  res.cookies.set(DEALUZ_BFF_COOKIES.SESSION_FLAG, "", getExpiredCookieOptions(false));
  return res;
}
