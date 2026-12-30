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

export function isSafeProxyPathSegments(segments: string[] | undefined): boolean {
  if (!segments || segments.length === 0) return false;
  for (const raw of segments) {
    const seg = raw.trim();
    if (
      !seg ||
      seg === "." ||
      seg === ".." ||
      seg.includes("..") ||
      seg.includes("\\") ||
      seg.includes("://") ||
      seg.includes("?") ||
      seg.includes("#")
    ) {
      return false;
    }
  }
  return true;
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

export interface BffTokenPayload {
  access_token: string;
  refresh_token: string;
  expires_in?: number;
  workspace_id?: string | null;
}

interface CookieSetterResponse {
  cookies: {
    set: (name: string, value: string, options: Record<string, unknown>) => void;
  };
}

export function applyBffTokenCookies(
  response: CookieSetterResponse,
  tokenData: BffTokenPayload
): void {
  const accessMaxAge = Number(tokenData.expires_in) || 900;
  const refreshMaxAge = 30 * 24 * 60 * 60;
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
}

export function clearBffAuthCookies(response: CookieSetterResponse): void {
  response.cookies.set(DEALUZ_BFF_COOKIES.ACCESS_TOKEN, "", getExpiredCookieOptions());
  response.cookies.set(DEALUZ_BFF_COOKIES.REFRESH_TOKEN, "", getExpiredCookieOptions());
  response.cookies.set(DEALUZ_BFF_COOKIES.WORKSPACE_ID, "", getExpiredCookieOptions());
  response.cookies.set(DEALUZ_BFF_COOKIES.SESSION_FLAG, "", getExpiredCookieOptions(false));
}

/**
 * Thrown when the upstream OAuth token endpoint encounters a transient 5xx or
 * network failure (as opposed to 400/401 invalid/expired refresh token).
 * Callers must NOT clear auth cookies or log the user out on transient errors.
 */
export class TransientOAuthError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = "TransientOAuthError";
    this.status = status;
  }
}

/**
 * Server-side single-flight deduplicator + short grace cache for rotating refresh tokens:
 * - Concurrent calls with the same refreshToken share one upstream POST /oauth/token.
 * - Completed rotations are cached for 5 seconds so near-simultaneous /me + /refresh
 *   requests carrying the same pre-rotation browser cookie reuse the fresh tokens
 *   instead of replaying the revoked token and triggering family revocation.
 * - Only HTTP 400/401 returns null (expired/invalid session); 5xx/network throws
 *   TransientOAuthError so temporary outages never sign users out.
 */
const inflightRefreshMap = new Map<string, Promise<BffTokenPayload | null>>();
const recentRotationMap = new Map<
  string,
  { tokens: BffTokenPayload; expiresAt: number }
>();
const ROTATION_GRACE_MS = 5_000;

export function refreshOAuthTokenSingleFlight(
  refreshToken: string,
  fetcher: typeof fetch = globalThis.fetch
): Promise<BffTokenPayload | null> {
  const cached = recentRotationMap.get(refreshToken);
  if (cached) {
    if (cached.expiresAt > Date.now()) {
      return Promise.resolve(cached.tokens);
    }
    recentRotationMap.delete(refreshToken);
  }

  const existing = inflightRefreshMap.get(refreshToken);
  if (existing) {
    return existing;
  }

  const promise = (async (): Promise<BffTokenPayload | null> => {
    let res: Response;
    try {
      res = await fetcher(`${getApiBaseUrl()}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grant_type: "refresh_token",
          client_id: QUICK_ORDER_CLIENT_ID,
          refresh_token: refreshToken,
        }),
        cache: "no-store",
      });
    } catch {
      throw new TransientOAuthError("OAuth token endpoint unreachable", 502);
    }

    if (res.status === 400 || res.status === 401) {
      return null;
    }

    if (!res.ok) {
      throw new TransientOAuthError(
        `OAuth token endpoint returned ${res.status}`,
        res.status >= 500 ? res.status : 502
      );
    }

    const json = (await res.json()) as any;
    const td = json?.data ?? json;
    if (!td?.access_token || !td?.refresh_token) {
      throw new TransientOAuthError("Invalid OAuth token payload", 502);
    }
    const tokens = td as BffTokenPayload;
    recentRotationMap.set(refreshToken, {
      tokens,
      expiresAt: Date.now() + ROTATION_GRACE_MS,
    });
    return tokens;
  })().finally(() => {
    inflightRefreshMap.delete(refreshToken);
  });

  inflightRefreshMap.set(refreshToken, promise);
  return promise;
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
