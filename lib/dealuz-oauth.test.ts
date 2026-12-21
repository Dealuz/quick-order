import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildDealuzAuthorizeUrl,
  generateCodeChallenge,
  generateCodeVerifier,
  isSafeProxyPathSegments,
  isSafeReturnPath,
  QUICK_ORDER_CLIENT_ID,
  QUICK_ORDER_SCOPES,
  refreshOAuthTokenSingleFlight,
} from "./dealuz-oauth";

test("PKCE S256 verifier and RFC 7636 challenge vector match exactly", async () => {
  const verifier = generateCodeVerifier();
  assert.ok(verifier.length >= 43 && verifier.length <= 128);
  assert.doesNotMatch(verifier, /[+/=]/);

  const challenge = await generateCodeChallenge(
    "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
  );
  assert.equal(challenge, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
});

test("buildDealuzAuthorizeUrl targets Dealuz Core /oauth/authorize with least-privilege Quick Order scopes", () => {
  const url = new URL(
    buildDealuzAuthorizeUrl({
      dealuzCoreUrl: "https://app.dealuz.com",
      locale: "en",
      clientId: QUICK_ORDER_CLIENT_ID,
      redirectUri: "https://quick.dealuz.com/api/auth/callback",
      scope: QUICK_ORDER_SCOPES,
      codeChallenge: "test-challenge",
      state: "st-1",
    })
  );

  assert.equal(url.pathname, "/en/oauth/authorize");
  assert.equal(url.searchParams.get("client_id"), "dealuz-quick-order");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.doesNotMatch(url.searchParams.get("scope") || "", /reports:read/);
  assert.equal(isSafeReturnPath("/orders/new"), "/orders/new");
  assert.equal(isSafeReturnPath("https://evil.test"), "/dashboard");
});

test("Quick Order Clean Cutover removes password login form and localStorage JWT persistence", () => {
  const root = process.cwd();

  const loginPage = fs.readFileSync(
    path.join(root, "app/[locale]/login/page.tsx"),
    "utf8"
  );
  assert.match(loginPage, /Sign in with Dealuz/);
  assert.match(loginPage, /\/api\/auth\/login/);
  assert.match(loginPage, /clearLegacyAuthStorage/);
  assert.doesNotMatch(loginPage, /type="password"/);
  assert.doesNotMatch(loginPage, /<(input|button|select|textarea)\b/);

  const apiSrc = fs.readFileSync(path.join(root, "lib/api.ts"), "utf8");
  assert.match(apiSrc, /baseURL:\s*"\/api\/proxy"/);
  assert.doesNotMatch(apiSrc, /localStorage\.setItem/);
  assert.doesNotMatch(apiSrc, /status === 403/);

  const storeSrc = fs.readFileSync(
    path.join(root, "stores/auth.store.ts"),
    "utf8"
  );
  assert.doesNotMatch(storeSrc, /accessToken:/);
  assert.doesNotMatch(storeSrc, /refreshToken:/);

  // Regression: /api/proxy must reject traversal and never race independent /oauth/token refreshes
  const proxySrc = fs.readFileSync(
    path.join(root, "app/api/proxy/[...path]/route.ts"),
    "utf8"
  );
  assert.match(proxySrc, /isSafeProxyPathSegments/);
  assert.doesNotMatch(proxySrc, /grant_type|refreshOAuthToken/);
  assert.equal(isSafeProxyPathSegments(["products", "123"]), true);
  assert.equal(isSafeProxyPathSegments(["..", "admin"]), false);
  assert.equal(isSafeProxyPathSegments(["products", "a..b"]), false);
});

test("refreshOAuthTokenSingleFlight deduplicates concurrent rotating-token refreshes", async () => {
  let fetchCalls = 0;
  const mockFetch: typeof fetch = (async () => {
    fetchCalls += 1;
    await new Promise((r) => setTimeout(r, 15));
    return {
      ok: true,
      json: async () => ({
        data: { access_token: "new-at", refresh_token: "new-rt", expires_in: 900 },
      }),
    } as Response;
  }) as typeof fetch;

  const [r1, r2, r3] = await Promise.all([
    refreshOAuthTokenSingleFlight("same-rt", mockFetch),
    refreshOAuthTokenSingleFlight("same-rt", mockFetch),
    refreshOAuthTokenSingleFlight("same-rt", mockFetch),
  ]);

  assert.equal(fetchCalls, 1);
  assert.equal(r1?.access_token, "new-at");
  assert.equal(r2?.refresh_token, "new-rt");
  assert.equal(r3?.access_token, "new-at");
});
