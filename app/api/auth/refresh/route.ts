import { NextRequest, NextResponse } from "next/server";
import {
  applyBffTokenCookies,
  clearBffAuthCookies,
  DEALUZ_BFF_COOKIES,
  refreshOAuthTokenSingleFlight,
  TransientOAuthError,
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
    const tokenData = await refreshOAuthTokenSingleFlight(refreshToken);
    if (!tokenData) {
      const failRes = NextResponse.json(
        { success: false, message: "Session expired" },
        { status: 401 }
      );
      clearBffAuthCookies(failRes);
      return failRes;
    }

    const res = NextResponse.json({ success: true });
    applyBffTokenCookies(res, tokenData);
    return res;
  } catch (err) {
    // Keep cookies intact on transient 5xx / network outages
    const status = err instanceof TransientOAuthError ? err.status : 502;
    return NextResponse.json(
      { success: false, message: "Refresh service temporarily unavailable" },
      { status }
    );
  }
}
