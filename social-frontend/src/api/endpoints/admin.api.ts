import apiClient from "@/api/client";
import type { PlanTier } from "@/types/auth";
import type {
  AdminAIUsageFilters,
  AdminAIUsageReport,
  AdminAnalytics,
  AdminOverviewStats,
  AdminUser,
  AdminUserListResponse,
  AdminWorkspace,
  ContactAttachmentDownload,
  ContactList,
  ContactSubmission,
  CreateAdminUserPayload,
  MarketingAnalytics,
  LaunchCutOrderList,
  LaunchCutOrderQuery,
  LaunchCutOverview,
  LaunchCutPricing,
  PricingPlan,
  UpdateLaunchCutPricingPayload,
  UpdatePricingPlanPayload,
} from "@/types/admin";

const base = "/api/v1/admin";

export const adminApi = {
  async getAIUsage(params: AdminAIUsageFilters = {}, signal?: AbortSignal): Promise<AdminAIUsageReport> {
    const { data } = await apiClient.get<AdminAIUsageReport>(`${base}/ai-usage`, { params, signal });
    return data;
  },

  async getMarketingAnalytics(signal?: AbortSignal): Promise<MarketingAnalytics> {
    const { data } = await apiClient.get<MarketingAnalytics>(`${base}/marketing-analytics`, { signal });
    return data;
  },

  async listContacts(params: {
    search?: string;
    status?: ContactSubmission["status"];
    type?: ContactSubmission["type"];
    page?: number;
    pageSize?: number;
  } = {}, signal?: AbortSignal): Promise<ContactList> {
    const { data } = await apiClient.get<ContactList>(`${base}/contacts`, { params, signal });
    return data;
  },

  async updateContact(id: string, payload: Pick<ContactSubmission, "status">): Promise<ContactSubmission> {
    const { data } = await apiClient.patch<ContactSubmission>(`${base}/contacts/${encodeURIComponent(id)}`, payload);
    return data;
  },

  async getContactAttachmentDownload(contactId: string, attachmentId: string): Promise<ContactAttachmentDownload> {
    const { data } = await apiClient.get<ContactAttachmentDownload>(
      `${base}/contacts/${encodeURIComponent(contactId)}/attachments/${encodeURIComponent(attachmentId)}`,
    );
    return data;
  },

  async getLaunchCutOverview(signal?: AbortSignal): Promise<LaunchCutOverview> {
    const { data } = await apiClient.get<LaunchCutOverview>(`${base}/launchcut/overview`, { signal });
    return data;
  },

  async listLaunchCutOrders(params: LaunchCutOrderQuery = {}, signal?: AbortSignal): Promise<LaunchCutOrderList> {
    const { data } = await apiClient.get<LaunchCutOrderList>(`${base}/launchcut/orders`, { params, signal });
    return data;
  },

  async getOverview(signal?: AbortSignal): Promise<AdminOverviewStats> {
    const { data } = await apiClient.get<AdminOverviewStats>(`${base}/overview`, { signal });
    return data;
  },

  async getAnalytics(params?: { from?: string; to?: string }, signal?: AbortSignal): Promise<AdminAnalytics> {
    const { data } = await apiClient.get<AdminAnalytics>(`${base}/analytics`, { params, signal });
    return data;
  },

  async listUsers(params?: {
    search?: string;
    plan?: PlanTier;
    status?: string;
    page?: number;
    pageSize?: number;
  }, signal?: AbortSignal): Promise<AdminUserListResponse> {
    const { data } = await apiClient.get<AdminUserListResponse>(`${base}/users`, { params, signal });
    return data;
  },

  async createUser(payload: CreateAdminUserPayload, signal?: AbortSignal): Promise<AdminUser> {
    const { data } = await apiClient.post<AdminUser>(`${base}/users`, {
      email: payload.email,
      password: payload.password,
      name: payload.name,
      workspaceName: payload.workspaceName,
      plan: payload.plan ?? "starter",
      isPlatformAdmin: payload.isPlatformAdmin ?? false,
    }, { signal });
    return data;
  },

  async suspendUser(userId: string, suspended: boolean, signal?: AbortSignal): Promise<AdminUser> {
    const { data } = await apiClient.post<AdminUser>(`${base}/users/${encodeURIComponent(userId)}/suspend`, {
      suspended,
    }, { signal });
    return data;
  },

  async changeUserPlan(userId: string, plan: PlanTier, signal?: AbortSignal): Promise<AdminUser> {
    const { data } = await apiClient.post<AdminUser>(`${base}/users/${encodeURIComponent(userId)}/plan`, { plan }, { signal });
    return data;
  },

  async listWorkspaces(params: { search?: string; limit?: number; offset?: number } = {}, signal?: AbortSignal): Promise<AdminWorkspace[]> {
    const { data } = await apiClient.get<AdminWorkspace[]>(`${base}/workspaces`, { params, signal });
    return data;
  },

  async changeWorkspacePlan(id: string, plan: PlanTier, signal?: AbortSignal): Promise<AdminWorkspace> {
    const { data } = await apiClient.patch<AdminWorkspace>(`${base}/workspaces/${encodeURIComponent(id)}/plan`, { plan }, { signal });
    return data;
  },

  async changeWorkspaceStatus(id: string, isActive: boolean, signal?: AbortSignal): Promise<AdminWorkspace> {
    const { data } = await apiClient.patch<AdminWorkspace>(`${base}/workspaces/${encodeURIComponent(id)}/status`, { is_active: isActive }, { signal });
    return data;
  },

  async listPricingPlans(): Promise<PricingPlan[]> {
    const { data } = await apiClient.get<PricingPlan[]>(`${base}/pricing`);
    return data;
  },

  async updatePricingPlan(
    planId: PlanTier,
    payload: UpdatePricingPlanPayload,
  ): Promise<PricingPlan> {
    const { data } = await apiClient.put<PricingPlan>(`${base}/pricing/${planId}`, payload);
    return data;
  },

  async getLaunchCutPricing(signal?: AbortSignal): Promise<LaunchCutPricing> {
    const { data } = await apiClient.get<LaunchCutPricing>(`${base}/launchcut-pricing`, { signal });
    return data;
  },

  async updateLaunchCutPricing(payload: UpdateLaunchCutPricingPayload): Promise<LaunchCutPricing> {
    const { data } = await apiClient.put<LaunchCutPricing>(`${base}/launchcut-pricing`, payload);
    return data;
  },

  async resetLaunchCutPricing(): Promise<LaunchCutPricing> {
    const { data } = await apiClient.delete<LaunchCutPricing>(`${base}/launchcut-pricing`);
    return data;
  },
};

export default adminApi;
