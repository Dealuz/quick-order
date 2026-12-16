import axios, { InternalAxiosRequestConfig, AxiosResponse, AxiosError } from "axios";
import {
  clearStoredAuthTokens,
  getStoredAuthTokens,
  setStoredAuthTokens,
} from "@/lib/auth-tokens";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";

export const api = axios.create({
  baseURL: `${API_URL}/api/v1`,
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

interface ExtendedInternalAxiosRequestConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
  _skipRefresh?: boolean;
}

let refreshTokenPromise: Promise<string | null> | null = null;

// Interceptor to handle token refresh on 401 only (never refresh on 403 permission errors)
api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as ExtendedInternalAxiosRequestConfig;
    const status = error?.response?.status;

    const isRefreshEndpoint = originalRequest?.url?.includes('/auth/refresh-token');
    const shouldSkipRefresh = originalRequest?._skipRefresh || isRefreshEndpoint;

    if (shouldSkipRefresh) {
      if (typeof window !== "undefined" && (status === 401 || (isRefreshEndpoint && status === 400))) {
        document.cookie = "AUTH_SESSION_FLAG=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
      }
      return Promise.reject(error);
    }

    if (status === 401 && originalRequest && !originalRequest._retry) {
      originalRequest._retry = true;

      const applyTokenAndRetry = (newAccessToken: string | null) => {
        if (newAccessToken) {
          originalRequest.headers = originalRequest.headers ?? {};
          originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
        }
        return api.request(originalRequest);
      };

      if (refreshTokenPromise) {
        return refreshTokenPromise.then((newToken) => applyTokenAndRetry(newToken));
      }

      const storedTokens = getStoredAuthTokens();
      if (!storedTokens?.refreshToken) {
        if (typeof window !== "undefined") {
          document.cookie = "AUTH_SESSION_FLAG=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
          clearStoredAuthTokens();
          window.location.href = "/login";
        }
        return Promise.reject(error);
      }

      const config = {
        _skipRefresh: true,
      } as any;

      refreshTokenPromise = api
        .post(
          "/auth/refresh-token",
          {
            refreshToken: storedTokens.refreshToken,
          },
          config,
        )
        .then((refreshResponse) => {
          const refreshedData = refreshResponse?.data;
          const newAccessToken: string | null = refreshedData?.data?.accessToken ?? null;
          if (newAccessToken && refreshedData?.data?.refreshToken) {
            setStoredAuthTokens({
              accessToken: newAccessToken,
              refreshToken: refreshedData.data.refreshToken,
            });
          }
          return newAccessToken;
        })
        .catch((err) => {
          if (typeof window !== "undefined") {
            document.cookie = "AUTH_SESSION_FLAG=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
            clearStoredAuthTokens();
            window.location.href = "/login";
          }
          return Promise.reject(err);
        })
        .finally(() => {
          refreshTokenPromise = null;
        });

      return refreshTokenPromise.then((newToken) => applyTokenAndRetry(newToken));
    }

    return Promise.reject(error);
  }
);

api.interceptors.request.use((config) => {
  const tokens = getStoredAuthTokens();
  if (tokens?.accessToken) {
    config.headers = config.headers ?? {};
    if (!config.headers.Authorization) {
      config.headers.Authorization = `Bearer ${tokens.accessToken}`;
    }
  }
  return config;
});

export default api;
