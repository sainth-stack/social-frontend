import apiClient from "@/api/client";
import { getStoredAccessToken } from "@/lib/auth/session";
import type { AIModelCatalog, AIModelSelection } from "@/types/ai-models";
import type { StockProvider, StockSearchResponse } from "@/types/social-media.types";
import type { VisualTemplate, ImageScenePayload, ImageSceneResult } from "@/types/social-media.types";
import type {
  AnalyticsOverview,
  ApplyTemplateResult,
  AudienceGrowth,
  BrandVoice,
  BrandVoicePayload,
  BrandVoiceTestResult,
  WebsiteProfile,
  CalendarResponse,
  ContentPlanGeneratePayload,
  ContentPlanGenerateResponse,
  ContentPlanJobStartResponse,
  ContentPlanJobStatus,
  CreateSocialPostPayload,
  AIImageActivityReport,
  GeneratedContent,
  GeneratedSlide,
  GeneratedTweet,
  GenerateImagePayload,
  GenerateCreativeSetPayload,
  GenerateCreativeSetResult,
  BrandLogo,
  GenerateImageResult,
  GeneratePostPayload,
  MediaAsset,
  MediaAssetListResponse,
  MediaAssetType,
  OAuthUrlResponse,
  PlatformAnalytics,
  PostPerformanceItem,
  SocialAccount,
  SocialAccountListResponse,
  SocialActivityItem,
  SocialDashboardStats,
  SocialPlatform,
  SocialPost,
  SocialPostListResponse,
  SocialPostStatus,
  SocialSettings,
  SocialTemplate,
  UpdateSocialAccountPayload,
  UpdateSocialPostPayload,
} from "@/types/social-media.types";

const base = (workspaceId: string) => `/api/v1/workspaces/${workspaceId}/social`;

export async function getImageTemplates(workspaceId: string, signal?: AbortSignal): Promise<VisualTemplate[]> {
  const { data } = await apiClient.get<{ items: VisualTemplate[] }>(`${base(workspaceId)}/image-templates`, { signal });
  return data.items;
}

export async function planImageScene(workspaceId: string, payload: ImageScenePayload, selection?: AIModelSelection, signal?: AbortSignal): Promise<ImageSceneResult> {
  const { data } = await apiClient.post<ImageSceneResult>(`${base(workspaceId)}/image-scene`, payload, { ...modelConfig(90000, selection), signal });
  return data;
}

function modelConfig(timeout: number, selection?: AIModelSelection) {
  const headers: Record<string, string> = {};
  if (selection?.textModel && selection.textModel !== "default") headers["X-AI-Text-Model"] = selection.textModel;
  if (selection?.imageModel && selection.imageModel !== "default") headers["X-AI-Image-Model"] = selection.imageModel;
  return Object.keys(headers).length ? { timeout, headers } : { timeout };
}

const studioReads = new Map<string, { promise: Promise<unknown>; expiresAt: number }>();
let studioSession: string | null = null;

function readStudioResource<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const session = getStoredAccessToken();
  if (session !== studioSession) {
    studioReads.clear();
    studioSession = session;
  }
  const cached = studioReads.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.promise as Promise<T>;
  const entry = { promise: Promise.resolve().then(fetcher), expiresAt: Infinity };
  studioReads.set(key, entry);
  if (studioReads.size > 32) studioReads.delete(studioReads.keys().next().value!);
  void entry.promise.then(
    () => { if (studioReads.get(key) === entry) entry.expiresAt = Date.now() + 30_000; },
    () => { if (studioReads.get(key) === entry) studioReads.delete(key); },
  );
  return entry.promise;
}

function invalidateStudioResources(orgId: string) {
  studioReads.delete(`${orgId}/brand`);
  studioReads.delete(`${orgId}/logos`);
}

/** Backend serializes workspaceId; frontend types use orgId. */
function normalizePost(post: SocialPost & { workspaceId?: string }): SocialPost {
  return {
    ...post,
    orgId: post.orgId || post.workspaceId || "",
  };
}

function normalizePostList(data: SocialPostListResponse): SocialPostListResponse {
  return {
    ...data,
    items: data.items.map((item) => normalizePost(item as SocialPost & { workspaceId?: string })),
  };
}

export const socialMediaApi = {
  async getStockProviders(orgId: string, signal?: AbortSignal): Promise<{ items: StockProvider[] }> {
    const { data } = await apiClient.get<{ items: StockProvider[] }>(`${base(orgId)}/stock/providers`, { signal });
    return data;
  },

  async searchStock(orgId: string, params: { query: string; mediaType: MediaAssetType; page?: number; pageSize?: number }, signal?: AbortSignal): Promise<StockSearchResponse> {
    const { data } = await apiClient.get<StockSearchResponse>(`${base(orgId)}/stock/search`, { params, signal });
    return data;
  },

  async importStock(orgId: string, payload: { provider: "pexels"; id: string; mediaType: MediaAssetType }): Promise<MediaAsset> {
    const { data } = await apiClient.post<MediaAsset>(`${base(orgId)}/stock/import`, payload, { timeout: 120_000 });
    return data;
  },

  // ── Accounts ───────────────────────────────────────────────────────────────

  async listAccounts(orgId: string, platform?: SocialPlatform): Promise<SocialAccount[]> {
    const { data } = await apiClient.get<SocialAccountListResponse>(`${base(orgId)}/accounts`, {
      params: platform ? { platform } : undefined,
    });
    return data.items ?? [];
  },

  async updateAccount(
    orgId: string,
    accountId: string,
    payload: UpdateSocialAccountPayload,
  ): Promise<SocialAccount> {
    const { data } = await apiClient.patch<SocialAccount>(
      `${base(orgId)}/accounts/${accountId}`,
      payload,
    );
    return data;
  },

  async deleteAccount(orgId: string, accountId: string): Promise<void> {
    await apiClient.delete(`${base(orgId)}/accounts/${accountId}`);
  },

  async syncAccount(orgId: string, accountId: string): Promise<SocialAccount> {
    const { data } = await apiClient.post<SocialAccount>(
      `${base(orgId)}/accounts/${accountId}/sync`,
    );
    return data;
  },

  async reconnectAccount(orgId: string, accountId: string): Promise<OAuthUrlResponse> {
    const { data } = await apiClient.post<OAuthUrlResponse>(
      `${base(orgId)}/accounts/${accountId}/reconnect`,
    );
    return data;
  },

  async getOAuthUrl(orgId: string, platform: SocialPlatform): Promise<OAuthUrlResponse> {
    const { data } = await apiClient.get<OAuthUrlResponse>(
      `${base(orgId)}/oauth/${platform}/url`,
    );
    return data;
  },

  // ── Posts ──────────────────────────────────────────────────────────────────

  async listPosts(
    orgId: string,
    params?: {
      status?: SocialPostStatus;
      search?: string;
      page?: number;
      pageSize?: number;
    },
  ): Promise<SocialPostListResponse> {
    const { data } = await apiClient.get<SocialPostListResponse>(`${base(orgId)}/posts`, {
      params,
    });
    return normalizePostList(data);
  },

  async getPost(orgId: string, postId: string): Promise<SocialPost> {
    const { data } = await apiClient.get<SocialPost & { workspaceId?: string }>(
      `${base(orgId)}/posts/${postId}`,
    );
    return normalizePost(data);
  },

  async createPost(orgId: string, payload: CreateSocialPostPayload): Promise<SocialPost> {
    const { data } = await apiClient.post<SocialPost & { workspaceId?: string }>(
      `${base(orgId)}/posts`,
      payload,
    );
    return normalizePost(data);
  },

  async updatePost(
    orgId: string,
    postId: string,
    payload: UpdateSocialPostPayload,
  ): Promise<SocialPost> {
    const { data } = await apiClient.patch<SocialPost & { workspaceId?: string }>(
      `${base(orgId)}/posts/${postId}`,
      payload,
    );
    return normalizePost(data);
  },

  async regeneratePostContent(
    orgId: string,
    postId: string,
    payload?: {
      prompt?: string;
      regenerateImage?: boolean;
      regenerateCaption?: boolean;
      tone?: string;
      cta?: string;
    },
  ): Promise<SocialPost> {
    const { data } = await apiClient.post<SocialPost & { workspaceId?: string }>(
      `${base(orgId)}/posts/${postId}/regenerate-content`,
      {
        prompt: payload?.prompt,
        regenerateImage: payload?.regenerateImage ?? true,
        regenerateCaption: payload?.regenerateCaption ?? true,
        tone: payload?.tone,
        cta: payload?.cta,
      },
    );
    return normalizePost(data);
  },

  async deletePost(
    orgId: string,
    postId: string,
    options?: { deleteFromPlatforms?: boolean },
  ): Promise<void> {
    const deleteFromPlatforms = options?.deleteFromPlatforms ?? true;
    await apiClient.delete(`${base(orgId)}/posts/${postId}`, {
      params: { deleteFromPlatforms },
    });
  },

  async duplicatePost(orgId: string, postId: string): Promise<SocialPost> {
    const { data } = await apiClient.post<SocialPost & { workspaceId?: string }>(
      `${base(orgId)}/posts/${postId}/duplicate`,
    );
    return normalizePost(data);
  },

  async schedulePost(
    orgId: string,
    postId: string,
    scheduledAt: string,
  ): Promise<SocialPost> {
    const { data } = await apiClient.post<SocialPost & { workspaceId?: string }>(
      `${base(orgId)}/posts/${postId}/schedule`,
      { scheduledAt },
    );
    return normalizePost(data);
  },

  async publishNow(orgId: string, postId: string): Promise<SocialPost> {
    const { data } = await apiClient.post<SocialPost & { workspaceId?: string }>(
      `${base(orgId)}/posts/${postId}/publish-now`,
    );
    return normalizePost(data);
  },

  async cancelSchedule(orgId: string, postId: string): Promise<SocialPost> {
    const { data } = await apiClient.post<SocialPost>(
      `${base(orgId)}/posts/${postId}/cancel-schedule`,
    );
    return data;
  },

  async archivePost(orgId: string, postId: string): Promise<SocialPost> {
    const { data } = await apiClient.post<SocialPost>(
      `${base(orgId)}/posts/${postId}/archive`,
    );
    return data;
  },

  async retryPost(
    orgId: string,
    postId: string,
  ): Promise<{ post: SocialPost; retriedPlatforms: number; skippedPlatforms: number }> {
    const { data } = await apiClient.post<{
      post: SocialPost;
      retriedPlatforms: number;
      skippedPlatforms: number;
    }>(`${base(orgId)}/posts/${postId}/retry`);
    return data;
  },

  async bulkRetry(
    orgId: string,
    postIds: string[],
  ): Promise<{ items: { post: SocialPost }[]; totalRetried: number }> {
    const { data } = await apiClient.post<{
      items: { post: SocialPost }[];
      totalRetried: number;
    }>(`${base(orgId)}/posts/bulk-retry`, { postIds });
    return data;
  },

  async getCalendar(orgId: string, month: string): Promise<CalendarResponse> {
    const { data } = await apiClient.get<CalendarResponse>(`${base(orgId)}/calendar`, {
      params: { month },
    });
    return data;
  },

  async startContentPlanJob(
    orgId: string,
    payload: ContentPlanGeneratePayload,
  ): Promise<ContentPlanJobStartResponse> {
    const { data } = await apiClient.post<ContentPlanJobStartResponse>(
      `${base(orgId)}/content-plan/generate`,
      payload,
      { timeout: 600_000 },
    );
    return data;
  },

  async approveContentPlanVisual(orgId: string, postId: string, caption: string): Promise<SocialPost> {
    const { data } = await apiClient.post<SocialPost & { workspaceId?: string }>(
      `${base(orgId)}/content-plan/posts/${postId}/approve-visual`,
      { caption },
      { timeout: 180000 },
    );
    return normalizePost(data);
  },

  async getContentPlanJob(orgId: string, jobId: string): Promise<ContentPlanJobStatus> {
    const { data } = await apiClient.get<ContentPlanJobStatus>(
      `${base(orgId)}/content-plan/jobs/${jobId}`,
    );
    return data;
  },

  async cancelContentPlanJob(orgId: string, jobId: string): Promise<{ jobId: string; cancelled: boolean }> {
    const { data } = await apiClient.post<{ jobId: string; cancelled: boolean }>(
      `${base(orgId)}/content-plan/jobs/${jobId}/cancel`,
    );
    return data;
  },

  /** @deprecated Use startContentPlanJob + getContentPlanJob polling */
  async generateContentPlan(
    orgId: string,
    payload: ContentPlanGeneratePayload,
  ): Promise<ContentPlanGenerateResponse> {
    const { jobId } = await socialMediaApi.startContentPlanJob(orgId, payload);
    const deadline = Date.now() + 15 * 60 * 1000;
    while (Date.now() < deadline) {
      const status = await socialMediaApi.getContentPlanJob(orgId, jobId);
      if (status.status === "completed" && status.result) return status.result;
      if (status.status === "failed") {
        throw new Error(status.error || "Content plan failed");
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
    throw new Error("Content plan timed out — check Posts and Calendar");
  },

  // ── Analytics ──────────────────────────────────────────────────────────────

  async getAnalyticsOverview(
    orgId: string,
    params: { from?: string; to?: string },
  ): Promise<AnalyticsOverview> {
    const { data } = await apiClient.get<AnalyticsOverview>(
      `${base(orgId)}/analytics/overview`,
      { params },
    );
    return data;
  },

  async getPlatformAnalytics(
    orgId: string,
    platform: SocialPlatform,
    params: { from?: string; to?: string },
  ): Promise<PlatformAnalytics> {
    const { data } = await apiClient.get<PlatformAnalytics>(
      `${base(orgId)}/analytics/platform/${platform}`,
      { params },
    );
    return data;
  },

  async getPostPerformance(
    orgId: string,
    params: { from?: string; to?: string; sort?: string; order?: string },
  ): Promise<{ fromDate: string; toDate: string; items: PostPerformanceItem[] }> {
    const { data } = await apiClient.get<{
      fromDate: string;
      toDate: string;
      items: PostPerformanceItem[];
    }>(`${base(orgId)}/analytics/posts`, { params });
    return data;
  },

  async getAudienceGrowth(
    orgId: string,
    params: { from?: string; to?: string },
  ): Promise<AudienceGrowth> {
    const { data } = await apiClient.get<AudienceGrowth>(
      `${base(orgId)}/analytics/audience`,
      { params },
    );
    return data;
  },

  // ── Brand voice & AI ───────────────────────────────────────────────────────

  async getBrandVoice(orgId: string): Promise<BrandVoice> {
    return readStudioResource(`${orgId}/brand`, async () => {
      const { data } = await apiClient.get<BrandVoice>(`${base(orgId)}/brand-voice`);
      return data;
    });
  },

  async saveBrandVoice(orgId: string, payload: BrandVoicePayload): Promise<BrandVoice> {
    const session = getStoredAccessToken();
    const { data } = await apiClient.put<BrandVoice>(`${base(orgId)}/brand-voice`, payload);
    if (session === getStoredAccessToken() && session === studioSession) {
      studioReads.delete(`${orgId}/brand`);
      if (payload.logoUrl != null) studioReads.delete(`${orgId}/logos`);
      studioReads.set(`${orgId}/brand`, { promise: Promise.resolve(data), expiresAt: Date.now() + 30_000 });
    }
    return data;
  },

  async testBrandVoice(
    orgId: string,
    payload?: BrandVoicePayload,
    modelSelection?: AIModelSelection,
  ): Promise<BrandVoiceTestResult> {
    const { data } = await apiClient.post<BrandVoiceTestResult>(
      `${base(orgId)}/brand-voice/test`,
      payload,
      modelConfig(120_000, modelSelection),
    );
    return data;
  },

  async analyzeWebsite(orgId: string, url: string): Promise<WebsiteProfile> {
    const { data } = await apiClient.post<WebsiteProfile>(
      `${base(orgId)}/brand-voice/website-profile`,
      { url },
      modelConfig(90_000),
    );
    return data;
  },

  async getAIModels(orgId: string): Promise<AIModelCatalog> {
    const { data } = await apiClient.get<AIModelCatalog>(`${base(orgId)}/ai-models`);
    return data;
  },

  async generatePost(orgId: string, payload: GeneratePostPayload, modelSelection?: AIModelSelection): Promise<GeneratedContent> {
    // Multi-platform AI can take >30s with reasoning models; keep UI waiting.
    const { data } = await apiClient.post<GeneratedContent>(`${base(orgId)}/generate`, payload, modelConfig(120_000, modelSelection));
    return data;
  },

  async regenerateSlide(
    orgId: string,
    payload: { topic: string; tone: string; slideIndex: number; totalSlides: number; existingHeadlines: string[] },
    modelSelection?: AIModelSelection,
  ): Promise<GeneratedSlide> {
    const { data } = await apiClient.post<GeneratedSlide>(
      `${base(orgId)}/generate`,
      {
        topic: `Regenerate slide ${payload.slideIndex + 1} of ${payload.totalSlides} for a carousel about: ${payload.topic}. Other slides cover: ${payload.existingHeadlines.filter((_, i) => i !== payload.slideIndex).join(", ")}. Provide only this one slide.`,
        tone: payload.tone,
        platforms: ["linkedin"],
        format: "carousel_slide",
        includeHashtags: false,
      },
      modelConfig(60_000, modelSelection),
    );
    return data;
  },

  async regenerateTweet(
    orgId: string,
    payload: { topic: string; tone: string; tweetIndex: number; threadContext: string[] },
    modelSelection?: AIModelSelection,
  ): Promise<GeneratedTweet> {
    const { data } = await apiClient.post<GeneratedTweet>(
      `${base(orgId)}/generate`,
      {
        topic: `Rewrite tweet ${payload.tweetIndex + 1} in this thread about: ${payload.topic}. Thread context: ${payload.threadContext.join(" / ")}`,
        tone: payload.tone,
        platforms: ["x"],
        format: "thread_tweet",
        includeHashtags: false,
      },
      modelConfig(60_000, modelSelection),
    );
    return data;
  },

  async generateImage(orgId: string, payload: GenerateImagePayload, modelSelection?: AIModelSelection): Promise<GenerateImageResult> {
    const { data } = await apiClient.post<GenerateImageResult>(
      `${base(orgId)}/generate-image`,
      payload.format ? { mode: "create", ...payload } : { size: "1024x1024", mode: "create", ...payload },
      modelConfig(150_000, modelSelection),
    );
    return data;
  },

  async generateCreativeSet(orgId: string, payload: GenerateCreativeSetPayload, modelSelection?: AIModelSelection): Promise<GenerateCreativeSetResult> {
    const { data } = await apiClient.post<GenerateCreativeSetResult>(
      `${base(orgId)}/generate-creative-set`,
      payload,
      modelConfig(600_000, modelSelection),
    );
    return data;
  },

  async extractVisualStyle(orgId: string, file: File): Promise<string> {
    const form = new FormData();
    form.append("file", file);
    const { data } = await apiClient.post<{ visualStyle: string }>(
      `${base(orgId)}/brand-voice/visual-style`,
      form,
      { headers: { "Content-Type": "multipart/form-data" }, timeout: 90_000 },
    );
    return data.visualStyle;
  },

  async getCreativeSetStatus(orgId: string, requestId: string, signal?: AbortSignal): Promise<GenerateCreativeSetResult> {
    const { data } = await apiClient.get<GenerateCreativeSetResult>(
      `${base(orgId)}/generate-creative-set/status`,
      { params: { requestId }, signal, timeout: 30_000 },
    );
    return data;
  },

  async uploadLogo(
    orgId: string,
    file: File,
    setDefault = true,
  ): Promise<{ logoUrl: string; id?: string | null }> {
    const form = new FormData();
    form.append("file", file);
    const { data } = await apiClient.post<{ logoUrl: string; id?: string | null }>(
      `${base(orgId)}/upload-logo`,
      form,
      {
        params: { setDefault },
        headers: { "Content-Type": "multipart/form-data" },
        timeout: 60_000,
      },
    );
    invalidateStudioResources(orgId);
    return data;
  },

  async listBrandLogos(orgId: string): Promise<BrandLogo[]> {
    return readStudioResource(`${orgId}/logos`, async () => {
      const { data } = await apiClient.get<{ items: BrandLogo[] }>(`${base(orgId)}/brand-logos`);
      return data.items;
    });
  },

  async setDefaultBrandLogo(orgId: string, logoId: string): Promise<BrandLogo[]> {
    const session = getStoredAccessToken();
    const { data } = await apiClient.post<{ items: BrandLogo[] }>(
      `${base(orgId)}/brand-logos/${encodeURIComponent(logoId)}/default`,
    );
    if (session === getStoredAccessToken() && session === studioSession) {
      invalidateStudioResources(orgId);
      studioReads.set(`${orgId}/logos`, { promise: Promise.resolve(data.items), expiresAt: Date.now() + 30_000 });
    }
    return data.items;
  },

  async deleteBrandLogo(orgId: string, logoId: string): Promise<BrandLogo[]> {
    const session = getStoredAccessToken();
    const { data } = await apiClient.delete<{ items: BrandLogo[] }>(
      `${base(orgId)}/brand-logos/${encodeURIComponent(logoId)}`,
    );
    if (session === getStoredAccessToken() && session === studioSession) {
      invalidateStudioResources(orgId);
      studioReads.set(`${orgId}/logos`, { promise: Promise.resolve(data.items), expiresAt: Date.now() + 30_000 });
    }
    return data.items;
  },

  async uploadImage(
    orgId: string,
    file: File,
  ): Promise<{ imageUrl: string; source: string; assetId?: string | null }> {
    const form = new FormData();
    form.append("file", file);
    const { data } = await apiClient.post<{ imageUrl: string; source: string }>(
      `${base(orgId)}/upload-image`,
      form,
      {
        headers: { "Content-Type": "multipart/form-data" },
        timeout: 60_000,
      },
    );
    return data;
  },

  async generateVideo(
    orgId: string,
    payload: {
      prompt: string;
      size?: string;
      seconds?: string;
      referenceImageFile?: File | null;
      referenceImageUrl?: string | null;
      mode?: "create" | "remix";
      remixVideoId?: string | null;
    },
  ): Promise<{ videoUrl: string; source: string; soraVideoId?: string | null }> {
    const form = new FormData();
    form.append("prompt", payload.prompt);
    form.append("mode", payload.mode ?? "create");
    if (payload.mode === "remix" && payload.remixVideoId) {
      form.append("remix_video_id", payload.remixVideoId);
    } else {
      form.append("size", payload.size ?? "1280x720");
      form.append("seconds", payload.seconds ?? "4");
    }
    if (payload.referenceImageFile) {
      form.append("reference_image", payload.referenceImageFile);
    } else if (payload.referenceImageUrl?.trim()) {
      form.append("reference_image_url", payload.referenceImageUrl.trim());
    }
    const { data } = await apiClient.post<{ videoUrl: string; source: string; soraVideoId?: string | null; assetId?: string | null }>(
      `${base(orgId)}/generate-video`,
      form,
      {
        headers: { "Content-Type": "multipart/form-data" },
        timeout: 600_000,
      },
    );
    return data;
  },

  async uploadVideo(
    orgId: string,
    file: File,
  ): Promise<{ videoUrl: string; source: string; assetId?: string | null }> {
    const form = new FormData();
    form.append("file", file);
    const { data } = await apiClient.post<{ videoUrl: string; source: string; assetId?: string | null }>(
      `${base(orgId)}/upload-video`,
      form,
      {
        headers: { "Content-Type": "multipart/form-data" },
        timeout: 120_000,
      },
    );
    return data;
  },

  async listMediaAssets(
    orgId: string,
    params?: {
      mediaType?: MediaAssetType;
      source?: "uploaded" | "ai_generated";
      search?: string;
      page?: number;
      pageSize?: number;
    },
  ): Promise<MediaAssetListResponse> {
    const { data } = await apiClient.get<MediaAssetListResponse>(`${base(orgId)}/media-assets`, {
      params,
    });
    return data;
  },

  async getMediaAsset(orgId: string, assetId: string): Promise<MediaAsset> {
    const { data } = await apiClient.get<MediaAsset>(`${base(orgId)}/media-assets/${assetId}`);
    return data;
  },

  async deleteMediaAsset(orgId: string, assetId: string): Promise<void> {
    await apiClient.delete(`${base(orgId)}/media-assets/${assetId}`);
  },

  async getSettings(orgId: string, options?: { force?: boolean }): Promise<SocialSettings> {
    const key = `${orgId}/settings`;
    if (options?.force) studioReads.delete(key);
    return readStudioResource(key, async () => {
      const { data } = await apiClient.get<SocialSettings>(`${base(orgId)}/settings`);
      return data;
    });
  },

  async saveSettings(orgId: string, payload: Partial<SocialSettings>): Promise<SocialSettings> {
    const session = getStoredAccessToken();
    studioReads.delete(`${orgId}/settings`);
    const { data } = await apiClient.put<SocialSettings>(`${base(orgId)}/settings`, payload);
    if (session === getStoredAccessToken() && session === studioSession) {
      studioReads.set(`${orgId}/settings`, { promise: Promise.resolve(data), expiresAt: Date.now() + 30_000 });
    }
    return data;
  },

  async listTeamPermissions(orgId: string) {
    const { data } = await apiClient.get<
      Array<{ userId: string; name: string; email: string; permission: string }>
    >(`${base(orgId)}/team-permissions`);
    return data;
  },

  async updateTeamPermission(orgId: string, userId: string, permission: string) {
    const { data } = await apiClient.put(
      `${base(orgId)}/team-permissions/${userId}`,
      { permission },
    );
    return data;
  },

  async listTemplates(orgId: string): Promise<SocialTemplate[]> {
    const { data } = await apiClient.get<SocialTemplate[]>(`${base(orgId)}/templates`);
    return data;
  },

  async createTemplate(
    orgId: string,
    payload: Partial<SocialTemplate>,
  ): Promise<SocialTemplate> {
    const { data } = await apiClient.post<SocialTemplate>(`${base(orgId)}/templates`, payload);
    return data;
  },

  async updateTemplate(
    orgId: string,
    templateId: string,
    payload: Partial<SocialTemplate>,
  ): Promise<SocialTemplate> {
    const { data } = await apiClient.put<SocialTemplate>(
      `${base(orgId)}/templates/${templateId}`,
      payload,
    );
    return data;
  },

  async deleteTemplate(orgId: string, templateId: string): Promise<void> {
    await apiClient.delete(`${base(orgId)}/templates/${templateId}`);
  },

  async applyTemplate(
    orgId: string,
    templateId: string,
    values: Record<string, string>,
  ): Promise<ApplyTemplateResult> {
    const { data } = await apiClient.post<ApplyTemplateResult>(
      `${base(orgId)}/templates/${templateId}/apply`,
      { values },
    );
    return data;
  },

  async getDashboardStats(orgId: string): Promise<SocialDashboardStats> {
    const { data } = await apiClient.get<SocialDashboardStats>(`${base(orgId)}/dashboard/stats`);
    return data;
  },

  async getDashboardHome(orgId: string): Promise<{
    stats: SocialDashboardStats;
    activity: SocialActivityItem[];
    recommendations: Array<{ topic: string; reason: string }>;
    scheduledPosts: SocialPost[];
  }> {
    const { data } = await apiClient.get(`${base(orgId)}/dashboard/home`);
    return data;
  },

  async getUsage(orgId: string): Promise<SocialDashboardStats["usage"]> {
    const { data } = await apiClient.get<SocialDashboardStats["usage"]>(`${base(orgId)}/usage`);
    return data;
  },

  async getAIImageActivity(
    orgId: string,
    params: { days?: number; page?: number; pageSize?: number; operation?: string } = {},
  ): Promise<AIImageActivityReport> {
    const { data } = await apiClient.get<AIImageActivityReport>(`${base(orgId)}/ai-image-activity`, { params });
    return data;
  },

  async getActivity(orgId: string, limit = 10): Promise<SocialActivityItem[]> {
    const { data } = await apiClient.get<SocialActivityItem[]>(`${base(orgId)}/activity`, {
      params: { limit },
    });
    return data;
  },

  async getRecommendations(orgId: string): Promise<Array<{ topic: string; reason: string }>> {
    const { data } = await apiClient.get(`${base(orgId)}/recommendations`);
    return data;
  },

  async submitApproval(orgId: string, postId: string): Promise<SocialPost> {
    const { data } = await apiClient.post<SocialPost>(
      `${base(orgId)}/posts/${postId}/submit-approval`,
    );
    return data;
  },

  async approvePost(orgId: string, postId: string): Promise<SocialPost> {
    const { data } = await apiClient.post<SocialPost>(`${base(orgId)}/posts/${postId}/approve`);
    return data;
  },

  async rejectPost(orgId: string, postId: string, reason?: string): Promise<SocialPost> {
    const { data } = await apiClient.post<SocialPost>(`${base(orgId)}/posts/${postId}/reject`, {
      reason,
    });
    return data;
  },

  async requestChanges(orgId: string, postId: string, reason?: string): Promise<SocialPost> {
    const { data } = await apiClient.post<SocialPost>(
      `${base(orgId)}/posts/${postId}/request-changes`,
      { reason },
    );
    return data;
  },
};

export default socialMediaApi;
