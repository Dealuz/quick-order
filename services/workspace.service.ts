import api from "@/lib/api";
import {
  parseWorkspaceQuickOrderSettings,
  type WorkspaceQuickOrderSettings,
} from "@/lib/quick-order-v2";

export const workspaceService = {
  async getSettings(fallback?: {
    workspaceSettings?: Record<string, unknown> | null;
    workspace?: {
      name?: string | null;
      defaultCurrency?: string | null;
      country?: string | null;
    } | null;
  }): Promise<WorkspaceQuickOrderSettings> {
    try {
      const response = await api.get("/workspace/me");
      const payload = response.data?.data ?? response.data;
      if (payload && (payload.settings || payload.activeWorkspace)) {
        return parseWorkspaceQuickOrderSettings(
          payload.settings ?? payload.activeWorkspace?.settings,
          payload.activeWorkspace,
        );
      }
    } catch {
      // Fall back to SSO session snapshot (works offline too)
    }
    return parseWorkspaceQuickOrderSettings(
      fallback?.workspaceSettings,
      fallback?.workspace,
    );
  },
};
