import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { StateCreator } from "zustand";
import { authService, type OAuthUserInfoPayload } from "@/services/auth.service";
import { clearLegacyAuthStorage } from "@/lib/auth-tokens";

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: "ADMIN" | "STOCK_OWNER" | "STOCK_MANAGER";
  status: string;
  workspace?: OAuthUserInfoPayload["workspace"];
  workspaceSettings?: OAuthUserInfoPayload["workspaceSettings"];
  effectivePermissions?: string[];
  scopes?: string[];
}

interface AuthState {
  user: User | null;
  selectedStockId: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  logout: () => Promise<void>;
  checkAuth: () => Promise<User | null>;
  setSelectedStockId: (stockId: string | null) => void;
}

const authStoreCreator: StateCreator<AuthState> = (set) => ({
  user: null,
  selectedStockId: null,
  isAuthenticated: false,
  isLoading: false,

  logout: async () => {
    try {
      await authService.logout();
    } catch {
      // ignore network error; cookies are cleared server-side and client-side
    }
    clearLegacyAuthStorage();
    if (typeof document !== "undefined") {
      document.cookie =
        "AUTH_SESSION_FLAG=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
    }
    set({
      user: null,
      selectedStockId: null,
      isAuthenticated: false,
    });
    if (typeof window !== "undefined") {
      window.location.href = "/login";
    }
  },

  checkAuth: async () => {
    clearLegacyAuthStorage();
    try {
      const res = await authService.getProfile();
      if (res.success && res.data) {
        const user: User = {
          id: res.data.id,
          email: res.data.email,
          fullName: res.data.fullName,
          role: res.data.role,
          status: res.data.status,
          workspace: res.data.workspace,
          workspaceSettings: res.data.workspaceSettings,
          effectivePermissions: res.data.effectivePermissions,
          scopes: res.data.scopes,
        };
        set({
          user,
          isAuthenticated: true,
        });
        return user;
      }
      set({ user: null, isAuthenticated: false });
      return null;
    } catch {
      set({
        user: null,
        isAuthenticated: false,
      });
      return null;
    }
  },

  setSelectedStockId: (stockId) => set({ selectedStockId: stockId }),
});

export const useAuthStore = create<AuthState>()(
  persist(authStoreCreator as any, {
    name: "quick-order-preferences",
    // Clean Cutover: NEVER persist tokens in localStorage — only UI preference (selectedStockId)
    partialize: (state) => ({
      selectedStockId: state.selectedStockId,
    }),
  }) as StateCreator<AuthState>
);
