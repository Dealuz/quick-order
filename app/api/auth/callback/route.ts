import { NextRequest, NextResponse } from "next/server";
import {
  applyBffTokenCookies,
  DEALUZ_BFF_COOKIES,
  getApiBaseUrl,
  getExpiredCookieOptions,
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
  const localeMatch = returnTo.match(/^\/(en|fr|rw)(\/|$)/);
  const localePrefix = localeMatch ? `/${localeMatch[1]}` : "/en";

  const origin =
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "") || url.origin;

  const clearPkceCookies = (res: NextResponse) => {
    res.cookies.set(DEALUZ_BFF_COOKIES.PKCE_VERIFIER, "", getExpiredCookieOptions());
    res.cookies.set(DEALUZ_BFF_COOKIES.OAUTH_STATE, "", getExpiredCookieOptions());
    res.cookies.set(DEALUZ_BFF_COOKIES.RETURN_TO, "", getExpiredCookieOptions());
  };

  const failRedirect = (code: string) => {
    const res = NextResponse.redirect(
      `${origin}${localePrefix}/login?error=${encodeURIComponent(code)}`
    );
    clearPkceCookies(res);
    return res;
  };

  if (oauthError) {
    const mappedCode =
      oauthError === "access_denied" ? "oauth_denied" : "oauth_failed";
    return failRedirect(mappedCode);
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
      return failRedirect("token_exchange_failed");
    }

    const response = NextResponse.redirect(`${origin}${returnTo}`);
    applyBffTokenCookies(response, tokenData);
    clearPkceCookies(response);
    return response;
  } catch {
    return failRedirect("oauth_network_error");
  }
}
