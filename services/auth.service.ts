import axios from "axios";

export interface OAuthUserInfoPayload {
  id: string;
  email: string;
  fullName: string;
  role: "ADMIN" | "STOCK_OWNER" | "STOCK_MANAGER";
  status: string;
  workspace: {
    id: string;
    name: string;
    defaultCurrency: string;
    defaultLocale: string;
  } | null;
  workspaceSettings: Record<string, unknown> | null;
  effectivePermissions: string[];
  scopes: string[];
}

export const authService = {
  async logout(): Promise<{ success: boolean }> {
    const response = await axios.post("/api/auth/logout", {}, { withCredentials: true });
    return response.data;
  },

  async getProfile(): Promise<{ success: boolean; data?: OAuthUserInfoPayload }> {
    const response = await axios.get("/api/auth/me", { withCredentials: true });
    return response.data;
  },
};
