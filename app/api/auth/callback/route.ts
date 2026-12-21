import { NextRequest, NextResponse } from "next/server";
import {
  DEALUZ_BFF_COOKIES,
  getApiBaseUrl,
  getExpiredCookieOptions,
  getHttpOnlyCookieOptions,
  isSafeReturnPath,
  QUICK_ORDER_CLIENT_ID,
} from "@/lib/dealuz-oauth";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error");

  const storedState = request.cookies.get(DEALUZ_BFF_COOKIES.OAUTH_STATE)?.value;
  const codeVerifier = request.cookies.get(DEALUZ_BFF_COOKIES.PKCE_VERIFIER)?.value;
  const returnTo = isSafeReturnPath(
    request.cookies.get(DEALUZ_BFF_COOKIES.RETURN_TO)?.value
  );

  const origin =
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "") || url.origin;

  const failRedirect = (reason: string) => {
    const res = NextResponse.redirect(
      `${origin}/login?error=${encodeURIComponent(reason)}`
    );
    res.cookies.set(DEALUZ_BFF_COOKIES.PKCE_VERIFIER, "", getExpiredCookieOptions());
    res.cookies.set(DEALUZ_BFF_COOKIES.OAUTH_STATE, "", getExpiredCookieOptions());
    res.cookies.set(DEALUZ_BFF_COOKIES.RETURN_TO, "", getExpiredCookieOptions());
    return res;
  };

  if (oauthError) {
    return failRedirect(oauthError);
  }
  if (!code || !state || !storedState || state !== storedState || !codeVerifier) {
    return failRedirect("invalid_oauth_state");
  }

  try {
    const redirectUri = `${origin}/api/auth/callback`;
    const tokenRes = await fetch(`${getApiBaseUrl()}/oauth/token`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": request.headers.get("user-agent") || "Dealuz-Quick-Order-BFF",
      },
      body: JSON.stringify({
        grant_type: "authorization_code",
        client_id: QUICK_ORDER_CLIENT_ID,
        code,
        code_verifier: codeVerifier,
        redirect_uri: redirectUri,
      }),
      cache: "no-store",
    });

    const payload = (await tokenRes.json()) as any;
    const tokenData = payload?.data ?? payload;

    if (!tokenRes.ok || !tokenData?.access_token || !tokenData?.refresh_token) {
      return failRedirect(payload?.message || "token_exchange_failed");
    }

    const response = NextResponse.redirect(`${origin}${returnTo}`);

    // Set first-party HttpOnly tokens (NEVER exposed to browser JS or localStorage)
    const accessMaxAge = Number(tokenData.expires_in) || 900;
    const refreshMaxAge = 30 * 24 * 60 * 60; // 30 days

    response.cookies.set(
      DEALUZ_BFF_COOKIES.ACCESS_TOKEN,
      tokenData.access_token,
      getHttpOnlyCookieOptions(accessMaxAge)
    );
    response.cookies.set(
      DEALUZ_BFF_COOKIES.REFRESH_TOKEN,
      tokenData.refresh_token,
      getHttpOnlyCookieOptions(refreshMaxAge)
    );
    if (tokenData.workspace_id) {
      response.cookies.set(
        DEALUZ_BFF_COOKIES.WORKSPACE_ID,
        String(tokenData.workspace_id),
        getHttpOnlyCookieOptions(refreshMaxAge)
      );
    }
    response.cookies.set(DEALUZ_BFF_COOKIES.SESSION_FLAG, "true", {
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: refreshMaxAge,
    });

    // Clear temporary PKCE cookies
    response.cookies.set(DEALUZ_BFF_COOKIES.PKCE_VERIFIER, "", getExpiredCookieOptions());
    response.cookies.set(DEALUZ_BFF_COOKIES.OAUTH_STATE, "", getExpiredCookieOptions());
    response.cookies.set(DEALUZ_BFF_COOKIES.RETURN_TO, "", getExpiredCookieOptions());

    return response;
  } catch {
    return failRedirect("oauth_network_error");
  }
}
