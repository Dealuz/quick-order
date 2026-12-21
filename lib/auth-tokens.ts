/**
 * Clean Cutover (Doc #05): Quick Order no longer stores JWTs in localStorage.
 * Tokens live exclusively in first-party HttpOnly BFF cookies managed by
 * Next.js Route Handlers (/api/auth/* and /api/proxy/*).
 */

const LEGACY_KEYS = [
  "quick-order-auth-tokens",
  "quick-order-auth-storage",
];

export function clearLegacyAuthStorage(): void {
  if (typeof window === "undefined" || typeof window.localStorage === "undefined") {
    return;
  }
  try {
    window.localStorage.removeItem("quick-order-auth-tokens");

    // Strip any legacy accessToken/refreshToken fields from old zustand storage
    const raw = window.localStorage.getItem("quick-order-auth-storage");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        parsed?.state &&
        ("accessToken" in parsed.state || "refreshToken" in parsed.state)
      ) {
        delete parsed.state.accessToken;
        delete parsed.state.refreshToken;
        window.localStorage.setItem(
          "quick-order-auth-storage",
          JSON.stringify(parsed)
        );
      }
    }
  } catch {
    for (const key of LEGACY_KEYS) {
      try {
        window.localStorage.removeItem(key);
      } catch {
        // ignore storage errors
      }
    }
  }
}
