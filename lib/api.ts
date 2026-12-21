import axios, { AxiosError, InternalAxiosRequestConfig } from "axios";
import { clearLegacyAuthStorage } from "./auth-tokens";

/**
 * All Quick Order API calls go through our first-party Next.js BFF proxy (/api/proxy),
 * which attaches the HttpOnly OAuth access token server-side and handles single-flight
 * refresh on HTTP 401 without exposing any JWT to browser JavaScript or localStorage.
 */
export const api = axios.create({
  baseURL: "/api/proxy",
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

interface ExtendedConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

let refreshPromise: Promise<void> | null = null;

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as ExtendedConfig | undefined;
    const status = error?.response?.status;

    // IMPORTANT (Doc #05): ONLY attempt token refresh on HTTP 401.
    // HTTP 403 indicates missing RBAC permission or OAuth scope — never trigger logout/refresh!
    if (status === 401 && originalRequest && !originalRequest._retry) {
      originalRequest._retry = true;

      if (!refreshPromise) {
        refreshPromise = axios
          .post("/api/auth/refresh", {}, { withCredentials: true })
          .then(() => undefined)
          .catch((refreshErr) => {
            if (typeof window !== "undefined") {
              clearLegacyAuthStorage();
              document.cookie =
                "AUTH_SESSION_FLAG=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
              window.location.href = "/login";
            }
            throw refreshErr;
          })
          .finally(() => {
            refreshPromise = null;
          });
      }

      await refreshPromise;
      return api.request(originalRequest);
    }

    return Promise.reject(error);
  }
);

export default api;
