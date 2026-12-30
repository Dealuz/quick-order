import { NextRequest, NextResponse } from "next/server";
import {
  buildDealuzAuthorizeUrl,
  DEALUZ_BFF_COOKIES,
  generateCodeChallenge,
  generateCodeVerifier,
  generateOAuthState,
  getDealuzCoreUrl,
  getHttpOnlyCookieOptions,
  isSafeReturnPath,
  QUICK_ORDER_CLIENT_ID,
  QUICK_ORDER_SCOPES,
} from "@/lib/dealuz-oauth";

const SUPPORTED_LOCALES = new Set(["en", "fr", "rw"]);

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const rawLocale = (url.searchParams.get("locale") || "en").toLowerCase();
  const locale = SUPPORTED_LOCALES.has(rawLocale) ? rawLocale : "en";
  const rawReturnTo = isSafeReturnPath(url.searchParams.get("returnTo"));
  const returnTo = /^\/(en|fr|rw)(\/|$)/.test(rawReturnTo)
    ? rawReturnTo
    : `/${locale}${rawReturnTo}`;

  const codeVerifier = generateCodeVerifier();
  const codeChallenge = await generateCodeChallenge(codeVerifier);
  const state = generateOAuthState();

  const origin =
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "") || url.origin;
  const redirectUri = `${origin}/api/auth/callback`;

  const authorizeUrl = buildDealuzAuthorizeUrl({
    dealuzCoreUrl: getDealuzCoreUrl(),
    locale,
    clientId: QUICK_ORDER_CLIENT_ID,
    redirectUri,
    scope: QUICK_ORDER_SCOPES,
    codeChallenge,
    state,
  });

  const response = NextResponse.redirect(authorizeUrl);
  const tempOpts = getHttpOnlyCookieOptions(600); // 10 minutes
  response.cookies.set(DEALUZ_BFF_COOKIES.PKCE_VERIFIER, codeVerifier, tempOpts);
  response.cookies.set(DEALUZ_BFF_COOKIES.OAUTH_STATE, state, tempOpts);
  response.cookies.set(DEALUZ_BFF_COOKIES.RETURN_TO, returnTo, tempOpts);
  return response;
}
