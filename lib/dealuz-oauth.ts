export const DEALUZ_BFF_COOKIES = {
  ACCESS_TOKEN: "dealuz_bff_at",
  REFRESH_TOKEN: "dealuz_bff_rt",
  SESSION_FLAG: "AUTH_SESSION_FLAG",
  PKCE_VERIFIER: "dealuz_pkce_verifier",
  OAUTH_STATE: "dealuz_oauth_state",
  RETURN_TO: "dealuz_oauth_return_to",
  WORKSPACE_ID: "dealuz_workspace_id",
} as const;

export const QUICK_ORDER_CLIENT_ID =
  process.env.NEXT_PUBLIC_OAUTH_CLIENT_ID || "dealuz-quick-order";

export const QUICK_ORDER_SCOPES = [
  "openid",
  "profile",
  "workspace:read",
  "catalog:read",
  "customers:read",
  "customers:write",
  "quick_orders:read",
  "quick_orders:write",
].join(" ");

export function getApiBaseUrl(): string {
  const raw =
    process.env.DEALUZ_API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://localhost:8090";
  return `${raw.replace(/\/+$/, "")}/api/v1`;
}

export function getDealuzCoreUrl(): string {
  return (
    process.env.DEALUZ_CORE_URL ||
    process.env.NEXT_PUBLIC_DEALUZ_CORE_URL ||
    "http://localhost:3010"
  ).replace(/\/+$/, "");
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 =
    typeof btoa === "function"
      ? btoa(binary)
      : Buffer.from(bytes).toString("base64");
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function generateCodeVerifier(): string {
  const bytes = new Uint8Array(48);
  globalThis.crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export function generateOAuthState(): string {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export async function generateCodeChallenge(
  codeVerifier: string
): Promise<string> {
  const encoded = new TextEncoder().encode(codeVerifier);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", encoded);
  return bytesToBase64Url(new Uint8Array(digest));
}

export function isSafeReturnPath(path: string | null | undefined): string {
  if (
    !path ||
    !path.startsWith("/") ||
    path.startsWith("//") ||
    path.includes("://")
  ) {
    return "/dashboard";
  }
  return path;
}

export function getHttpOnlyCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

export function getExpiredCookieOptions(httpOnly = true) {
  return {
    httpOnly,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: 0,
  };
}

export function buildDealuzAuthorizeUrl(params: {
  dealuzCoreUrl: string;
  locale?: string;
  clientId: string;
  redirectUri: string;
  scope: string;
  codeChallenge: string;
  state: string;
}): string {
  const locale = (params.locale || "en").replace(/^\/+|\/+$/g, "");
  const url = new URL(`${params.dealuzCoreUrl}/${locale}/oauth/authorize`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("scope", params.scope);
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", params.state);
  return url.toString();
}
