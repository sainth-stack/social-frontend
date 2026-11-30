"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Calendar,
  ChevronDown,
  Copy,
  Download,
  FileText,
  Film,
  GraduationCap,
  Image as ImageIcon,
  Layers,
  ListOrdered,
  Lock,
  Megaphone,
  MessageSquare,
  MoreHorizontal,
  Palette,
  Pencil,
  Play,
  RefreshCcw,
  RotateCcw,
  Save,
  Gem,
  Mic2,
  Search,
  SlidersHorizontal,
  Tag,
  Trash2,
  Upload,
  X as XIcon,
} from "lucide-react";
import { toast } from "sonner";

import socialMediaApi from "@/api/endpoints/social-media.api";
import { ProductAIStudioIcon, ProductGenerateIcon, ProductPublishIcon } from "@/components/icons/product-icons";
import { approvedCaptionContext, copyFingerprint, carouselReady, creativeMedia, creativeResultMessage, mergeCreativeItems } from "./studioCreative";
import {
  clipboardImageFiles,
  conceptFromImageType,
  defaultImagePrompt,
  isAttractCampaign,
  isDigitalOffering,
  isWeakImagePrompt,
  sanitizeScenePrompt,
  studioImageType,
  suggestImageTypes,
  type StudioImageTypeId,
} from "./studioImageTypes";
import { PageHeader } from "@/components/layouts/PageHeader";
import { PlatformIcon } from "@/components/platform-icon";
import {
  BrandLogoLibrary,
  BrandLogoPickerDialog,
  useBrandLogos,
} from "@/components/social-media/ai-studio/BrandLogoLibrary";
import ResponsivePhonePreview from "@/components/social-media/ai-studio/ResponsivePhonePreview";
import VisualStylePresetPicker from "@/components/social-media/ai-studio/VisualStylePresetPicker";
import {
  DEFAULT_VISUAL_STYLE_PRESET,
  type VisualStylePresetId,
} from "@/data/visual-style-presets";
import MediaPicker from "@/components/social-media/media/MediaPicker";
import { httpsUrl } from "@/components/social-media/media/media-picker-utils";
import PlatformPreview from "@/components/social-media/content-studio/PlatformPreview";
import ScheduleModal from "@/components/social-media/posts/ScheduleModal";
import {
  templateApplyStorageKey,
} from "@/components/social-media/content-studio/TemplateUseModal";
import {
  buildPersistMediaPayload,
  isVideoMediaUrl,
  resolveDraftMedia,
} from "@/components/social-media/content-studio/shared/studioMediaHelpers";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { FormSelect } from "@/components/ui/form-select";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { TagInput } from "@/components/ui/tag-input";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { selectUser } from "@/features/auth/authSlice";
import { selectSocialAccounts } from "@/features/social-media/socialAccountsSelectors";
import { fetchSocialAccounts } from "@/features/social-media/socialAccountsThunks";
import { selectPublishing } from "@/features/social-media/socialPostsSelectors";
import {
  createSocialPost,
  fetchSocialPost,
  publishSocialPostNow,
  scheduleSocialPost,
  updateSocialPost,
} from "@/features/social-media/socialPostsThunks";
import { canUseMultiVariations, planDisplayName } from "@/lib/plans";
import { getStoredAccessToken } from "@/lib/auth/session";
import { formatPostBody, normalizeGeneratedText, sanitizeCaptionAndHashtags } from "@/lib/socialCaption";
import { cn } from "@/lib/utils";
import { hasSocialPermission } from "@/lib/permissions";
import { WorkflowProgress } from "@/components/social-media/workflow/WorkflowProgress";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import type {
  ApplyTemplateResult,
  BrandVoicePayload,
  CreativeFormat,
  EmojiUsage,
  GenerateImageResult,
  GeneratedContent,
  GeneratedSlide,
  GeneratedTweet,
  CreativeSetItem,
  GenerateCreativeSetPayload,
  ImageConcept,
  StoredSlide,
  LogoPosition,
  MediaAsset,
  MediaAssetType,
  SentenceLength,
  SocialAccount,
  SocialImageSource,
  SocialPlatform,
  SocialPost,
} from "@/types/social-media.types";
import { PLATFORM_CHAR_LIMITS, PLATFORM_LABELS } from "@/types/social-media.types";
import type { AIModelOption } from "@/types/ai-models";

export type AIStudioTab = "generate" | "planner" | "brand" | "media";

const STUDIO_TABS = [
  { value: "generate", label: "Create", description: "Write and design a post", icon: ProductGenerateIcon },
  { value: "planner", label: "Content Planner", description: "Build your publishing plan", icon: Calendar },
  { value: "brand", label: "Brand Profile", description: "Define your voice and look", icon: Palette },
  { value: "media", label: "Media Library", description: "Find and reuse your assets", icon: ImageIcon },
] as const;

const PLATFORMS: SocialPlatform[] = ["instagram", "facebook", "linkedin", "x"];
const STUDIO_DEFAULT_ACCOUNT = "__default__";
const IMAGE_PROVIDER_GROUPS = [
  { id: "gemini", label: "Gemini", match: /google|gemini/i },
  { id: "bedrock", label: "Amazon Bedrock", match: /stability|amazon|bedrock/i },
] as const;

function imageProviderId(provider: string): string {
  return IMAGE_PROVIDER_GROUPS.find((group) => group.match.test(provider))?.id ?? provider;
}

function imageProviderLabel(provider: string): string {
  return IMAGE_PROVIDER_GROUPS.find((group) => group.match.test(provider))?.label ?? provider;
}

function imageModelStorageKey(orgId: string): string {
  return `studio-image-model:${orgId}`;
}
const CONTENT_TYPES = [
  "Caption",
  "Carousel",
  "Thread",
  "Promotional",
  "Educational",
  "Announcement",
];
const TONES = ["Professional", "Friendly", "Luxury", "Casual", "Funny"];
const LENGTHS = ["Short", "Medium", "Long"];

function normalizeStudioHashtags(tags: string[]): string[] {
  return sanitizeCaptionAndHashtags(
    "",
    tags.map((tag) => normalizeGeneratedText(String(tag)).replace(/^#+/u, "")),
  ).hashtags;
}

function autoVisualFormat(contentType: string): CreativeFormat {
  // Visual Skills (backend) now handle the creative strategy automatically.
  // Only format changes that affect layout/aspect-ratio are kept here.
  if (contentType === "Carousel") return "carousel";
  if (contentType === "Announcement") return "banner";
  return "post";
}

const CONTENT_TYPE_TO_FORMAT: Record<string, string> = {
  Caption: "single",
  Carousel: "carousel",
  Thread: "thread",
  Poll: "poll",
  Promotional: "single",
  Educational: "single",
  Announcement: "single",
};

const CONTENT_TYPE_META: Record<string, { icon: React.ComponentType<{ className?: string }>; hint: string }> = {
  Caption: { icon: MessageSquare, hint: "Single post" },
  Carousel: { icon: Layers, hint: "Multi-slide" },
  Thread: { icon: ListOrdered, hint: "X thread" },
  Promotional: { icon: Tag, hint: "Offer & sale" },
  Educational: { icon: GraduationCap, hint: "Tips & how-to" },
  Announcement: { icon: Megaphone, hint: "News & launch" },
};

type VisualFormat = "auto" | Exclude<CreativeFormat, "carousel" | "product">;

const QUICK_STARTS = [
  "Announce our new product launching this week",
  "Share 3 practical tips for our audience",
  "Promote a limited-time 20% discount",
  "Celebrate a customer success story",
];


type BrandKit = {
  brandName: string;
  industry?: string;
  tagline?: string;
  ctaPhrases?: string[];
  logoUrl: string | null;
  primaryColor: string | null;
  accentColor: string | null;
  visualStylePreset?: VisualStylePresetId | null;
};

function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T;
  options: readonly T[];
  onChange: (v: T) => void;
  ariaLabel: string;
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="flex flex-wrap gap-1 rounded-lg border border-border p-0.5">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={value === o}
          tabIndex={value === o || (!options.includes(value) && options[0] === o) ? 0 : -1}
          onKeyDown={(event) => {
            const direction = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
            if (!direction && event.key !== "Home" && event.key !== "End") return;
            event.preventDefault();
            const index = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : (options.indexOf(o) + direction + options.length) % options.length;
            onChange(options[index]);
            (event.currentTarget.parentElement?.children[index] as HTMLButtonElement | undefined)?.focus();
          }}
          onClick={() => onChange(o)}
          className={cn(
            "flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            value === o ? "bg-primary text-primary-foreground shadow-soft" : "text-muted-foreground hover:bg-muted",
          )}
        >
          {o}
        </button>
      ))}
    </div>
  );
}

function ToggleRow({
  id,
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <Label htmlFor={id} className="text-xs font-medium">
          {label}
        </Label>
        {hint ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
      </div>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  );
}

type PrefillMedia = { name: string; url: string; mediaType: MediaAssetType; workspaceId: string; assetId?: string | null; mimeType?: string | null; source?: MediaAsset["source"]; provenance?: MediaAsset["provenance"] } | null;

function prefillFromAsset(asset: MediaAsset, workspaceId: string): NonNullable<PrefillMedia> {
  return { name: asset.prompt?.slice(0, 48) || asset.id.slice(0, 8), workspaceId, assetId: asset.id, url: asset.url, mediaType: asset.mediaType, mimeType: asset.mimeType, source: asset.source, provenance: asset.provenance };
}

function MediaAttribution({ provenance }: { provenance?: MediaAsset["provenance"] }) {
  if (!provenance) return null;
  return <div className="space-y-1 break-words text-xs text-muted-foreground"><p>{provenance.attributionText}</p><p>{[[provenance.creatorUrl, provenance.creatorName || "Creator"], [provenance.providerPageUrl, provenance.provider], [provenance.licenseUrl, "License"]].map(([url, label], index) => <span key={index}>{index > 0 && " · "}{httpsUrl(url) ? <a href={httpsUrl(url)} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="text-primary underline underline-offset-2">{label}</a> : label}</span>)}</p></div>;
}

type Variation = {
  label: string;
  caption: string;
  hashtags: string[];
  firstComment: string;
  platform: SocialPlatform;
  recommended?: boolean;
};

function pickPreviewAccount(accounts: SocialAccount[], platform: SocialPlatform) {
  const active = accounts.filter((a) => a.platform === platform && a.isActive);
  return active.find((a) => a.isDefault) ?? active[0] ?? null;
}

function StudioEmptyState({
  icon: Icon,
  title,
  body,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  body: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
        <Icon className="h-5 w-5" />
      </div>
      <p className="mt-3 text-sm font-medium">{title}</p>
      <p className="mt-1 max-w-sm text-xs text-muted-foreground">{body}</p>
    </div>
  );
}

function ProBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary",
        className,
      )}
    >
      <Gem className="h-2.5 w-2.5" /> Pro
    </span>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}


function extractPlanError(err: unknown, fallback: string): string {
  const resp = (err as { response?: { status?: number; data?: { detail?: unknown } } })?.response;
  const detail = resp?.data?.detail;
  if (resp?.status === 402 && detail && typeof detail === "object") {
    const d = detail as { message?: string; code?: string };
    return d.message || "Plan limit reached — upgrade your plan or wait until next month.";
  }
  return extractErrorMessage(err, fallback);
}

function extractErrorMessage(err: unknown, fallback: string): string {
  const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    const first = detail[0] as { msg?: unknown } | undefined;
    if (first && typeof first.msg === "string") return first.msg.replace(/^Value error, /, "");
  }
  if (detail && typeof detail === "object" && typeof (detail as { message?: unknown }).message === "string") {
    return (detail as { message: string }).message;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

function flattenPollCaption(
  question: string,
  options: string[],
  intro?: string,
): string {
  const pollBlock = [
    question,
    ...options.map((o, i) => `${i + 1}. ${o}`),
  ].join("\n");
  return [pollBlock, intro?.trim()].filter(Boolean).join("\n\n");
}

function withCleanCaption(
  caption: string,
  hashtags: string[],
  rest: Omit<Variation, "caption" | "hashtags">,
): Variation {
  const clean = sanitizeCaptionAndHashtags(caption, hashtags);
  return { ...rest, caption: clean.caption, hashtags: clean.hashtags };
}

export function parseGeneratedContent(
  data: GeneratedContent,
  formatKey: string,
  selectedPlatforms: SocialPlatform[],
  startIndex: number,
): Variation[] {
  const results: Variation[] = [];

  if (formatKey === "thread" && data.tweets?.length) {
    const caption = data.caption ?? "";
    const tags = data.hashtags ?? [];
    results.push(
      withCleanCaption(caption, tags, {
        label: "Thread",
        platform: "x",
        firstComment: "",
        recommended: startIndex === 0,
      }),
    );
    return results;
  }

  if (formatKey === "carousel" && (data.slides?.length || data.caption)) {
    const caption = data.caption ?? "";
    const tags = data.hashtags ?? [];
    for (const p of selectedPlatforms) {
      results.push(
        withCleanCaption(caption, tags, {
          label: PLATFORM_LABELS[p],
          platform: p,
          firstComment: p === "x" ? "" : data.firstComment ?? "",
          recommended: results.length === 0,
        }),
      );
    }
    return results;
  }

  if (formatKey === "poll" && data.pollQuestion) {
    const caption = flattenPollCaption(
      data.pollQuestion,
      data.pollOptions ?? [],
      data.caption,
    );
    const tags = data.hashtags ?? [];
    for (const p of selectedPlatforms) {
      results.push(
        withCleanCaption(caption, tags, {
          label: PLATFORM_LABELS[p],
          platform: p,
          firstComment: p === "x" ? "" : data.firstComment ?? "",
          recommended: results.length === 0,
        }),
      );
    }
    return results;
  }

  for (const p of selectedPlatforms) {
    const pc = data.platforms[p];
    const caption =
      pc?.caption ?? (selectedPlatforms.length === 1 ? data.caption : "") ?? "";
    if (!caption) continue;
    const tags = pc?.hashtags ?? data.hashtags ?? [];
    results.push(
      withCleanCaption(caption, tags, {
        label: PLATFORM_LABELS[p],
        platform: p,
        firstComment: p === "x" ? "" : pc?.firstComment ?? "",
        recommended: results.length === 0,
      }),
    );
  }

  return results;
}

/* --------------- Generate Tab --------------- */

function GenerateTab({
  orgId,
  prefillMedia,
  onClearMedia,
  onSetPrefillMedia,
  draftId,
  templateId,
  assetId,
  scheduleAtParam,
  onOpenBrand,
  brandVersion,
  onBrandChanged,
}: {
  orgId: string;
  prefillMedia: PrefillMedia;
  onClearMedia: () => void;
  onSetPrefillMedia: (media: NonNullable<PrefillMedia>) => void;
  draftId: string | null;
  templateId: string | null;
  assetId: string | null;
  scheduleAtParam: string | null;
  onOpenBrand: () => void;
  brandVersion: number;
  onBrandChanged: () => void;
}) {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const studioParams = useSearchParams();
  const user = useAppSelector(selectUser);
  const accounts = useAppSelector(selectSocialAccounts);
  const publishing = useAppSelector(selectPublishing);
  const canEdit = hasSocialPermission(user, "editor");
  const canPublish = hasSocialPermission(user, "publisher");
  const [stage, setStage] = useState(scheduleAtParam ? "finish" : "brief");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [writingOpen, setWritingOpen] = useState(false);
  const [teamReviewRequired, setTeamReviewRequired] = useState(false);
  const [teamReviewEnabled, setTeamReviewEnabled] = useState(false);
  const [targetAccounts, setTargetAccounts] = useState<Partial<Record<SocialPlatform, string | null>>>({});
  const [saveState, setSaveState] = useState<"idle" | "saved" | "failed">("idle");
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false);
  const stageHeading = useRef<HTMLHeadingElement>(null);
  const moveToStage = (next: string) => { setStage(next); setPreviewOpen(false); };
  useEffect(() => { stageHeading.current?.focus({ preventScroll: true }); }, [stage]);
  // Multi A/B/C versions: Pro + Growth. Free stays at 1.
  // Multi-platform generation is available on every plan.
  const canMultiVariation = canUseMultiVariations(user?.plan);

  const [selectedPlatforms, setSelectedPlatforms] = useState<SocialPlatform[]>([
    "linkedin",
    "facebook",
  ]);
  const [activePlatform, setActivePlatform] = useState<SocialPlatform>("linkedin");
  const [type, setType] = useState("Caption");
  const [tone, setTone] = useState("Professional");
  const [slideCount, setSlideCount] = useState(3);
  const [length, setLength] = useState("Medium");
  const [prompt, setPrompt] = useState(() =>
    draftId || templateId ? "" : (studioParams.get("topic") ?? "").slice(0, 2000),
  );
  const [cta, setCta] = useState("");
  const [variationsWanted, setVariationsWanted] = useState<1 | 2 | 3>(1);
  const [includeHashtags, setIncludeHashtags] = useState(true);
  const [includeEmojis, setIncludeEmojis] = useState(false);
  const [includeCommentOverride, setIncludeCommentOverride] = useState<boolean | null>(null);
  const [workspaceFirstComment, setWorkspaceFirstComment] = useState(false);
  const [commentContextReady, setCommentContextReady] = useState(false);
  const includeComment = includeCommentOverride ?? workspaceFirstComment;
  const [alsoGenerateImage, setAlsoGenerateImage] = useState(true);
  const [artDirection, setArtDirection] = useState("");
  const [llmConcept, setLlmConcept] = useState<ImageConcept | null>(null);
  const [imageTypeId, setImageTypeId] = useState<StudioImageTypeId>("photo");
  const [imageTypeLocked, setImageTypeLocked] = useState(false);
  const [stylePreset, setStylePreset] = useState<VisualStylePresetId>(DEFAULT_VISUAL_STYLE_PRESET);
  const stylePresetLocked = useRef(false);
  const [imageModels, setImageModels] = useState<AIModelOption[]>([]);
  const [imageModelId, setImageModelId] = useState("");
  const [referenceImages, setReferenceImages] = useState<{ key: string; assetId?: string; url: string; previewUrl: string; name: string; uploading: boolean }[]>([]);
  const [referencePickerOpen, setReferencePickerOpen] = useState(false);
  const [copyApproval, setCopyApproval] = useState<{ version: 1; fingerprint: string } | null>(null);
  const imagePreferenceChanged = useRef(false);
  const imagePromptEdited = useRef(false);
  const referenceInputRef = useRef<HTMLInputElement>(null);
  const [visualFormat, setVisualFormat] = useState<VisualFormat>("auto");
  const [headlineOnImage, setHeadlineOnImage] = useState(false);
  const [includeLogo, setIncludeLogo] = useState(true);
  const [logoPosition, setLogoPosition] = useState<LogoPosition>("top-right");
  const [logoId, setLogoId] = useState<string | null>(null);
  const [logoPickerOpen, setLogoPickerOpen] = useState(false);
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<"generate" | "reset" | "artwork" | null>(null);
  const { logos, setLogos, loading: logosLoading } = useBrandLogos(orgId, brandVersion);
  const selectedLogo =
    logos.find((l) => l.id === logoId) ?? logos.find((l) => l.isDefault) ?? logos[0] ?? null;
  const [imageMeta, setImageMeta] = useState<GenerateImageResult | null>(null);
  const [brandKit, setBrandKit] = useState<BrandKit | null>(null);
  const [brandContextReady, setBrandContextReady] = useState(false);
  const [slides, setSlides] = useState<StoredSlide[] | null>(null);
  const [tweets, setTweets] = useState<GeneratedTweet[]>([]);
  const [creativeItems, setCreativeItems] = useState<CreativeSetItem[]>([]);
  const [creativeRequest, setCreativeRequest] = useState<GenerateCreativeSetPayload | null>(null);
  const [creativeProcessing, setCreativeProcessing] = useState(false);
  const [retryUnavailable, setRetryUnavailable] = useState(false);
  const [failedImageUrls, setFailedImageUrls] = useState<string[]>([]);
  const creativeAbort = useRef<AbortController | null>(null);
  const creativeFingerprint = useRef<string | null>(null);
  const [visualsStale, setVisualsStale] = useState(false);
  const [visualMessage, setVisualMessage] = useState<string | null>(null);
  const [activeSlide, setActiveSlide] = useState(0);
  const [brandForbidsEmoji, setBrandForbidsEmoji] = useState(false);
  const operation = useRef(0);
  const operationLocked = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; operation.current += 1; creativeAbort.current?.abort(); operationLocked.current = false; };
  }, []);
  const [slidesLoading, setSlidesLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [imageLoading, setImageLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [variations, setVariations] = useState<Variation[] | null>(null);
  const [hashtags, setHashtags] = useState<string[]>([]);
  const [picked, setPicked] = useState<number | null>(null);
  const [generatedImageUrl, setGeneratedImageUrl] = useState<string | null>(null);
  const [mediaSource, setMediaSource] = useState<SocialImageSource>("none");
  const [error, setError] = useState<string | null>(null);
  const [editingPostId, setEditingPostId] = useState<string | null>(draftId);
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(templateId);
  const [templateName, setTemplateName] = useState<string | null>(null);
  const [scheduleOpen, setScheduleOpen] = useState(Boolean(scheduleAtParam));
  const templateBootstrappedRef = useRef(false);
  const assetBootstrappedRef = useRef(false);
  const draftLoadedRef = useRef<string | null>(null);
  const resumeSnapshotPending = useRef(false);
  const [resumeInitializing, setResumeInitializing] = useState(Boolean(draftId));

  useEffect(() => {
    // Load eagerly on mount so imageModelId is always set before generation,
    // regardless of which step the user is on (resumed draft, deep-link, etc.)
    if (!orgId || imageModels.length) return;
    let cancelled = false;
    void socialMediaApi.getAIModels(orgId).then((catalog) => {
      if (cancelled || !mounted.current) return;
      const models = catalog.imageModels ?? [];
      setImageModels(models);
      setImageModelId((current) => {
        let saved: string | null = null;
        try { saved = localStorage.getItem(imageModelStorageKey(orgId)); } catch { saved = null; }
        const preferred = [current, saved, catalog.defaultImageModelId].find((id) => Boolean(id) && models.some((model) => model.id === id));
        return preferred || models[0]?.id || "";
      });
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [orgId, imageModels.length]);

  useEffect(() => {
    if (scheduleAtParam) setScheduleOpen(true);
  }, [scheduleAtParam]);

  useEffect(() => {
    setEditingPostId(draftId);
  }, [draftId]);

  // Template bootstrap from sessionStorage
  useEffect(() => {
    if (!orgId || !templateId || draftId || templateBootstrappedRef.current) return;
    templateBootstrappedRef.current = true;
    const stored = sessionStorage.getItem(templateApplyStorageKey(orgId, templateId));
    if (!stored) return;
    try {
      const applied = JSON.parse(stored) as ApplyTemplateResult;
      setActiveTemplateId(applied.templateId);
      setTemplateName(applied.name);
      setPrompt(applied.topic);
      setTone(applied.suggestedTone || "Professional");
      setCta(applied.suggestedCta || "");
      if (applied.platforms.length) {
        setSelectedPlatforms(applied.platforms);
        setActivePlatform(applied.platforms[0]);
      }
      if (applied.generateImage) setAlsoGenerateImage(true);
      toast.success(`Template "${applied.name}" loaded`);
    } catch {
      toast.error("Could not load template data");
    }
  }, [orgId, templateId, draftId]);

  // Draft resume
  useEffect(() => {
    if (!orgId || !draftId || draftLoadedRef.current === draftId) return;
    let cancelled = false;
    setResumeInitializing(true);
    resumeSnapshotPending.current = false;
    setSavedSnapshot(null);
    operation.current += 1;
    creativeAbort.current?.abort();
    operationLocked.current = false;
    setImageLoading(false);
    setSlidesLoading(false);
    setLoading(false);
    setCreativeProcessing(false);
    setRetryUnavailable(false);
    setCopyApproval(null);
    onClearMedia();
    draftLoadedRef.current = draftId;
    void dispatch(fetchSocialPost({ orgId, postId: draftId }))
      .unwrap()
      .then((post) => {
        if (cancelled || !mounted.current) return;
        setEditingPostId(post.id);
        setTargetAccounts(Object.fromEntries(post.platforms.map((platform) => [platform.platform, platform.socialAccountId ?? null])));
        setStage(scheduleAtParam ? "finish" : "text");
        setPrompt(post.aiPrompt || post.title || "");
        const options = post.generationOptions ?? {};
        setType(options.contentType ?? (post.format === "carousel" ? "Carousel" : post.format === "thread" ? "Thread" : post.format === "poll" ? "Poll" : "Caption"));
        setTone(options.tone ?? "Professional");
        setIncludeEmojis(options.includeEmojis ?? false);
        setIncludeHashtags(options.includeHashtags ?? true);
        setIncludeCommentOverride(options.includeComment ?? null);
        setLength(options.length ?? "Medium");
        setVariationsWanted(options.variationsWanted ?? 1);
        setSlideCount(options.slideCount ?? post.slides?.length ?? 3);
        setSlides(post.slides?.length ? post.slides : null);
        setTweets((post.tweets ?? []).map((tweet) => ({ ...tweet, characterCount: tweet.text.length })));
        setCreativeRequest(options.creativeRequest ?? null);
        creativeFingerprint.current = options.copyApproval?.version === 1 ? options.copyApproval.fingerprint : null;
        setHashtags([]);
        if (options.creativeRequest) {
          const request = options.creativeRequest;
          setHeadlineOnImage(request.textOverlay ?? false);
          setIncludeLogo(request.includeLogo ?? true);
          setLogoId(request.logoId ?? null);
          setLogoPosition(request.logoPosition ?? "top-right");
          setCta(request.cta ?? "");
          setVisualFormat(request.format && request.format !== "carousel" && request.format !== "product" ? request.format : "auto");
        }
        setCopyApproval(options.copyApproval?.version === 1 && typeof options.copyApproval.fingerprint === "string" ? options.copyApproval : null);
        setArtDirection(options.artDirection ?? "");
        if (options.imageType) {
          setImageTypeId(studioImageType(options.imageType).id);
          setImageTypeLocked(true);
        }
        const restoredStyle = options.stylePreset ?? options.creativeRequest?.stylePreset;
        if (restoredStyle && restoredStyle !== "auto") {
          setStylePreset(restoredStyle);
          stylePresetLocked.current = true;
        }
        if (options.imageModel) setImageModelId(options.imageModel);
        if (options.artDirection) imagePromptEdited.current = true;
        setCta(options.cta ?? options.creativeRequest?.cta ?? "");
        setVisualFormat((options.visualFormat === "product" || options.visualFormat === "carousel" ? "auto" : options.visualFormat) ?? (options.creativeRequest?.format === "product" || options.creativeRequest?.format === "carousel" ? "auto" : options.creativeRequest?.format) ?? "auto");
        setHeadlineOnImage(options.headlineOnImage ?? options.creativeRequest?.textOverlay ?? false);
        setIncludeLogo(options.includeLogo ?? options.creativeRequest?.includeLogo ?? true);
        setLogoId(options.logoId ?? options.creativeRequest?.logoId ?? null);
        setLogoPosition(options.logoPosition ?? options.creativeRequest?.logoPosition ?? "top-right");
        imagePreferenceChanged.current = true;
        setAlsoGenerateImage(options.visualIntent ?? Boolean(options.creativeRequest || post.platforms.some((platform) => platform.media?.length)));
        setVisualsStale(options.visualsStale ?? false);
        setActiveSlide(0);
        const savedMedia = post.platforms.flatMap(platform => platform.media ?? [])[0] as ({ assetId?: string | null; url: string; mimeType?: string | null; provenance?: MediaAsset["provenance"] } | undefined);
        const manualMedia = !options.creativeRequest && !options.visualIntent && savedMedia?.assetId && post.format !== "carousel" && post.format !== "thread" ? savedMedia : null;
        setCreativeItems(manualMedia ? [] : post.platforms.flatMap((platform) => (platform.media ?? []).map((media) => ({
          slideId: media.slideId ?? "single", platform: platform.platform, imageUrl: media.url,
          assetId: media.assetId ?? "", blobKey: media.blobKey ?? "", width: media.width ?? 0,
          height: media.height ?? 0, mimeType: media.mimeType ?? "image/jpeg",
        }))));
        const draftMedia = resolveDraftMedia(post.imageUrl);
        if (manualMedia) {
          onSetPrefillMedia({ name: post.title?.slice(0, 48) || "Saved media", workspaceId: orgId, ...manualMedia, mediaType: manualMedia.mimeType?.startsWith("video/") ? "video" : "image", source: post.imageSource === "ai_generated" ? "ai_generated" : "uploaded" });
          setGeneratedImageUrl(null);
        } else if (draftMedia.mediaType === "video" && draftMedia.videoUrl) {
          onSetPrefillMedia({
            name: post.title?.slice(0, 48) || "Draft video",
            workspaceId: orgId,
            url: draftMedia.videoUrl,
            mediaType: "video",
          });
          setGeneratedImageUrl(null);
        } else if (draftMedia.imageUrl) {
          setGeneratedImageUrl(draftMedia.imageUrl);
          onClearMedia();
        }
        setMediaSource(post.imageSource ?? "none");
        const pList = post.platforms.map((p) => p.platform);
        setSelectedPlatforms(pList.length ? pList : ["linkedin"]);
        setActivePlatform(pList[0] ?? "linkedin");
        const vars: Variation[] = post.platforms.map((pp, i) => ({
          label: PLATFORM_LABELS[pp.platform],
          caption: pp.caption,
          hashtags: pp.hashtags ?? [],
          firstComment: pp.firstComment ?? "",
          platform: pp.platform,
          recommended: i === 0,
        }));
        setVariations(vars.length ? vars : null);
        resumeSnapshotPending.current = true;
        setPicked(0);
        if (post.templateId) setActiveTemplateId(post.templateId);
      })
      .catch(() => { if (!cancelled) { draftLoadedRef.current = null; setResumeInitializing(false); toast.error("Could not load draft"); } });
    return () => { cancelled = true; };
  }, [dispatch, orgId, draftId, onSetPrefillMedia, onClearMedia]);

  // Media library asset bootstrap
  useEffect(() => {
    if (!orgId || !assetId || draftId || assetBootstrappedRef.current) return;
    let cancelled = false;
    assetBootstrappedRef.current = true;
    void socialMediaApi
      .getMediaAsset(orgId, assetId)
      .then((asset) => {
        if (cancelled || !mounted.current) return;
        onSetPrefillMedia(prefillFromAsset(asset, orgId));
        setMediaSource(asset.source === "uploaded" ? "uploaded" : "ai_generated");
        toast.success("Media attached from library");
      })
      .catch(() => { if (!cancelled) toast.error("Could not load media asset"); });
    return () => { cancelled = true; };
  }, [orgId, assetId, draftId, onSetPrefillMedia]);

  useEffect(() => {
    if (!prefillMedia) return;
    if (creativeAbort.current) {
      creativeAbort.current.abort();
      operation.current += 1;
      operationLocked.current = false;
      setImageLoading(false);
      setSlidesLoading(false);
    }
    setCreativeProcessing(false);
    setCreativeItems([]);
    setCreativeRequest(null);
    setGeneratedImageUrl(null);
    setImageMeta(null);
    setVisualsStale(false);
    setVisualMessage(null);
    setFailedImageUrls([]);
    setMediaSource(prefillMedia.source ?? "uploaded");
    setAlsoGenerateImage(false);
    imagePreferenceChanged.current = true;
    if (type === "Carousel" || type === "Thread") setType("Caption");
  }, [prefillMedia, type]);

  useEffect(() => {
    if (!orgId || accounts.length > 0) return;
    void dispatch(fetchSocialAccounts({ orgId }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, orgId]);

  useEffect(() => {
    if (!orgId) return;
    let cancelled = false;
    setBrandContextReady(false);
    void socialMediaApi
      .getBrandVoice(orgId)
      .then((bv) => {
        if (cancelled) return;
        setBrandForbidsEmoji(bv.emojiUsage === "never");
        setBrandKit({
          brandName: bv.brandName,
          industry: bv.industry,
          tagline: bv.tagline,
          ctaPhrases: bv.ctaPhrases ?? [],
          logoUrl: bv.logoUrl ?? null,
          primaryColor: bv.primaryColor ?? null,
          accentColor: bv.accentColor ?? null,
          visualStylePreset: bv.visualStylePreset ?? DEFAULT_VISUAL_STYLE_PRESET,
        });
        if (!stylePresetLocked.current) {
          setStylePreset(bv.visualStylePreset ?? DEFAULT_VISUAL_STYLE_PRESET);
        }
      })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setBrandContextReady(true); });
    return () => {
      cancelled = true;
    };
  }, [orgId, brandVersion]);

  useEffect(() => {
    let cancelled = false;
    setWorkspaceFirstComment(false);
    setCommentContextReady(false);
    if (orgId) void socialMediaApi.getSettings(orgId).then((settings) => {
      if (!cancelled) {
        setWorkspaceFirstComment(settings.autoFirstComment ?? false);
        setTeamReviewRequired(settings.approvalRequired ?? false);
        setTeamReviewEnabled(settings.usage?.approvalWorkflow === true);
      }
    }).catch(() => undefined).finally(() => { if (!cancelled) setCommentContextReady(true); });
    return () => { cancelled = true; };
  }, [orgId]);

  // Keep preview tab on a selected platform.
  useEffect(() => {
    if (!selectedPlatforms.includes(activePlatform)) {
      setActivePlatform(selectedPlatforms[0] ?? "linkedin");
    }
  }, [selectedPlatforms, activePlatform]);

  useEffect(() => {
    if (type === "Thread" || prefillMedia) setAlsoGenerateImage(false);
    else if (type === "Carousel" || selectedPlatforms.includes("instagram")) setAlsoGenerateImage(true);
  }, [type, prefillMedia, selectedPlatforms]);

  const multiPlatform = selectedPlatforms.length > 1;
  // A/B versions only when a single platform is selected on Enterprise.
  const effectiveVariations =
    canMultiVariation && !multiPlatform ? variationsWanted : 1;

  const previewPlatform = selectedPlatforms.includes(activePlatform)
    ? activePlatform
    : (selectedPlatforms[0] ?? "linkedin");

  /** Indexes into `variations` for the active platform (for A/B/C switching). */
  const platformVariationIndexes = useMemo(() => {
    if (!variations) return [] as number[];
    return variations
      .map((v, i) => (v.platform === previewPlatform ? i : -1))
      .filter((i) => i >= 0);
  }, [variations, previewPlatform]);

  const activeIdx =
    picked != null && variations?.[picked]?.platform === previewPlatform
      ? picked
      : (platformVariationIndexes[0] ?? -1);

  const activeVariation =
    activeIdx >= 0 && variations ? variations[activeIdx] : null;

  const previewCaption = activeVariation?.caption ?? "";
  const previewHashtags = includeHashtags ? [...(activeVariation?.hashtags ?? []), ...hashtags] : [];
  const previewImageUrl =
    creativeMedia(creativeItems, previewPlatform, type === "Carousel" ? slides : null)[type === "Carousel" ? activeSlide : 0]?.url ??
    (creativeRequest || type === "Carousel" ? null : generatedImageUrl) ??
    (prefillMedia?.mediaType === "image" ? prefillMedia.url : null) ??
    null;
  const slideImages = (slides ?? []).map((slide) => creativeItems.find((item) => item.platform === previewPlatform && item.slideId === slide.id)?.imageUrl ?? null);
  const previewSlides = type === "Carousel" ? (slides ?? []).map((slide, index) => ({ ...slide, imageUrl: failedImageUrls.includes(slideImages[index] ?? "") ? null : slideImages[index], renderedAsset: true })) : undefined;
  const imageFailed = (url: string) => {
    setFailedImageUrls((previous) => previous.includes(url) ? previous : [...previous, url]);
    setVisualsStale(true);
    setVisualMessage("Image preview could not load. Check the saved visual status to refresh its URL, or retry the saved request. No new artwork has been generated.");
  };
  const previewVideoUrl =
    prefillMedia?.mediaType === "video" ? prefillMedia.url : null;

  const previewAccount = useMemo(() => {
    const targetId = targetAccounts[previewPlatform];
    const acc = targetId ? accounts.find((account) => account.id === targetId && account.platform === previewPlatform) : pickPreviewAccount(accounts, previewPlatform);
    return acc
      ? { accountName: acc.accountName, accountPictureUrl: acc.accountPictureUrl }
      : null;
  }, [accounts, previewPlatform, targetAccounts]);

  const selectPlatformTab = (p: SocialPlatform) => {
    setActivePlatform(p);
    if (!variations) return;
    const first = variations.findIndex((v) => v.platform === p);
    if (first >= 0) setPicked(first);
  };

  const selectVariationTab = (globalIdx: number) => {
    if (globalIdx !== activeIdx) markVisualsStale();
    setPicked(globalIdx);
  };

  const updateActiveCaption = (text: string) => {
    if (activeIdx < 0) return;
    markVisualsStale();
    setVariations((prev) =>
      prev
        ? prev.map((x, idx) => (idx === activeIdx ? { ...x, caption: text } : x))
        : prev,
    );
  };

  const updateActiveCopy = (patch: Partial<Pick<Variation, "hashtags" | "firstComment">>) => {
    if (activeIdx < 0) return;
    markVisualsStale();
    setVariations((previous) => previous?.map((variation, index) => index === activeIdx || (patch.firstComment !== undefined && (type === "Carousel" || type === "Poll")) ? { ...variation, ...patch, firstComment: variation.platform === "x" ? "" : patch.firstComment ?? variation.firstComment } : variation) ?? null);
  };

  const togglePlatform = (p: SocialPlatform) => {
    setSelectedPlatforms((prev) => {
      if (prev.includes(p)) {
        if (prev.length === 1) {
          toast.error("Select at least one platform");
          return prev;
        }
        return prev.filter((x) => x !== p);
      }
      return [...prev, p];
    });
  };

  const buildTopic = (variationIndex = 0) => {
    const base = prompt.trim();
    if (variationIndex <= 0) return base;
    return `${base}\n\nVariation ${variationIndex + 1}: same core message, different hook and structure.`;
  };

  const generationMeta = () => ({
    contentType: type,
    length,
    includeEmojis: includeEmojis && !brandForbidsEmoji,
    slideCount,
    mediaNote: prefillMedia ? prefillMedia.name : undefined,
  });

  const resolvedVisualFormat: CreativeFormat =
    visualFormat !== "auto" ? visualFormat : autoVisualFormat(type);

  const approvedPlatforms = selectedPlatforms.map((platform) => {
    const variation = activeVariation?.platform === platform ? activeVariation : variations?.find((item) => item.platform === platform);
    return { platform, caption: variation?.caption ?? "", hashtags: includeHashtags ? [...(variation?.hashtags ?? []), ...hashtags] : [], firstComment: type === "Thread" || platform === "x" ? "" : variation?.firstComment ?? "" };
  });
  const captionHint = variations?.map((item) => item.caption).join("\n") ?? "";
  const suggestedImageTypes = useMemo(
    () => suggestImageTypes({ brief: prompt, caption: captionHint, contentType: type }),
    [prompt, captionHint, type],
  );
  const selectedImageType = imageTypeLocked ? studioImageType(imageTypeId) : suggestedImageTypes[0];
  const selectedImageModel = imageModels.find((model) => model.id === imageModelId) ?? null;
  const imageProviders = useMemo(() => {
    const seen = new Set<string>();
    return imageModels.flatMap((model) => {
      const id = imageProviderId(model.provider);
      if (seen.has(id)) return [];
      seen.add(id);
      return [{ id, label: imageProviderLabel(model.provider) }];
    });
  }, [imageModels]);
  const selectedImageProvider = selectedImageModel ? imageProviderId(selectedImageModel.provider) : imageProviders[0]?.id ?? "";
  const modelsForProvider = imageModels.filter((model) => imageProviderId(model.provider) === selectedImageProvider);
  const fingerprint = copyFingerprint({
    platforms: approvedPlatforms, slides: type === "Carousel" ? slides ?? [] : [], tweets: type === "Thread" ? tweets.map(({ text }) => ({ text })) : [],
    prompt, type, tone, length, slideCount, cta, includeHashtags, includeEmojis, includeComment, brandForbidsEmoji, variationsWanted,
    alsoGenerateImage, artDirection, imageTypeId: selectedImageType.id, stylePreset, visualFormat, headlineOnImage, includeLogo, logoId, logoPosition, effectiveLogoId: includeLogo ? selectedLogo?.id ?? null : null, brandKit,
    attachment: prefillMedia ? { assetId: prefillMedia.assetId ?? prefillMedia.url, mimeType: prefillMedia.mimeType, mediaType: prefillMedia.mediaType } : undefined,
    references: referenceImages.map((item) => item.assetId ?? item.url),
  });
  const currentFingerprint = useRef(fingerprint);
  currentFingerprint.current = fingerprint;
  const approvalContextReady = brandContextReady && !logosLoading;
  const copyApproved = approvalContextReady && copyApproval?.version === 1 && copyApproval.fingerprint === fingerprint;
  const canApproveCopy = type === "Thread" ? tweets.length > 0 && tweets.every((tweet) => tweet.text.trim()) : approvedPlatforms.length > 0 && approvedPlatforms.every((platform) => platform.caption.trim()) && (type !== "Carousel" || Boolean(slides?.length && slides.every((slide) => slide.headline.trim() || slide.body.trim())));
  useEffect(() => {
    if (approvalContextReady && copyApproval && copyApproval.fingerprint !== fingerprint) {
      setCopyApproval(null);
      setCreativeRequest(null);
      if (creativeItems.length && !prefillMedia) setVisualsStale(true);
      operation.current += 1;
    }
  }, [fingerprint, copyApproval, creativeItems.length, approvalContextReady, prefillMedia]);

  const markVisualsStale = () => {
    setCopyApproval(null);
    if (creativeItems.length || generatedImageUrl || creativeRequest) {
      setVisualsStale(true);
      setCreativeRequest(null);
      operation.current += 1;
    }
  };
  const chooseImageModel = (id: string) => {
    if (id !== imageModelId && (creativeItems.length || generatedImageUrl || creativeRequest)) {
      setVisualsStale(true);
      setCreativeRequest(null);
      operation.current += 1;
    }
    setImageModelId(id);
    if (!orgId) return;
    try { localStorage.setItem(imageModelStorageKey(orgId), id); } catch { /* ignore quota / private mode */ }
  };
  const chooseImageProvider = (providerId: string) => {
    const next = imageModels.find((model) => imageProviderId(model.provider) === providerId);
    if (next) chooseImageModel(next.id);
  };

  const applySuggestedVisuals = (brief: string, caption: string, contentType: string) => {
    const suggested = suggestImageTypes({ brief, caption, contentType });
    const nextType = imageTypeLocked ? selectedImageType : suggested[0];
    if (!imageTypeLocked) setImageTypeId(nextType.id);
    if (!imagePromptEdited.current) {
      setLlmConcept(null);
      setArtDirection(defaultImagePrompt(nextType, brief, caption, brandKit ?? undefined));
    }
  };

  const conceptCaption = approvedCaptionContext(approvedPlatforms);

  const addReferenceFiles = async (files: File[]) => {
    if (!orgId || !canEdit || loading || imageLoading || slidesLoading || saving) return;
    const images = files.filter((file) => file.type.startsWith("image/")).slice(0, Math.max(0, 4 - referenceImages.length));
    if (!images.length) {
      toast.error("Paste or upload a JPEG, PNG, or WebP image.");
      return;
    }
    markVisualsStale();
    const pending = images.map((file) => {
      const key = `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2)}`;
      return { key, file, previewUrl: URL.createObjectURL(file), name: file.name, uploading: true as const, url: "", assetId: undefined as string | undefined };
    });
    setReferenceImages((previous) => [...previous, ...pending.map(({ file: _file, ...item }) => item)]);
    for (const item of pending) {
      try {
        const uploaded = await socialMediaApi.uploadImage(orgId, item.file);
        if (!uploaded.assetId) throw new Error("Upload did not return a saved media asset.");
        const asset = await socialMediaApi.getMediaAsset(orgId, uploaded.assetId);
        if (!mounted.current) return;
        setReferenceImages((previous) => previous.map((entry) => entry.key === item.key ? { ...entry, assetId: asset.id, url: asset.url, previewUrl: asset.url, uploading: false } : entry));
        URL.revokeObjectURL(item.previewUrl);
      } catch {
        if (!mounted.current) return;
        URL.revokeObjectURL(item.previewUrl);
        setReferenceImages((previous) => previous.filter((entry) => entry.key !== item.key));
        toast.error("Could not add that reference image. Try another file.");
      }
    }
  };

  const removeReferenceImage = (key: string) => {
    markVisualsStale();
    setReferenceImages((previous) => {
      const match = previous.find((item) => item.key === key);
      if (match?.previewUrl.startsWith("blob:")) URL.revokeObjectURL(match.previewUrl);
      return previous.filter((item) => item.key !== key);
    });
  };

  const runCreativeSet = async (retry = false, statusOnly = false) => {
    if (prefillMedia) return;
    if (!canApproveCopy) { toast.error("Write or generate captions on the Text step first."); return; }
    if (!copyApproved) setCopyApproval({ version: 1, fingerprint });
    const list = type === "Carousel" ? slides : null;
    const platforms = selectedPlatforms.filter((platform) => platform !== "x");
    if (!platforms.length || type === "Thread") return;
    const token = ++operation.current;
    const approvedFingerprint = fingerprint;
    const session = getStoredAccessToken();
    creativeAbort.current?.abort();
    const controller = new AbortController();
    creativeAbort.current = controller;
    const current = () => mounted.current && !controller.signal.aborted && operation.current === token && currentFingerprint.current === approvedFingerprint && session === getStoredAccessToken();

    const captionContext = approvedCaptionContext(approvedPlatforms);
    const digitalSaaS = isDigitalOffering(`${brandKit?.industry ?? ""} ${captionContext} ${prompt}`);
    const allowPeople = isAttractCampaign(`${prompt} ${captionContext}`);
    const fallbackPrompt = defaultImagePrompt(selectedImageType, prompt, captionContext, brandKit ?? undefined);
    const typedPrompt = artDirection.trim();
    const rawPrompt = typedPrompt || llmConcept?.subject?.trim() || fallbackPrompt;
    const imagePrompt = sanitizeScenePrompt(rawPrompt, digitalSaaS, allowPeople);
    if (!typedPrompt && imagePrompt && !imagePromptEdited.current) setArtDirection(imagePrompt);
    const quoteCard = selectedImageType.id === "quote" && !list?.length;
    const campaignCard = selectedImageType.id === "campaign" && !list?.length;
    const saasBanner = campaignCard || (selectedImageType.id === "product" && digitalSaaS && !list?.length);
    const readyReference = referenceImages.find((item) => item.assetId);
    const concept = !list?.length ? conceptFromImageType(selectedImageType, imagePrompt, captionContext, {
      brandName: brandKit?.brandName,
      industry: brandKit?.industry,
      tagline: brandKit?.tagline,
      hasProductPhoto: Boolean(readyReference && selectedImageType.id === "product"),
    }, !imagePromptEdited.current ? llmConcept : null) : undefined;
    const visualTopic = concept?.subject || imagePrompt;
    const ownsStyle = imagePromptEdited.current && !isWeakImagePrompt(imagePrompt);
    const visualStyle = ownsStyle ? imagePrompt : (concept?.medium || "premium documentary photography, natural window light, lived-in office");
    const visualBrief = [
      visualTopic,
      ownsStyle && imagePrompt !== visualTopic ? imagePrompt : "",
      brandKit?.brandName ? `Brand: ${brandKit.brandName}.${brandKit.industry ? ` Industry: ${brandKit.industry}.` : ""}${brandKit.tagline ? ` Tagline: ${brandKit.tagline}.` : ""} Show this brand's actual offering in a real scene.` : "",
      `Tone: ${tone}. Content type: ${type}. Image type: ${selectedImageType.label}.`,
      prompt.trim() && prompt.trim() !== imagePrompt ? `Post context: ${prompt.trim()}` : "",
      readyReference ? "Match the attached reference photo for subject, materials, lighting and composition." : "",
    ].filter(Boolean).join("\n\n");
    const request: GenerateCreativeSetPayload = retry && creativeRequest && creativeFingerprint.current === fingerprint ? creativeRequest : {
      requestId: crypto.randomUUID(),
      topic: visualTopic,
      brief: visualBrief,
      style: saasBanner ? undefined : visualStyle,
      caption: captionContext,
      userPrompt: prompt.trim() || undefined,
      stylePreset,
      platforms,
      mode: "create",
      format: list?.length ? "carousel" : quoteCard ? "quote" : resolvedVisualFormat,
      slides: list?.length ? list.map(({ id, headline, body, imagePrompt: slidePrompt }) => ({ id, headline, body, imagePrompt: slidePrompt })) : undefined,
      ...(saasBanner
        ? {}
        : {
            headline: brandKit?.tagline || variations?.[0]?.caption.split(/(?<=[.!?])\s+/)[0]?.slice(0, 120) || undefined,
            cta: cta.trim() || brandKit?.ctaPhrases?.[0] || "Book demo",
          }),
      textOverlay: headlineOnImage || quoteCard || saasBanner,
      autoCopy: headlineOnImage || quoteCard || saasBanner,
      includeEmojis: includeEmojis && !brandForbidsEmoji,
      includeLogo: includeLogo && Boolean(selectedLogo),
      logoId: selectedLogo?.id ?? null,
      logoPosition: saasBanner ? "top-left" : logoPosition,
      useBrand: true,
      visualTreatment: quoteCard || saasBanner ? "campaign_hero" : "minimal",
      // Only pass concept when the user explicitly typed their own art direction.
      // Otherwise let the backend art_direct() LLM generate the proper scene.
      ...(imagePromptEdited.current && concept ? { concept } : {}),
      productAssetId: !list?.length && selectedImageType.id === "product" ? readyReference?.assetId : undefined,
    };
    const sameRequest = request.requestId === creativeRequest?.requestId;
    if (!sameRequest) {
      setCreativeItems([]);
      setFailedImageUrls([]);
      setGeneratedImageUrl(null);
      setImageMeta(null);
    }
    setVisualsStale(true);
    setCreativeRequest(request);
    creativeFingerprint.current = fingerprint;
    setVisualMessage(null);
    setRetryUnavailable(false);
    setImageLoading(true);
    if (list?.length) setSlidesLoading(true);
    try {
      let result = statusOnly ? await socialMediaApi.getCreativeSetStatus(orgId, request.requestId, controller.signal) : await socialMediaApi.generateCreativeSet(orgId, request, imageModelId ? { imageModel: imageModelId } : undefined);
      let polls = 0;
      while (current()) {
        if (!Array.isArray(result.items)) throw new Error("The server did not return a creative set. Your current visuals have been kept.");
        if (result.status === "completed") setFailedImageUrls([]);
        setCreativeItems((previous) => result.status === "completed" ? result.items : mergeCreativeItems(previous, result.items));
        setVisualsStale(result.status !== "completed");
        setCreativeProcessing(result.status === "processing");
        setRetryUnavailable(result.errors.some((error) => /RETRY_UNAVAILABLE/.test(error.code ?? "") || /new requestId/i.test(error.message ?? "")));
        setVisualMessage(creativeResultMessage(result));
        if (result.status !== "processing") break;
        if (polls >= 60) {
          setVisualMessage("Artwork is still processing. Check visual status to resume without generating again.");
          return;
        }
        await new Promise<void>((resolve) => {
          const finish = () => { clearTimeout(timer); controller.signal.removeEventListener("abort", finish); resolve(); };
          const timer = setTimeout(finish, Math.min(2_000 + polls * 1_000, 10_000));
          controller.signal.addEventListener("abort", finish, { once: true });
        });
        if (!current()) return;
        result = await socialMediaApi.getCreativeSetStatus(orgId, request.requestId, controller.signal);
        polls += 1;
      }
      if (!current()) return;
      if (result.items.length) {
        setMediaSource("ai_generated");
        toast.success(`${result.items.length} platform visuals ready`);
      }
      if (result.imagePrompt?.trim() && !imagePromptEdited.current) {
        setArtDirection(result.imagePrompt.trim());
      }
    } catch (err) {
      if (!current()) return;
      const detail = (err as { response?: { data?: { detail?: { code?: string; message?: string } } } }).response?.data?.detail;
      if (/RETRY_UNAVAILABLE/.test(detail?.code ?? "") || /new requestId/i.test(detail?.message ?? "")) setRetryUnavailable(true);
      setVisualMessage(extractPlanError(err, "Visual generation failed. Retry visuals to reuse this request and any saved artwork."));
    } finally {
      if (mounted.current && operation.current === token) { setImageLoading(false); setSlidesLoading(false); }
      if (creativeAbort.current === controller) creativeAbort.current = null;
    }
  };

  const removeGeneratedImage = () => {
    if (operationLocked.current) return;
    operation.current += 1;
    setCreativeItems([]);
    setCreativeRequest(null);
    setVisualsStale(false);
    setVisualMessage(null);
    setGeneratedImageUrl(null);
    setImageMeta(null);
    setMediaSource("none");
    setCopyApproval(null);
    imagePreferenceChanged.current = true;
    setAlsoGenerateImage(false);
  };

  const generate = async () => {
    if (!canEdit || operationLocked.current || loading || imageLoading || slidesLoading || saving) return;
    if (!orgId) {
      toast.error("Workspace not ready");
      return;
    }
    if (!prompt.trim()) {
      toast.error("Add a prompt to generate content");
      return;
    }
    if (prompt.trim().length < 5) {
      toast.error("Prompt must be at least 5 characters");
      return;
    }
    if (type === "Thread") {
      setSelectedPlatforms(["x"]);
    } else if (selectedPlatforms.length === 0) {
      toast.error("Select at least one platform");
      return;
    }
    const platformsForGen =
      type === "Thread" ? (["x"] as SocialPlatform[]) : selectedPlatforms;
    if (platformsForGen.length === 0) {
      toast.error("Select at least one platform");
      return;
    }
    operationLocked.current = true;
    const token = ++operation.current;
    setCopyApproval(null);
    setCta("");
    const current = () => mounted.current && operation.current === token;
    setLoading(true);
    setError(null);
    let generatedSlides: StoredSlide[] = [];
    try {
      const results: Variation[] = [];
      const formatKey = CONTENT_TYPE_TO_FORMAT[type] ?? "single";

      const responses = await Promise.all(
        Array.from({ length: effectiveVariations }, (_, i) =>
          socialMediaApi.generatePost(orgId, {
            topic: buildTopic(i),
            tone,
            platforms: platformsForGen,
            includeHashtags,
            includeComment: type === "Thread" ? false : includeComment,
            format: formatKey,
            ...generationMeta(),
          }),
        ),
      );
      if (!current()) { operationLocked.current = false; return; }
      const cleanText = (text: string) => normalizeGeneratedText(text, includeEmojis && !brandForbidsEmoji);

      responses.forEach((data: GeneratedContent, i) => {
        const cleaned: GeneratedContent = {
          ...data, caption: cleanText(data.caption ?? ""), firstComment: cleanText(data.firstComment ?? ""),
          hashtags: includeHashtags ? (data.hashtags ?? []).map(cleanText) : [],
          platforms: Object.fromEntries(Object.entries(data.platforms).map(([platform, content]) => [platform, { ...content, caption: cleanText(content!.caption), firstComment: cleanText(content!.firstComment ?? ""), hashtags: includeHashtags ? content!.hashtags.map(cleanText) : [] }])),
        };
        const parsed = parseGeneratedContent(cleaned, formatKey, platformsForGen, results.length).map((variation) => ({ ...variation, hashtags: includeHashtags ? variation.hashtags : [] }));
        if (effectiveVariations > 1 && parsed.length === 1 && formatKey === "single") {
          parsed[0] = {
            ...parsed[0],
            label: `Version ${String.fromCharCode(65 + i)}`,
          };
        }
        for (const v of parsed) {
          const previous = variations?.filter((item) => item.platform === v.platform)[i];
          if (previous?.firstComment.trim() && formatKey !== "thread" && v.platform !== "x") v.firstComment = previous.firstComment;
          results.push(v);
        }
      });

      if (results.length === 0) throw new Error("No caption returned");

      setActiveSlide(0);
      if (creativeItems.length || generatedImageUrl || creativeRequest) setVisualsStale(true);
      setCreativeRequest(null);
      setCopyApproval(null);
      setVariations(results);
      applySuggestedVisuals(
        prompt.trim(),
        results.map((item) => `${item.platform}:\n${item.caption}`).join("\n\n"),
        type,
      );
      const generatedImagePrompt = responses[0]?.imagePrompt?.trim()
        || Object.values(responses[0]?.platforms ?? {}).find((p) => p.imagePrompt?.trim())?.imagePrompt?.trim();
      if (generatedImagePrompt && !imagePromptEdited.current) {
        setArtDirection(sanitizeScenePrompt(generatedImagePrompt, isDigitalOffering(`${brandKit?.industry ?? ""} ${prompt}`)));
        setLlmConcept(null);
      }
      moveToStage("text");
      const recIdx = results.findIndex((v) => v.recommended);
      setPicked(recIdx >= 0 ? recIdx : 0);
      generatedSlides = formatKey === "carousel" ? (responses[0]?.slides ?? []).map((slide) => ({ ...slide, id: slide.id ?? crypto.randomUUID(), headline: cleanText(slide.headline), body: cleanText(slide.body), imagePrompt: cleanText(slide.imagePrompt) })) : [];
      setSlides(generatedSlides.length ? generatedSlides : null);
      const generatedTweets = formatKey === "thread" ? (responses[0]?.tweets ?? []).map((tweet) => {
        const text = cleanText(tweet.text).replace(/^\s*\d+\s*\/\s*\d+\s*[:.)-]?\s*/, "");
        return { text, characterCount: text.length };
      }) : [];
      setTweets(generatedTweets);
      toast.success(
        formatKey === "thread"
          ? `Thread generated (${generatedTweets.length} tweets)`
          : multiPlatform
            ? `Generated for ${results.length} platforms`
            : results.length > 1
              ? `${results.length} versions generated`
              : "Content generated",
      );
    } catch (err) {
      if (!current()) { operationLocked.current = false; return; }
      const message = extractErrorMessage(err, "Generation failed");
      setError(message);
      toast.error(message);
    } finally {
      if (mounted.current) setLoading(false);
    }
    operationLocked.current = false;
  };

  const generateImage = async (retry = false, statusOnly = false, confirmed = false) => {
    if (!canEdit || operationLocked.current || loading || imageLoading || slidesLoading || saving) return;
    if (!retry && !statusOnly && !confirmed && (creativeRequest || creativeItems.length || generatedImageUrl)) { setPendingAction("artwork"); return; }
    if (!canApproveCopy) { toast.error("Write or generate captions on the Text step first."); return; }
    if (!orgId || prompt.trim().length < 5) {
      toast.error("Add a prompt (at least 5 characters) first");
      return;
    }
    operationLocked.current = true;
    try { await runCreativeSet(retry || statusOnly, statusOnly); }
    finally { operationLocked.current = false; }
  };

  const platformMedia = (platform: SocialPlatform) => prefillMedia && type !== "Carousel" && type !== "Thread"
    ? [{ assetId: prefillMedia.assetId, url: prefillMedia.url, mimeType: prefillMedia.mimeType, provenance: prefillMedia.provenance }]
    : creativeMedia(creativeItems, platform, type === "Carousel" ? slides : null);

  const buildPlatformPayload = (variation?: Variation) => {
    if (variation) {
      return [
        {
          platform: variation.platform,
          socialAccountId: targetAccounts[variation.platform] ?? undefined,
          caption: variation.caption,
          firstComment: type === "Thread" || variation.platform === "x" ? "" : variation.firstComment,
          hashtags: includeHashtags
            ? [...(variation.hashtags ?? []), ...hashtags]
            : [],
          media: platformMedia(variation.platform),
        },
      ];
    }
    return selectedPlatforms.flatMap((platform) => {
      const v = activeVariation?.platform === platform ? activeVariation : variations?.find((item) => item.platform === platform);
      return [{
      platform,
      socialAccountId: targetAccounts[platform] ?? undefined,
      caption: v?.caption ?? "",
      firstComment: type === "Thread" || platform === "x" ? "" : v?.firstComment ?? "",
      hashtags: includeHashtags
        ? [...(v?.hashtags ?? []), ...hashtags]
        : [],
      media: platformMedia(platform),
    }];
    });
  };

  const resolvePersistMedia = () => {
    const cover = creativeMedia(creativeItems, selectedPlatforms[0], type === "Carousel" ? slides : null)[0]?.url;
    const mediaType = prefillMedia?.mediaType === "video"
      ? "video"
      : cover || generatedImageUrl || prefillMedia?.mediaType === "image"
        ? "image"
        : "none";
    const imageUrl =
      mediaType === "video"
        ? prefillMedia?.url ?? null
        : cover ?? generatedImageUrl ?? (prefillMedia?.mediaType === "image" ? prefillMedia.url : null);
    const source: SocialImageSource =
      mediaType === "none"
        ? "none"
        : generatedImageUrl && !prefillMedia
          ? "ai_generated"
          : mediaSource !== "none"
            ? mediaSource
            : prefillMedia
              ? "uploaded"
              : "ai_generated";
    return buildPersistMediaPayload(
      mediaType === "video" ? "video" : mediaType === "image" ? "image" : "none",
      imageUrl,
      prefillMedia?.mediaType === "video" ? prefillMedia.url : null,
      source,
    );
  };

  const hasMediaAttached = Boolean(
    creativeItems.length || generatedImageUrl || prefillMedia?.url,
  );
  const hasContent = Boolean(variations?.length || hasMediaAttached || slides?.length || tweets.length);
  const busy = loading || imageLoading || slidesLoading || resumeInitializing;
  const format = (CONTENT_TYPE_TO_FORMAT[type] ?? "single") as "single" | "carousel" | "thread" | "poll";
  const publishLimitation = type === "Thread"
    ? "Threads are copy-only. Native X reply-chain publishing and scheduling are not supported. Copy each tweet to publish manually."
    : !copyApproved
      ? canApproveCopy
        ? "Approve the current copy before publishing or scheduling."
        : "Review every selected platform caption and slide before publishing or scheduling."
    : alsoGenerateImage && !hasMediaAttached
      ? "Generate your image on the Visuals step, or choose Text only to publish without an image."
    : visualsStale
      ? "Visuals are out of date or incomplete. Regenerate visuals before publishing or scheduling."
      : type === "Carousel" && !carouselReady(selectedPlatforms, slides, creativeItems)
        ? "Generate all ordered slide images for every selected platform before publishing or scheduling. X carousels are not supported."
        : type !== "Carousel" && creativeRequest && selectedPlatforms.some((platform) => platform !== "x" && !creativeItems.some((item) => item.platform === platform && item.slideId === "single" && item.imageUrl && (item.assetId || item.blobKey)))
          ? "Some platform visuals are missing. Retry visuals before publishing or scheduling."
          : null;
  const hasVideoAttached =
    prefillMedia?.mediaType === "video" ||
    isVideoMediaUrl(generatedImageUrl) ||
    isVideoMediaUrl(prefillMedia?.url);
  const xWithImageConflict =
    selectedPlatforms.includes("x") &&
    Boolean(creativeItems.length || generatedImageUrl || prefillMedia?.mediaType === "image") &&
    !hasVideoAttached;

  const resolvedTargets = selectedPlatforms.map((platform) => {
    const savedId = targetAccounts[platform];
    const account = savedId ? accounts.find((item) => item.id === savedId && item.platform === platform) : pickPreviewAccount(accounts, platform);
    return { platform, account, ready: Boolean(account?.isActive && account.tokenStatus !== "expired" && account.tokenStatus !== "disconnected") };
  });
  const targetLimitation = resolvedTargets.some((target) => !target.ready) ? "Connect or select an active account for every selected channel. You can still save a draft." : null;
  const requiredImageMissing = selectedPlatforms.includes("instagram") && !hasMediaAttached;
  const overLimit = approvedPlatforms.some((platform) => Array.from(formatPostBody(platform.caption, platform.hashtags)).length > PLATFORM_CHAR_LIMITS[platform.platform]);
  const finishBlocked = Boolean(!canPublish || !commentContextReady || teamReviewRequired || !hasContent || busy || saving || publishing || publishLimitation || targetLimitation || requiredImageMissing || overLimit || hasVideoAttached || xWithImageConflict);
  const contentSnapshot = JSON.stringify({ fingerprint, copyApproval, creativeItems, creativeRequest, generatedImageUrl, visualsStale, targetAccounts });
  const hasPersistableContent = Boolean(approvedPlatforms.some((platform) => platform.caption.trim()) || hasMediaAttached || slides?.length || tweets.length);
  const dirty = !resumeInitializing && (savedSnapshot !== null ? savedSnapshot !== contentSnapshot : hasPersistableContent);
  useEffect(() => {
    if (resumeSnapshotPending.current && approvalContextReady && commentContextReady) {
      if (savedSnapshot !== contentSnapshot) {
        setSavedSnapshot(contentSnapshot);
        return;
      }
      resumeSnapshotPending.current = false;
      setResumeInitializing(false);
      setSaveState("saved");
    }
  }, [contentSnapshot, savedSnapshot, approvalContextReady, commentContextReady]);
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const leave = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element).closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.hasAttribute("download")) return;
      const url = new URL(link.href, location.href);
      if (url.origin === location.origin && (/^\/dashboard\/content-studio\/(generate|brand-voice|media)$/.test(url.pathname) || url.pathname === "/dashboard/content-studio") && url.searchParams.get("draftId") === draftId) return;
      if (!window.confirm("Leave with unsaved content? Save a draft first to keep your changes.")) { event.preventDefault(); event.stopPropagation(); }
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", leave, true);
    return () => { window.removeEventListener("beforeunload", beforeUnload); document.removeEventListener("click", leave, true); };
  }, [dirty, draftId]);

  const writeManually = () => {
    if (!canEdit || busy || saving || format !== "single") return;
    if (!variations?.length) {
      setVariations(selectedPlatforms.map((platform, index) => ({ platform, label: PLATFORM_LABELS[platform], caption: "", hashtags: [], firstComment: "", recommended: index === 0 })));
      setPicked(0);
      setCopyApproval(null);
    }
    applySuggestedVisuals(prompt.trim(), "", type);
    moveToStage("text");
  };

  const persistDraft = async (quiet = false, variation?: Variation): Promise<SocialPost | null> => {
    if (!canEdit) return null;
    let platformPayload = buildPlatformPayload(variation);
    const persistMedia = resolvePersistMedia();
    if (platformPayload.length === 0 && (persistMedia.imageUrl || slides?.length || tweets.length)) {
      platformPayload = selectedPlatforms.map((p) => ({
        platform: p,
        socialAccountId: targetAccounts[p] ?? undefined,
        caption: "",
        firstComment: "",
        hashtags: [],
        media: platformMedia(p),
      }));
    }
    const hasText = platformPayload.some((p) => p.caption.trim());
    if (!hasText && !persistMedia.imageUrl && !slides?.length && !tweets.length) {
      if (!quiet) toast.error("Generate copy or attach media first");
      return null;
    }
    const payload = {
      title: prompt.trim().slice(0, 80) || "AI draft",
      status: "draft" as const,
      aiPrompt: prompt.trim() || null,
      templateId: activeTemplateId,
      imageUrl: persistMedia.imageUrl,
      imageSource: persistMedia.imageSource,
      format,
      generationOptions: { tone, includeEmojis, includeHashtags, includeComment, length, slideCount, contentType: type, visualsStale, creativeRequest: creativeRequest ?? undefined, copyApproval: copyApproved ? copyApproval : null, visualIntent: alsoGenerateImage, variationsWanted, artDirection, imageType: selectedImageType.id, stylePreset, imageModel: imageModelId || undefined, cta, visualFormat, headlineOnImage, includeLogo, logoId, logoPosition },
      slides: type === "Carousel" ? slides ?? [] : [],
      tweets: type === "Thread" ? tweets.map(({ text }) => ({ text })) : [],
      platforms: platformPayload,
    };
    try {
      const post = editingPostId
        ? await dispatch(
            updateSocialPost({ orgId, postId: editingPostId, payload }),
          ).unwrap()
        : await dispatch(createSocialPost({ orgId, payload })).unwrap();
      if (!mounted.current) return null;
      setEditingPostId(post.id);
      if (!variation) { setSavedSnapshot(contentSnapshot); setSaveState("saved"); }
      if (!quiet) {
        toast.success(
          platformPayload.length > 1
            ? `Saved draft for ${platformPayload.length} platforms`
            : "Draft saved",
        );
      }
      draftLoadedRef.current = post.id;
      if (draftId !== post.id) {
        router.replace(`/dashboard/content-studio/generate?draftId=${post.id}`);
      }
      return post;
    } catch (err) {
      setSaveState("failed");
      if (!quiet) toast.error(extractErrorMessage(err, "Failed to save draft"));
      return null;
    }
  };

  const saveDraft = async (variation?: Variation) => {
    if (!orgId || !hasContent) return;
    setSaving(true);
    try {
      await persistDraft(false, variation);
    } finally {
      setSaving(false);
    }
  };

  const handleSchedule = async (scheduledAt: string) => {
    if (finishBlocked) return;
    if (publishLimitation || busy || saving) { toast.error(publishLimitation ?? "Wait for generation to finish"); return; }
    if (hasVideoAttached) {
      toast.error("Video publishing is not supported yet — save as draft only");
      return;
    }
    if (xWithImageConflict) {
      toast.error("Remove the image before publishing to X (text-only on free tier)");
      return;
    }
    setSaving(true);
    try {
      const post = await persistDraft(true);
      if (!post) return;
      await dispatch(scheduleSocialPost({ orgId, postId: post.id, scheduledAt })).unwrap();
      toast.success("Post scheduled");
      setScheduleOpen(false);
      router.push("/dashboard/posts/scheduled");
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to schedule"));
    } finally {
      setSaving(false);
    }
  };

  const handlePublishNow = async () => {
    if (finishBlocked) return;
    if (publishLimitation || busy || saving) { toast.error(publishLimitation ?? "Wait for generation to finish"); return; }
    if (hasVideoAttached) {
      toast.error("Video publishing is not supported yet — save as draft only");
      return;
    }
    if (xWithImageConflict) {
      toast.error("Remove the image before publishing to X (text-only on free tier)");
      return;
    }
    setSaving(true);
    try {
      const post = await persistDraft(true);
      if (!post) return;
      await dispatch(publishSocialPostNow({ orgId, postId: post.id })).unwrap();
      toast.success("Publishing started");
      router.push(`/dashboard/posts/${post.id}`);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to publish"));
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitApproval = async () => {
    if (!canEdit || !teamReviewEnabled || busy || saving) return;
    setSaving(true);
    try {
      const post = await persistDraft(true);
      if (!post) return;
      await socialMediaApi.submitApproval(orgId, post.id);
      toast.success("Submitted for approval");
      router.push(`/dashboard/posts/${post.id}`);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Submit failed"));
    } finally {
      setSaving(false);
    }
  };

  const resetStudio = () => {
    moveToStage("brief");
    setSavedSnapshot(null);
    setSaveState("idle");
    setTargetAccounts({});
    imagePreferenceChanged.current = false;
    operation.current += 1;
    operationLocked.current = false;
    setTone("Professional");
    setIncludeEmojis(false);
    setIncludeHashtags(true);
    setIncludeCommentOverride(null);
    setHashtags([]);
    setLength("Medium");
    setType("Caption");
    setSlideCount(3);
    setTweets([]);
    setCreativeItems([]);
    setCreativeRequest(null);
    setCopyApproval(null);
    setArtDirection("");
    setImageTypeId("photo");
    setImageTypeLocked(false);
    setStylePreset(brandKit?.visualStylePreset ?? DEFAULT_VISUAL_STYLE_PRESET);
    stylePresetLocked.current = false;
    setReferenceImages([]);
    imagePromptEdited.current = false;
    setAlsoGenerateImage(false);
    setVisualsStale(false);
    setVisualMessage(null);
    setActiveSlide(0);
    setEditingPostId(null);
    setActiveTemplateId(null);
    setTemplateName(null);
    setPrompt("");
    setCta("");
    setVariations(null);
    setPicked(null);
    setGeneratedImageUrl(null);
    setImageMeta(null);
    setSlides(null);
    setMediaSource("none");
    setError(null);
    templateBootstrappedRef.current = false;
    assetBootstrappedRef.current = false;
    draftLoadedRef.current = null;
    onClearMedia();
    router.push("/dashboard/content-studio/generate");
  };

  return (
    <div className="space-y-4">
      {(editingPostId || templateName) && <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          {editingPostId ? (
            <Badge variant="secondary" className="text-[10px]">
              Editing draft
            </Badge>
          ) : templateName ? (
            <p className="text-xs text-muted-foreground">
              Template: <span className="font-medium text-foreground">{templateName}</span>
            </p>
          ) : null}
        </div>
      </div>}
      <div role="region" aria-label="Post controls" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3">
        <p role="status" aria-live="polite" className="text-sm text-muted-foreground">{resumeInitializing ? "Loading draft…" : saving ? "Saving draft…" : saveState === "failed" ? "Save failed · your edits are still here" : dirty ? "Unsaved content" : saveState === "saved" ? "Saved draft" : "Not saved · create copy or attach media to save"}</p>
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-11 sm:min-h-8"
            disabled={!canEdit || !hasPersistableContent || saving || busy}
            onClick={() => void saveDraft()}
          >
            <Save className="hidden h-3.5 w-3.5 sm:block" />
            Save draft
          </Button>
          <Button type="button" variant="outline" className="xl:hidden" aria-expanded={previewOpen} aria-controls="studio-live-preview" onClick={() => setPreviewOpen((open) => !open)}>{previewOpen ? "Hide preview" : "Preview"}</Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" className="h-11 w-11 sm:h-9 sm:w-9" aria-label="More post actions" disabled={!canEdit || busy || saving}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => hasContent ? setPendingAction("reset") : resetStudio()}><FileText />New post</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <WorkflowProgress activeStep={stage} onStepChange={moveToStage} steps={[{ id: "brief", label: "Brief", complete: Boolean(prompt.trim()) }, { id: "text", label: "Text", complete: copyApproved }, { id: "visuals", label: "Visuals", complete: copyApproved && !publishLimitation && !requiredImageMissing }, { id: "finish", label: "Finish" }]} />
      <h2 ref={stageHeading} tabIndex={-1} className="rounded-sm text-lg font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">{stage === "brief" ? "Your creative brief" : stage === "text" ? "Review your text" : stage === "visuals" ? "Choose your visuals" : "Finish your post"}</h2>
      {!canEdit && <p role="status" className="text-sm text-muted-foreground">Read-only workspace. Ask an editor to make changes.</p>}
      {stage === "finish" && publishLimitation && <p role="status" className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">{publishLimitation}</p>}
      {hasVideoAttached && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-900 dark:text-amber-100">
          Video is attached. Publishing video to social platforms is not supported yet — you can save as a draft.
        </div>
      )}

      {xWithImageConflict && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2 text-xs text-destructive">
          X (free tier) is text-only. Remove the image or deselect X before scheduling or publishing.
        </div>
      )}

      <ScheduleModal
        open={scheduleOpen && stage === "finish" && !finishBlocked}
        loading={saving}
        initialValue={scheduleAtParam ?? undefined}
        onClose={() => setScheduleOpen(false)}
        onConfirm={(iso) => void handleSchedule(iso)}
      />
      <Dialog open={publishConfirmOpen} onOpenChange={setPublishConfirmOpen}><DialogContent className="sm:max-w-md"><DialogHeader><DialogTitle>Publish this post now?</DialogTitle><DialogDescription>Confirm the exact destinations below. This starts publishing immediately; it does not schedule a draft.</DialogDescription></DialogHeader><ul className="space-y-2 text-sm">{resolvedTargets.map(({ platform, account }) => <li key={platform}>{PLATFORM_LABELS[platform]} · {account?.accountName ?? "No connected account"}</li>)}</ul><DialogFooter><Button variant="outline" onClick={() => setPublishConfirmOpen(false)}>Keep editing</Button><Button disabled={finishBlocked} onClick={() => { setPublishConfirmOpen(false); void handlePublishNow(); }}>Confirm publish now</Button></DialogFooter></DialogContent></Dialog>

      <Dialog open={pendingAction !== null} onOpenChange={(open) => { if (!open) setPendingAction(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{pendingAction === "artwork" ? "Generate new artwork?" : pendingAction === "reset" ? "Start a new post?" : "Replace your current copy?"}</DialogTitle><DialogDescription>{pendingAction === "artwork" ? "This intentionally starts a new artwork request and may consume additional image credits. Retry the saved request instead to reuse any saved artwork. This does not publish or schedule your post." : pendingAction === "reset" ? "This clears the current brief, copy and attached media. Save a draft first if you want to keep them." : "Generating again replaces your current copy after a successful response. Save a draft first to keep your edits."}</DialogDescription></DialogHeader>
          <DialogFooter><Button variant="outline" onClick={() => setPendingAction(null)}>Keep editing</Button><Button onClick={() => { const action = pendingAction; setPendingAction(null); if (action === "reset") resetStudio(); else if (action === "artwork") void generateImage(false, false, true); else void generate(); }}>{pendingAction === "artwork" ? "Confirm new artwork credits" : pendingAction === "reset" ? "Start new post" : "Generate again"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

    <div className="grid min-w-0 grid-cols-1 items-start gap-5 xl:grid-cols-12">
      <div className={cn("min-w-0 space-y-4 xl:col-span-7", previewOpen && "hidden xl:block")}>
      <Card hidden={stage !== "brief" && stage !== "visuals"} className="min-w-0 shadow-soft">
        <CardHeader className="space-y-1 border-b border-border pb-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <ProductGenerateIcon className="h-4 w-4" />
              </span>
              <div>
                <CardTitle className="text-base">{stage === "visuals" ? "Visuals" : "Start with an idea"}</CardTitle>
                <p className="text-xs text-muted-foreground">
                  {stage === "visuals"
                    ? "Generate, attach, or skip the image"
                    : brandKit?.brandName ? `Written in the ${brandKit.brandName} voice` : "Describe it, we write and design it"}
                </p>
              </div>
            </div>
            {stage === "brief" ? (
            <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={onOpenBrand}>
              <Palette className="mr-1 h-3.5 w-3.5" /> Brand
            </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="p-4 sm:p-6"><fieldset disabled={!canEdit || busy || saving} onChangeCapture={markVisualsStale} className="min-w-0 space-y-5">
          {prefillMedia && (
            <div className="flex items-center justify-between rounded-lg border border-border bg-accent/40 px-3 py-2 text-xs">
              <span className="flex items-center gap-2">
                <ImageIcon className="h-3.5 w-3.5 text-primary" />
                <span className="font-medium truncate max-w-[180px]">{prefillMedia.name}</span>
                <span className="text-muted-foreground">attached</span>
              </span>
              <button
                type="button"
                onClick={() => { setCopyApproval(null); onClearMedia(); }}
                className="text-muted-foreground hover:text-foreground"
                aria-label="Remove attached media"
              >
                <XIcon className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <MediaAttribution provenance={prefillMedia?.provenance} />
          {prefillMedia && (prefillMedia.mediaType === "video" ? <video src={prefillMedia.url} controls playsInline preload="metadata" aria-label="Attached draft video" className="max-h-60 w-full rounded-lg" /> : <img src={prefillMedia.url} alt="Attached media" className="max-h-60 w-full rounded-lg object-contain" />)}

          <div hidden={stage !== "brief"} className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="studio-brief" className="text-sm font-semibold">
                What do you want to post?
              </Label>
              <span className="text-[10px] text-muted-foreground">{prompt.length}/2000</span>
            </div>
            <Textarea
              id="studio-brief"
              placeholder="e.g. Announce our summer sale: 20% off all plans until Friday, for small business owners"
              rows={4}
              maxLength={2000}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
            {!prompt.trim() && (
              <div className="flex flex-wrap gap-1.5">
                {QUICK_STARTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setPrompt(q)}
                    className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground transition hover:border-primary/40 hover:text-foreground"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label className="text-xs font-medium text-muted-foreground">Post type</Label>
            <div className="flex flex-wrap gap-1.5">
              {CONTENT_TYPES.map((t) => {
                const Icon = CONTENT_TYPE_META[t].icon;
                const active = type === t;
                return (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={active}
                    title={CONTENT_TYPE_META[t].hint}
                    disabled={!!prefillMedia && (t === "Carousel" || t === "Thread")}
                    onClick={() => { markVisualsStale(); setType(t); }}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition",
                      active
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {t}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-xs font-medium text-muted-foreground">Post to</Label>
            <div className="flex flex-wrap gap-1.5">
              {PLATFORMS.map((p) => {
                const active = selectedPlatforms.includes(p);
                return (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={active}
                    onClick={() => { markVisualsStale(); togglePlatform(p); }}
                    className={cn(
                      "flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition",
                      active
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <PlatformIcon platform={p} size="sm" /> {PLATFORM_LABELS[p]}
                  </button>
                );
              })}
            </div>
          </div>

          {resolvedTargets.length > 0 ? (
            <div className="space-y-2">
              <Label className="text-xs font-medium text-muted-foreground">Post as</Label>
              <div className="grid gap-2 sm:grid-cols-2">
                {resolvedTargets.map(({ platform, account }) => {
                  const platformAccounts = accounts.filter((item) => item.platform === platform);
                  const selectedId = targetAccounts[platform] ?? null;
                  const selectValue = selectedId ?? STUDIO_DEFAULT_ACCOUNT;
                  return (
                  <div key={platform} className="flex min-w-0 items-center gap-2">
                    <PlatformIcon platform={platform} size="sm" className="shrink-0 text-muted-foreground" />
                    <Select
                      value={selectValue}
                      onValueChange={(value) => {
                        markVisualsStale();
                        setTargetAccounts((previous) => ({
                          ...previous,
                          [platform]: value === STUDIO_DEFAULT_ACCOUNT ? null : value,
                        }));
                      }}
                    >
                      <SelectTrigger
                        id={`studio-account-${platform}`}
                        className="h-9 min-w-0 flex-1 text-xs"
                        aria-label={`${PLATFORM_LABELS[platform]} account`}
                      >
                        <SelectValue placeholder={account?.accountName ?? "Default account"} />
                      </SelectTrigger>
                      <SelectContent align="start">
                        <SelectItem value={STUDIO_DEFAULT_ACCOUNT}>
                          {account?.accountName ?? "Default account"}
                        </SelectItem>
                        {selectedId && !platformAccounts.some((item) => item.id === selectedId) ? (
                          <SelectItem value={selectedId}>Saved (unavailable)</SelectItem>
                        ) : null}
                        {platformAccounts.map((item) => (
                          <SelectItem key={item.id} value={item.id} disabled={!item.isActive}>
                            {item.accountName}
                            {!item.isActive ? " (offline)" : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  );
                })}
              </div>
              {resolvedTargets.some((target) => !target.ready) ? (
                <p className="text-[10px] text-muted-foreground">Connect accounts in Settings to publish.</p>
              ) : null}
            </div>
          ) : null}

          {type === "Carousel" && <div className="space-y-2"><Label htmlFor="studio-slide-count">Slide count</Label><select id="studio-slide-count" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" value={slideCount} onChange={(event) => setSlideCount(Number(event.target.value))}>{[2, 3, 4, 5, 6, 7, 8].map((count) => <option key={count} value={count}>{count} slides</option>)}</select></div>}
          <button type="button" aria-expanded={writingOpen} onClick={() => setWritingOpen((open) => !open)} className="flex min-h-11 w-full items-center justify-between rounded-lg border border-border px-3 text-sm font-medium">Writing options<span className="text-xs text-muted-foreground">{tone} · {length} · {effectiveVariations} version{effectiveVariations > 1 ? "s" : ""}</span></button>
          <div hidden={!writingOpen}>
          <section aria-label="Writing preferences" className="space-y-3 rounded-xl bg-muted/40 p-3">
            <div className="flex items-center gap-2 text-xs font-semibold"><SlidersHorizontal className="h-3.5 w-3.5 text-primary" />Writing style</div>
            <SegmentedControl ariaLabel="Tone" value={tone} options={TONES} onChange={(value) => { markVisualsStale(); setTone(value); }} />
            <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-muted-foreground">Caption length</span><SegmentedControl ariaLabel="Length" value={length} options={LENGTHS} onChange={setLength} /></div>
            <ToggleRow id="studio-hashtags" label="Hashtags" checked={includeHashtags} onChange={setIncludeHashtags} />
            <ToggleRow id="studio-first-comment" label="Generate first comment" hint={type === "Thread" ? "Not supported for threads." : undefined} checked={type !== "Thread" && includeComment} disabled={type === "Thread"} onChange={setIncludeCommentOverride} />
            <ToggleRow id="studio-emojis" label="Emojis" hint={brandForbidsEmoji ? "Your brand profile never uses emojis" : undefined} checked={includeEmojis && !brandForbidsEmoji} disabled={brandForbidsEmoji} onChange={setIncludeEmojis} />
          </section>
          <div className="mt-3 flex items-center gap-3"><Label htmlFor="studio-versions">Versions</Label><select id="studio-versions" className="h-11 rounded-md border border-input bg-background px-3 text-sm" disabled={!canMultiVariation || multiPlatform} value={effectiveVariations} onChange={(event) => setVariationsWanted(Number(event.target.value) as 1 | 2 | 3)}>{[1, 2, 3].map((count) => <option key={count} value={count}>{count}</option>)}</select>{(!canMultiVariation || multiPlatform) && <span className="text-xs text-muted-foreground">One channel required.</span>}</div>
          </div>
          </div>

          <div hidden={stage !== "visuals"} className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-3">
            <Button type="button" variant="outline" disabled={!orgId || type === "Carousel" || type === "Thread"} onClick={() => setMediaPickerOpen(true)}>Use my media</Button>
            <Button type="button" variant="outline" aria-pressed={alsoGenerateImage && !prefillMedia} className={cn(alsoGenerateImage && !prefillMedia && "border-primary bg-primary/5")} disabled={!!prefillMedia || type === "Thread" || selectedPlatforms.every((platform) => platform === "x")} onClick={() => { markVisualsStale(); imagePreferenceChanged.current = true; setAlsoGenerateImage(true); }}>Generate</Button>
            <Button type="button" variant="outline" aria-pressed={!alsoGenerateImage && !hasMediaAttached} className={cn(!alsoGenerateImage && !hasMediaAttached && "border-primary bg-primary/5")} disabled={!canEdit || busy || saving || type === "Carousel" || selectedPlatforms.includes("instagram")} onClick={() => { onClearMedia(); removeGeneratedImage(); }}>Text only</Button>
          </div>
          {alsoGenerateImage && !prefillMedia && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">Type</Label>
                <div role="radiogroup" aria-label="Image type" className="flex flex-wrap gap-1.5">
                  {suggestedImageTypes.map((item) => {
                    const active = item.id === selectedImageType.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        title={item.hint}
                        onClick={() => {
                          setImageTypeLocked(true);
                          markVisualsStale();
                          setImageTypeId(item.id);
                          if (!imagePromptEdited.current) {
                            setLlmConcept(null);
                            setArtDirection(defaultImagePrompt(item, prompt, approvedCaptionContext(approvedPlatforms), brandKit ?? undefined));
                          }
                        }}
                        className={cn(
                          "rounded-full border px-3 py-1.5 text-xs font-medium transition",
                          active ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
                        )}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <VisualStylePresetPicker
                value={stylePreset}
                recommended={brandKit?.visualStylePreset ?? DEFAULT_VISUAL_STYLE_PRESET}
                disabled={busy || saving}
                onChange={(next) => {
                  if (next === stylePreset) return;
                  stylePresetLocked.current = true;
                  markVisualsStale();
                  setStylePreset(next);
                }}
              />
              {imageModels.length > 0 && imageModelId ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormSelect
                    id="studio-image-provider"
                    label="Provider"
                    value={selectedImageProvider}
                    onValueChange={chooseImageProvider}
                    options={imageProviders.map((provider) => ({ value: provider.id, label: provider.label }))}
                  />
                  <FormSelect
                    id="studio-image-model"
                    label="Model"
                    value={imageModelId}
                    onValueChange={chooseImageModel}
                    options={modelsForProvider.map((model) => ({ value: model.id, label: model.label }))}
                  />
                </div>
              ) : null}
              <div
                className="space-y-2"
                onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; }}
                onDrop={(event) => {
                  event.preventDefault();
                  void addReferenceFiles(Array.from(event.dataTransfer.files));
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="studio-art-direction">Image prompt</Label>
                  <span className="text-[10px] text-muted-foreground">
                    {`${artDirection.length}/2000`}
                  </span>
                </div>
                <Textarea
                  id="studio-art-direction"
                  value={artDirection}
                  maxLength={2000}
                  rows={3}
                  placeholder="Describe the image, or paste a reference photo"
                  onChange={(event) => {
                    imagePromptEdited.current = true;
                    setArtDirection(event.target.value);
                  }}
                  onPaste={(event) => {
                    const files = clipboardImageFiles(event.clipboardData);
                    if (!files.length) return;
                    event.preventDefault();
                    void addReferenceFiles(files);
                  }}
                />
                {/* Reference upload hidden — use "Use my media" on the visuals step if needed */}
                <input
                  ref={referenceInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  hidden
                  multiple
                  onChange={(event) => {
                    const files = Array.from(event.currentTarget.files ?? []);
                    event.currentTarget.value = "";
                    if (files.length) void addReferenceFiles(files);
                  }}
                />
                {referenceImages.length > 0 && (
                  <div className="flex flex-wrap gap-2" aria-label="Reference images">
                    {referenceImages.map((item) => (
                      <div key={item.key} className="relative h-16 w-16 overflow-hidden rounded-md border border-border bg-muted">
                        {item.previewUrl ? <img src={item.previewUrl} alt={item.name} className="h-full w-full object-cover" /> : null}
                        {item.uploading ? <span className="absolute inset-0 flex items-center justify-center bg-background/70 text-[10px]">Adding…</span> : null}
                        <button type="button" className="absolute right-0.5 top-0.5 rounded bg-background/90 p-0.5 text-muted-foreground hover:text-foreground" aria-label={`Remove ${item.name}`} onClick={() => removeReferenceImage(item.key)}>
                          <XIcon className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {selectedLogo ? (
                <ToggleRow
                  id="studio-include-logo"
                  label="Add logo"
                  checked={includeLogo}
                  onChange={(value) => { markVisualsStale(); setIncludeLogo(value); }}
                />
              ) : null}
            </div>
          )}
          <Button type="button" variant={hasMediaAttached ? "outline" : "default"} className="w-full" size="lg" disabled={!canEdit || busy || saving || !alsoGenerateImage || !!prefillMedia || !orgId || !canApproveCopy || prompt.trim().length < 5 || type === "Thread" || (type === "Carousel" && !slides?.length)} onClick={() => void generateImage()}>{imageLoading ? "Creating image…" : "Generate image"}</Button>
          </div>

          <BrandLogoPickerDialog
            open={logoPickerOpen}
            onOpenChange={setLogoPickerOpen}
            orgId={orgId}
            logos={logos}
            loading={logosLoading}
            onLogosChange={(next) => {
              setLogos(next);
              onBrandChanged();
            }}
            selectedId={selectedLogo?.id ?? null}
            onSelect={(logo) => {
              markVisualsStale();
              setLogoId(logo.id);
              setIncludeLogo(true);
            }}
          />

          {error && (
            <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          <div hidden={stage !== "brief"} className="space-y-2 border-t border-border pt-4">
            <Button className="w-full" size="lg" onClick={() => variations?.length ? setPendingAction("generate") : void generate()} disabled={busy || saving || !commentContextReady || !orgId || prompt.trim().length < 5}>
              {loading ? (
                <>
                  <RefreshCcw className="mr-1.5 h-4 w-4 animate-spin" /> Writing copy…
                </>
              ) : (
                <>
                  <ProductGenerateIcon className="mr-1.5 h-4 w-4" />
                  Create copy
                </>
              )}
            </Button>
            <Button type="button" variant="outline" className="w-full" disabled={!canEdit || busy || saving || format !== "single"} onClick={writeManually}>Write myself</Button>
            <p role="status" className="text-center text-xs text-muted-foreground">{slidesLoading ? "Creating slide visuals…" : imageLoading ? "Creating your visual…" : loading ? "Writing your content…" : "Review copy next, then generate images if you want them."}</p>
            {(hasContent || busy) && <Button type="button" variant="outline" className="w-full" onClick={() => moveToStage("text")}>Continue to text<Pencil className="ml-2 h-3.5 w-3.5" /></Button>}
          </div>
        </fieldset></CardContent>
      </Card>

      <Card hidden={stage !== "text" && stage !== "visuals"} className="min-w-0 shadow-soft">
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <div className="flex items-center gap-2">
            <CardTitle className="text-base">{stage === "visuals" ? "Your image" : "Channel copy"}</CardTitle>
            {variations && (
              <Badge variant="secondary" className="text-[10px]">
                {multiPlatform
                  ? `${selectedPlatforms.length} platforms`
                  : effectiveVariations > 1
                    ? `${effectiveVariations} versions`
                    : PLATFORM_LABELS[previewPlatform]}
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="min-w-0 space-y-4 p-4 pt-0 sm:p-6 sm:pt-0" aria-busy={loading}>
          <fieldset disabled={!canEdit || resumeInitializing} className="min-w-0 space-y-4">
          <section aria-label="Copy approval workflow" hidden={stage !== "text" && stage !== "visuals"} className="flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="text-sm text-muted-foreground">{copyApproved ? "Copy approved." : stage === "visuals" ? "Approve copy to generate." : "Edit captions, then continue to generate your image."}</p>
            <Button type="button" variant="outline" disabled={!canEdit || busy || saving || !approvalContextReady || !canApproveCopy || copyApproved} onClick={() => { if (!operationLocked.current) setCopyApproval({ version: 1, fingerprint }); }}>{copyApproved ? "Copy approved" : "Approve copy"}</Button>
          </section>
          {stage === "visuals" && !canApproveCopy && <p className="text-sm text-muted-foreground">Generate copy on the Text step, then come back to create your image.</p>}
          {/* Platform switch — only when more than one platform */}
          {selectedPlatforms.length > 1 && (
            <div className="flex flex-wrap gap-1 rounded-lg bg-muted/60 p-1">
              {selectedPlatforms.map((p) => (
                <button
                  key={p}
                  type="button"
                  disabled={busy || saving}
                  onClick={() => selectPlatformTab(p)}
                  aria-pressed={previewPlatform === p}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition",
                    previewPlatform === p
                      ? "bg-background text-foreground shadow-soft"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <PlatformIcon platform={p} size="sm" />
                  {PLATFORM_LABELS[p]}
                </button>
              ))}
            </div>
          )}

          <div hidden={stage !== "text"} className="space-y-4">
          {platformVariationIndexes.length > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                Version
              </span>
              <div className="flex flex-wrap gap-1 rounded-lg bg-muted/60 p-1">
                {platformVariationIndexes.map((globalIdx, localIdx) => (
                  <button
                    key={globalIdx}
                    type="button"
                    disabled={busy || saving}
                    onClick={() => selectVariationTab(globalIdx)}
                    aria-pressed={activeIdx === globalIdx}
                    className={cn(
                      "rounded-md px-3 py-1.5 text-xs font-semibold transition",
                      activeIdx === globalIdx
                        ? "bg-primary text-primary-foreground shadow-soft"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {String.fromCharCode(65 + localIdx)}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            {loading ? (
              <div role="status" aria-label="Generating content" className="space-y-4 rounded-xl border border-border p-5">
                <p className="text-sm font-medium">Finding the right words for your brand…</p>
                {[...Array(8)].map((_, j) => (
                  <div
                    key={j}
                    className="h-3 animate-pulse rounded bg-muted"
                    style={{ width: `${100 - j * 7}%` }}
                  />
                ))}
              </div>
            ) : type === "Thread" && tweets.length ? (
              <section aria-label="Thread editor" className="space-y-3">
                <p className="text-sm text-muted-foreground">Copy-only thread · edit and copy each tweet in order.</p>
                {tweets.map((tweet, index) => <div key={index} className="space-y-2 rounded-xl border border-border p-4">
                  <div className="flex items-center justify-between"><Label htmlFor={`studio-tweet-${index}`}>Tweet {index + 1} of {tweets.length}</Label><span className={cn("text-xs text-muted-foreground", tweet.text.length > 280 && "text-destructive")}>{tweet.text.length} / 280</span></div>
                  <Textarea id={`studio-tweet-${index}`} value={tweet.text} aria-invalid={tweet.text.length > 280} disabled={busy || saving} onChange={(event) => setTweets((previous) => previous.map((item, i) => i === index ? { text: event.target.value, characterCount: event.target.value.length } : item))} />
                  <Button type="button" variant="outline" size="sm" onClick={() => { void navigator.clipboard.writeText(tweet.text); toast.success(`Tweet ${index + 1} copied`); }}><Copy className="h-3.5 w-3.5" />Copy tweet {index + 1}</Button>
                </div>)}
              </section>
            ) : activeVariation ? (
              <CaptionEditor
                platform={previewPlatform}
                caption={activeVariation.caption}
                hashtags={previewHashtags}
                platformHashtags={activeVariation.hashtags}
                includeHashtags={includeHashtags}
                firstComment={activeVariation.firstComment}
                onFirstCommentChange={(firstComment) => updateActiveCopy({ firstComment })}
                onHashtagsChange={(tags) => updateActiveCopy({ hashtags: normalizeStudioHashtags(tags) })}
                saving={!canEdit || saving || busy}
                onCaptionChange={updateActiveCaption}
                onSaveDraft={() => void saveDraft()}
              />
            ) : (
              <div className="flex min-h-96 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/20 px-5 py-10 text-center">
                <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary"><ProductGenerateIcon className="h-6 w-6" /></span>
                <h3 className="text-base font-semibold">Your next great post starts here</h3>
                <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">Add a brief, choose your channels, and let AI create a first draft. You stay in control of every word.</p>
                <ol className="mt-6 grid w-full max-w-sm grid-cols-3 gap-3 text-xs text-muted-foreground">{["Add your brief", "Make it yours", "Save or publish"].map((step, index) => <li key={step}><span className="mx-auto mb-2 flex h-6 w-6 items-center justify-center rounded-full border border-border bg-background font-medium text-foreground">{index + 1}</span>{step}</li>)}</ol>
              </div>
            )}
          </div>

          {activeVariation && type !== "Thread" && includeHashtags ? (
            <div className="space-y-2">
              <TagInput
                id="studio-shared-tags"
                compact
                label="Additional shared hashtags"
                value={normalizeStudioHashtags(hashtags)}
                disabled={busy || saving}
                onChange={(tags) => setHashtags(normalizeStudioHashtags(tags))}
              />
            </div>
          ) : null}

          {type === "Carousel" && slides?.length ? <section aria-label="Slide editor" className="space-y-3">
            <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">Slides · {slides.length}</h3><Badge variant="secondary">{PLATFORM_LABELS[previewPlatform]}</Badge></div>
            {slides.map((slide, index) => <div key={slide.id} className="space-y-2 rounded-xl border border-border p-3">
              <Label htmlFor={`slide-headline-${slide.id}`}>Slide {index + 1} headline</Label>
              <Input id={`slide-headline-${slide.id}`} value={slide.headline} disabled={busy || saving} onChange={(event) => { markVisualsStale(); setSlides((previous) => previous?.map((item) => item.id === slide.id ? { ...item, headline: event.target.value } : item) ?? null); }} />
              <Label htmlFor={`slide-body-${slide.id}`}>Slide {index + 1} body</Label>
              <Textarea id={`slide-body-${slide.id}`} value={slide.body} disabled={busy || saving} onChange={(event) => { markVisualsStale(); setSlides((previous) => previous?.map((item) => item.id === slide.id ? { ...item, body: event.target.value } : item) ?? null); }} />
            </div>)}
          </section> : null}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {variations?.length && <Button type="button" variant="outline" disabled={!canEdit || busy || saving || !commentContextReady || prompt.trim().length < 5} onClick={() => setPendingAction("generate")}><RefreshCcw className="h-4 w-4" />Regenerate text</Button>}
          <div className="mobile-action-bar flex flex-wrap items-center justify-end gap-3 border-t border-border bg-card py-3"><Button type="button" disabled={!canEdit || busy || saving || !approvalContextReady || !canApproveCopy} onClick={() => { if (!operationLocked.current) { setCopyApproval({ version: 1, fingerprint }); moveToStage("visuals"); } }}>Approve &amp; continue</Button></div>
          </div>

          <div hidden={stage !== "visuals"} className="space-y-4">
          {(visualMessage || (creativeRequest && (retryUnavailable || creativeProcessing || visualsStale || selectedPlatforms.some((platform) => platform !== "x" && !creativeItems.some((item) => item.platform === platform && item.imageUrl))))) && <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3">
            {visualMessage && <p role="status" className="text-sm text-muted-foreground">{visualMessage}</p>}
            {retryUnavailable && <p className="text-sm text-muted-foreground">Start a new image from the Regenerate button — retry is not available for this request.</p>}
            {creativeRequest && <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" disabled={busy || saving || !alsoGenerateImage || !canApproveCopy || retryUnavailable} onClick={() => void generateImage(true, creativeProcessing)}><RefreshCcw className="h-3.5 w-3.5" />{creativeProcessing ? "Check visual status" : "Retry visuals"}</Button>
              {!creativeProcessing && <Button type="button" variant="outline" size="sm" disabled={busy || saving || !canApproveCopy} onClick={() => void generateImage(true, true)}>Check visual status</Button>}
            </div>}
          </div>}

          {(imageLoading || previewImageUrl || slideImages.length > 0 || creativeRequest) && !prefillMedia && (
            <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ImageIcon className="h-4 w-4 text-primary" />
                  <p className="text-sm font-semibold">Image</p>
                  {imageMeta?.width && imageMeta?.height ? (
                    <Badge variant="secondary" className="text-[10px]">
                      {imageMeta.width}×{imageMeta.height}
                    </Badge>
                  ) : null}
                  {imageMeta?.format ? (
                    <Badge variant="outline" className="text-[10px] capitalize">
                      {imageMeta.format}
                    </Badge>
                  ) : null}
                  {imageMeta?.logoApplied ? (
                    <Badge variant="outline" className="border-success/30 bg-success/10 text-[10px] text-success">
                      Logo applied
                    </Badge>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || saving || !alsoGenerateImage || !canApproveCopy}
                    onClick={() => setPendingAction("artwork")}
                    aria-label="Regenerate visuals"
                  >
                    <RefreshCcw className={cn("mr-1 h-3.5 w-3.5", (imageLoading || slidesLoading) && "animate-spin")} />
                    Regenerate
                  </Button>
                  {previewImageUrl ? (
                    <>
                      <Button size="sm" variant="outline" asChild>
                        <a href={previewImageUrl} target="_blank" rel="noopener noreferrer" download>
                          <Download className="mr-1 h-3.5 w-3.5" /> Download
                        </a>
                      </Button>
                      <Button size="sm" variant="ghost" disabled={busy || saving} onClick={removeGeneratedImage}>
                        <Trash2 className="mr-1 h-3.5 w-3.5" /> Remove
                      </Button>
                    </>
                  ) : null}
                </div>
              </div>
              {imageMeta?.headline ? (
                <p className="text-xs text-muted-foreground">
                  Headline: <span className="font-medium text-foreground">{imageMeta.headline}</span>
                  {imageMeta.cta ? <> · CTA: <span className="font-medium text-foreground">{imageMeta.cta}</span></> : null}
                </p>
              ) : null}
              {imageLoading && !previewImageUrl ? (
                <div className="h-40 animate-pulse rounded-lg bg-muted" />
              ) : null}
              {slideImages.length > 0 ? (
                <div className="space-y-1.5">
                  <p className="text-[11px] text-muted-foreground">
                    All slides attach in order for {PLATFORM_LABELS[previewPlatform]}. Select a slide to inspect its platform export.
                  </p>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {slideImages.map((url, i) => (
                      <button
                        key={i}
                        type="button"
                        disabled={!url}
                        onClick={() => setActiveSlide(i)}
                        aria-pressed={activeSlide === i}
                        aria-label={`Preview slide ${i + 1}`}
                        className={cn(
                          "relative h-24 w-20 shrink-0 overflow-hidden rounded-md border bg-muted transition",
                          activeSlide === i ? "border-primary ring-2 ring-primary" : "border-border",
                        )}
                      >
                        {url && !failedImageUrls.includes(url) ? (
                          <img src={url} alt={`Slide ${i + 1}`} className="h-full w-full object-cover" loading="lazy" onError={() => imageFailed(url)} />
                        ) : (
                          <span className="text-xs text-muted-foreground">{url ? "Preview unavailable" : "Image not ready"}</span>
                        )}
                        <span className="absolute bottom-1 left-1 rounded bg-background/80 px-1 text-[9px] font-semibold">
                          {i + 1}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              {previewImageUrl && (failedImageUrls.includes(previewImageUrl) ? <p role="status" className="rounded-lg border border-border bg-background p-4 text-sm text-muted-foreground">Image preview unavailable. Refresh saved visual status before publishing.</p> : <img src={previewImageUrl} alt={type === "Carousel" ? `${PLATFORM_LABELS[previewPlatform]} slide ${activeSlide + 1} artwork` : `${PLATFORM_LABELS[previewPlatform]} artwork`} className="max-h-96 w-full rounded-lg object-contain" onError={() => imageFailed(previewImageUrl)} />)}
            </div>
          )}
          <div className="mobile-action-bar flex justify-end border-t border-border bg-card py-3"><Button type="button" variant={alsoGenerateImage && !prefillMedia && !hasMediaAttached ? "outline" : "default"} onClick={() => moveToStage("finish")}>Continue to finish</Button></div>
          </div>
          </fieldset>
        </CardContent>
      </Card>
      <Card hidden={stage !== "finish"}><CardHeader><CardTitle>Ready to share?</CardTitle></CardHeader><CardContent className="space-y-5"><ul className="space-y-3 text-sm"><li>{copyApproved ? "✓ Text approved for the current setup" : "Text needs explicit approval"}</li><li>{publishLimitation || requiredImageMissing ? "Visuals or copy need attention" : "✓ Visual requirements checked"}</li><li>{overLimit ? "A caption exceeds its channel limit" : "✓ Caption lengths checked"}</li>{resolvedTargets.map(({ platform, account, ready }) => <li key={platform}>{ready ? "✓" : "!"} {PLATFORM_LABELS[platform]} · {account?.accountName ?? "No connected destination"}</li>)}</ul>{targetLimitation && <p role="status" className="text-sm text-muted-foreground">{targetLimitation}</p>}{!canPublish && <p className="text-sm text-muted-foreground">{canEdit ? "Save your draft and hand it off to a publisher." : "A publisher must finish this post."}</p>}{teamReviewRequired && <p className="text-sm text-muted-foreground">Team review is required before publishing. Submit the draft, then finish from the reviewed post. Text approval is not team approval.</p>}<div className="mobile-action-bar flex flex-wrap gap-3 border-t border-border bg-card py-3"><Button type="button" disabled={finishBlocked} onClick={() => setPublishConfirmOpen(true)}><ProductPublishIcon className="h-4 w-4" />Publish now</Button><Button type="button" variant="outline" disabled={finishBlocked} onClick={() => setScheduleOpen(true)}><Calendar className="h-4 w-4" />Schedule</Button>{canEdit && teamReviewEnabled && <Button type="button" variant="outline" disabled={!hasPersistableContent || busy || saving || !copyApproved} onClick={() => void handleSubmitApproval()}>Submit for team review</Button>}</div><p className="text-xs text-muted-foreground">Nothing is published or scheduled until you confirm. Save draft remains available above.</p></CardContent></Card>
      </div>
      <aside id="studio-live-preview" aria-label="Live post preview" className={cn("min-w-0 rounded-xl border border-border bg-card p-3 xl:sticky xl:top-24 xl:col-span-5", previewOpen ? "block" : "hidden xl:block")}>
        <h3 className="mb-1.5 text-sm font-semibold">Live preview</h3>
        <div className="mb-2 flex flex-wrap gap-1.5">{selectedPlatforms.map((platform) => <Button key={platform} type="button" size="sm" variant="outline" className="h-8 px-2.5 text-xs" aria-label={`Preview ${PLATFORM_LABELS[platform]}`} aria-pressed={previewPlatform === platform} onClick={() => selectPlatformTab(platform)}>{PLATFORM_LABELS[platform]}</Button>)}</div>
        <ResponsivePhonePreview><PlatformPreview key={previewPlatform} platform={previewPlatform} caption={previewCaption} hashtags={previewHashtags} firstComment={type === "Thread" ? "" : activeVariation?.firstComment} imageUrl={failedImageUrls.includes(previewImageUrl ?? "") ? null : previewImageUrl} videoUrl={previewVideoUrl} brandName={brandKit?.brandName || "Your Brand"} account={previewAccount} slides={previewSlides} media={creativeRequest || creativeItems.length ? creativeMedia(creativeItems, previewPlatform, type === "Carousel" ? slides : null).filter((item) => !failedImageUrls.includes(item.url)) : undefined} tweets={type === "Thread" ? tweets : undefined} /></ResponsivePhonePreview>
      </aside>
    </div>
    <MediaPicker workspaceId={orgId} open={mediaPickerOpen && !busy && !saving && type !== "Carousel" && type !== "Thread"} onOpenChange={setMediaPickerOpen} contextKey={`${draftId ?? "new"}/${type}`} initialQuery={prompt} onSelect={asset => {
      if (operationLocked.current || busy || saving || type === "Carousel" || type === "Thread") return false;
      onSetPrefillMedia(prefillFromAsset(asset, orgId));
      return true;
    }} />
    <MediaPicker workspaceId={orgId} open={referencePickerOpen && !busy && !saving} onOpenChange={setReferencePickerOpen} allowedTypes={["image"]} contextKey={`${draftId ?? "new"}/reference`} initialQuery={prompt} onSelect={asset => {
      if (asset.mediaType !== "image") { toast.error("Choose an image to use as a reference."); return false; }
      if (referenceImages.length >= 4) { toast.error("You can add up to 4 reference images."); return false; }
      markVisualsStale();
      setReferenceImages((previous) => [...previous, { key: asset.id, assetId: asset.id, url: asset.url, previewUrl: asset.url, name: asset.prompt?.slice(0, 48) || "Reference", uploading: false }]);
      return true;
    }} />
    </div>
  );
}

/** Edit the active platform/version — only shown after generate. */
function CaptionEditor({
  platform,
  caption,
  hashtags,
  platformHashtags,
  includeHashtags,
  firstComment,
  onFirstCommentChange,
  onHashtagsChange,
  saving,
  onCaptionChange,
  onSaveDraft,
}: {
  platform: SocialPlatform;
  caption: string;
  hashtags: string[];
  platformHashtags: string[];
  includeHashtags: boolean;
  firstComment: string;
  onFirstCommentChange: (text: string) => void;
  onHashtagsChange: (tags: string[]) => void;
  saving: boolean;
  onCaptionChange: (text: string) => void;
  onSaveDraft: () => void;
}) {
  const limit = PLATFORM_CHAR_LIMITS[platform];
  const count = Array.from(formatPostBody(caption, hashtags)).length;
  const over = count > limit;
  const pct = Math.min(100, (count / limit) * 100);

  const copyAll = () => {
    void navigator.clipboard.writeText(formatPostBody(caption, hashtags));
    toast.success("Copied");
  };

  return (
    <div className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">{PLATFORM_LABELS[platform]}</p>
        <span id="studio-caption-count" aria-live="polite" className={cn("text-[11px] text-muted-foreground", over && "font-medium text-destructive")}>
          {count} / {limit}
        </span>
      </div>

      <div>
        <Textarea
          aria-label={`${PLATFORM_LABELS[platform]} caption`}
          disabled={saving}
          aria-invalid={over}
          aria-describedby="studio-caption-count"
          value={caption}
          onChange={(e) => onCaptionChange(e.target.value)}
          rows={12}
          className="resize-none text-sm"
          placeholder={`Write your ${PLATFORM_LABELS[platform]} post…`}
        />
        <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
          <div
            className={cn(
              "h-full rounded-full transition-all",
              over ? "bg-destructive" : pct > 85 ? "bg-amber-500" : "bg-primary",
            )}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {includeHashtags ? (
        <TagInput
          id="studio-platform-tags"
          compact
          label={`${PLATFORM_LABELS[platform]} hashtags`}
          value={normalizeStudioHashtags(platformHashtags)}
          disabled={saving}
          onChange={onHashtagsChange}
        />
      ) : null}

      {platform !== "x" && (
        <details open={Boolean(firstComment)} className="space-y-2">
          <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">
            {firstComment ? "First comment" : "Add an optional first comment"}
          </summary>
          <Label htmlFor="studio-comment">First comment</Label>
          <Textarea
            id="studio-comment"
            value={firstComment}
            disabled={saving}
            rows={3}
            onChange={(event) => onFirstCommentChange(event.target.value)}
          />
          {platform === "linkedin" ? (
            <p className="text-[11px] text-muted-foreground">LinkedIn · manual copy only. Copied manually after publish on LinkedIn.</p>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!firstComment}
            onClick={() => {
              void navigator.clipboard.writeText(firstComment);
              toast.success("First comment copied");
            }}
          >
            Copy first comment
          </Button>
        </details>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant="ghost" disabled={!caption} onClick={copyAll}>
          <Copy className="mr-1 h-3.5 w-3.5" /> Copy
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={saving || !caption}
          onClick={onSaveDraft}
        >
          <Save className="mr-1 h-3.5 w-3.5" /> Save this version
        </Button>
      </div>
    </div>
  );
}


/* --------------- Brand Tab --------------- */

const emptyBrand: BrandVoicePayload = {
  brandName: "",
  industry: "",
  tagline: "",
  targetAudience: "",
  tones: ["Professional"],
  wordsToUse: [],
  wordsToAvoid: [],
  ctaPhrases: [],
  sentenceLength: "medium",
  emojiUsage: "never",
  primaryLanguage: "en",
  systemPromptOverride: null,
  logoUrl: null,
  primaryColor: "",
  accentColor: "",
  visualStyle: "",
};

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

function BrandColorField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const valid = HEX_COLOR.test(value);
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={`${label} picker`}
          value={valid ? value : "#000000"}
          onChange={(e) => onChange(e.target.value)}
          className="h-9 w-10 shrink-0 cursor-pointer rounded-md border border-border bg-transparent p-0.5"
        />
        <Input
          id={id}
          value={value}
          maxLength={7}
          placeholder="#1E40AF"
          aria-invalid={Boolean(value && !valid)}
          aria-describedby={value && !valid ? `${id}-error` : undefined}
          onChange={(e) => {
            const next = e.target.value.trim();
            onChange(next && !next.startsWith("#") ? `#${next}` : next);
          }}
          className={cn("h-9 font-mono text-xs uppercase", value && !valid && "border-destructive")}
        />
      </div>
      {value && !valid ? <p id={`${id}-error`} className="text-xs text-destructive">Enter a six-digit hex color.</p> : null}
    </div>
  );
}

export function BrandTab({
  orgId,
  onSaved,
  brandVersion,
}: {
  orgId: string;
  onSaved?: () => void;
  brandVersion: number;
}) {
  const { logos, setLogos, loading: logosLoading, error: logosError, reload: reloadLogos } = useBrandLogos(orgId, brandVersion);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [form, setForm] = useState<BrandVoicePayload>(emptyBrand);
  const [description, setDescription] = useState("");
  const [products, setProducts] = useState("");
  const [website, setWebsite] = useState("");
  const [avoid, setAvoid] = useState("");
  const [cta, setCta] = useState("");
  const [snapshot, setSnapshot] = useState<{
    form: BrandVoicePayload; description: string; products: string; website: string; avoid: string; cta: string;
  } | null>(null);
  const [loadedOrg, setLoadedOrg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [preview, setPreview] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewDraft, setPreviewDraft] = useState("");
  const [extractingStyle, setExtractingStyle] = useState(false);
  const scopeRef = useRef({ orgId, active: true });
  const operationRef = useRef<symbol | null>(null);
  const loadRef = useRef(0);
  if (scopeRef.current.orgId !== orgId) {
    scopeRef.current.active = false;
    scopeRef.current = { orgId, active: true };
    operationRef.current = null;
  }
  const draft = { form, description, products, website, avoid, cta };
  const draftKey = JSON.stringify(draft);
  const dirty = snapshot !== null && draftKey !== JSON.stringify(snapshot);
  const invalidColors = Boolean(form.primaryColor && !HEX_COLOR.test(form.primaryColor)) || Boolean(form.accentColor && !HEX_COLOR.test(form.accentColor));

  const applyDraft = (next: NonNullable<typeof snapshot>) => {
    setForm(next.form);
    setDescription(next.description);
    setProducts(next.products);
    setWebsite(next.website);
    setAvoid(next.avoid);
    setCta(next.cta);
  };

  const patch = <K extends keyof BrandVoicePayload>(key: K, value: BrandVoicePayload[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const load = useCallback(async () => {
    const scope = scopeRef.current;
    const request = ++loadRef.current;
    const current = () => scope.active && scopeRef.current === scope && request === loadRef.current;
    setLoading(true);
    setError(null);
    setSaving(false);
    setRefreshing(false);
    setSaveError(null);
    setPreviewError(null);
    setPreview("");
    setSnapshot(null);
    if (!orgId) {
      setError("Choose a workspace to edit its brand profile.");
      setLoading(false);
      return;
    }
    try {
      const bv = await socialMediaApi.getBrandVoice(orgId);
      if (!current()) return;
      const override = bv.systemPromptOverride ?? "";
      const websiteMatch = override.match(/^Website: ([^\n]*)\n?/);
      const restOverride = websiteMatch ? override.slice(websiteMatch[0].length) : override;
      const nextForm: BrandVoicePayload = {
        brandName: bv.brandName,
        industry: bv.industry,
        tagline: bv.tagline,
        targetAudience: bv.targetAudience,
        tones: bv.tones?.length ? bv.tones : ["Professional"],
        wordsToUse: bv.wordsToUse,
        wordsToAvoid: bv.wordsToAvoid,
        ctaPhrases: bv.ctaPhrases,
        sentenceLength: bv.sentenceLength,
        emojiUsage: bv.emojiUsage ?? "never",
        primaryLanguage: bv.primaryLanguage,
        systemPromptOverride: restOverride || null,
        logoUrl: bv.logoUrl ?? null,
        primaryColor: bv.primaryColor ?? "",
        accentColor: bv.accentColor ?? "",
        visualStyle: bv.visualStyle ?? "",
        visualStylePreset: bv.visualStylePreset,
      };
      const next = {
        form: nextForm,
        description: bv.tagline || "",
        products: bv.wordsToUse.join(", "),
        website: websiteMatch?.[1]?.trim() ?? "",
        avoid: bv.wordsToAvoid.join(", "),
        cta: bv.ctaPhrases[0] ?? "",
      };
      applyDraft(next);
      setSnapshot(next);
      setLoadedOrg(orgId);
    } catch (err) {
      if (current()) setError(extractErrorMessage(err, "Failed to load brand profile"));
    } finally {
      if (current()) setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    const scope = scopeRef.current;
    scope.active = true;
    void load();
    return () => {
      scope.active = false;
      ++loadRef.current;
      operationRef.current = null;
    };
  }, [load]);

  const buildBrandPayload = (): BrandVoicePayload => {
    const keywords = products
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const site = website.trim();
    return {
      ...form,
      logoUrl: undefined,
      tagline: description,
      wordsToUse: keywords,
      wordsToAvoid: avoid.split(",").map((word) => word.trim()).filter(Boolean),
      ctaPhrases: [cta.trim(), ...form.ctaPhrases.slice(1)].filter(Boolean),
      primaryColor: HEX_COLOR.test(form.primaryColor ?? "") ? form.primaryColor : "",
      accentColor: HEX_COLOR.test(form.accentColor ?? "") ? form.accentColor : "",
      systemPromptOverride:
        [site ? `Website: ${site}` : "", form.systemPromptOverride ?? ""].filter(Boolean).join("\n") || null,
    };
  };

  const refreshPreview = async () => {
    if (!orgId || operationRef.current || loading || loadedOrg !== orgId || invalidColors) return;
    const scope = scopeRef.current;
    const operation = Symbol();
    operationRef.current = operation;
    const current = () => scope.active && scopeRef.current === scope && operationRef.current === operation;
    setRefreshing(true);
    setPreviewError(null);
    try {
      const result = await socialMediaApi.testBrandVoice(orgId, buildBrandPayload());
      if (!current()) return;
      setPreview(result.caption);
      setPreviewDraft(draftKey);
    } catch (err) {
      if (current()) setPreviewError(extractPlanError(err, "Could not refresh preview"));
    } finally {
      if (current()) {
        operationRef.current = null;
        setRefreshing(false);
      }
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || operationRef.current || loading || loadedOrg !== orgId || !dirty || invalidColors) return;
    const scope = scopeRef.current;
    const operation = Symbol();
    operationRef.current = operation;
    const current = () => scope.active && scopeRef.current === scope && operationRef.current === operation;
    setSaving(true);
    setSaveError(null);
    try {
      const payload = buildBrandPayload();
      await socialMediaApi.saveBrandVoice(orgId, payload);
      if (!current()) return;
      setSnapshot(draft);
      toast.success("Brand profile saved");
      onSaved?.();
    } catch (err) {
      if (current()) setSaveError(extractErrorMessage(err, "Failed to save brand profile"));
    } finally {
      if (current()) {
        operationRef.current = null;
        setSaving(false);
      }
    }
  };

  if (loading || (!error && loadedOrg !== orgId)) {
    return (
      <Card role="status" aria-label="Loading brand profile" className="shadow-soft">
        <CardContent className="space-y-3 py-8">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-10 animate-pulse rounded-lg bg-muted" />
          ))}
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Card className="shadow-soft">
        <CardContent className="py-10 text-center">
          <p role="alert" className="text-sm text-destructive">{error}</p>
          <Button className="mt-4" variant="outline" onClick={() => void load()}>
            Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  const tone = form.tones[0] || "Professional";

  const primary = HEX_COLOR.test(form.primaryColor ?? "") ? (form.primaryColor as string) : "";
  const accent = HEX_COLOR.test(form.accentColor ?? "") ? (form.accentColor as string) : "";

  return (
    <form
      className="min-w-0 space-y-6"
      onSubmit={(e) => void handleSave(e)}
    >
      <fieldset disabled={saving || refreshing} className="min-w-0 space-y-6">
      <Card className="shadow-soft">
        <CardHeader>
          <CardTitle className="text-base"><h2>Brand essentials</h2></CardTitle>
          <p className="text-sm text-muted-foreground">
            Tell us about your business once. Every post and image follows it.
          </p>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="brand-name">Business name</Label>
              <Input
                id="brand-name"
                value={form.brandName}
                onChange={(e) => patch("brandName", e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="brand-industry">Industry</Label>
              <Input
                id="brand-industry"
                value={form.industry}
                placeholder="e.g. Dental clinic"
                onChange={(e) => patch("industry", e.target.value)}
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="brand-description">What you do</Label>
                <span className="text-[11px] text-muted-foreground">{description.length}/255</span>
              </div>
              <Textarea
                id="brand-description"
                rows={3}
                value={description}
                maxLength={255}
                placeholder="One or two sentences about your products or services"
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="brand-audience">Who you serve</Label>
              <Input
                id="brand-audience"
                value={form.targetAudience}
                placeholder="e.g. Busy parents in Bangalore"
                onChange={(e) => patch("targetAudience", e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="brand-website">Website</Label>
              <Input
                id="brand-website"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="https://"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="brand-cta">Default call to action</Label>
              <Input
                id="brand-cta"
                value={cta}
                onChange={(e) => setCta(e.target.value)}
                placeholder="Book a free consultation"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="shadow-soft">
        <CardHeader>
          <CardTitle className="text-base"><h2>Voice preferences</h2></CardTitle>
          <p className="text-sm text-muted-foreground">Choose how your brand sounds. Fine-tune only what you need.</p>
        </CardHeader>
        <CardContent className="space-y-6">
          <div>
            <div className="space-y-2 md:col-span-2">
              <Label>Brand tone</Label>
              <SegmentedControl
                ariaLabel="Brand tone"
                value={tone}
                options={TONES}
                onChange={(v) => patch("tones", [v])}
              />
            </div>
          </div>

          <div className="rounded-xl border border-border">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              aria-expanded={showAdvanced}
              aria-controls="brand-advanced"
              className="flex w-full items-center justify-between gap-2 px-4 py-3 text-sm font-medium"
            >
              <span className="flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-muted-foreground" />
                Fine-tune
                <span className="text-xs font-normal text-muted-foreground">Keywords, style and words to avoid</span>
              </span>
              <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition", showAdvanced && "rotate-180")} />
            </button>
            {showAdvanced && (
              <div id="brand-advanced" className="grid grid-cols-1 gap-4 border-t border-border p-4 md:grid-cols-2">
                <div className="space-y-2 md:col-span-2">
                  <Label htmlFor="brand-products">Products and keywords</Label>
                  <Input
                    id="brand-products"
                    value={products}
                    onChange={(e) => setProducts(e.target.value)}
                    placeholder="Comma-separated"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="brand-sentence-length">Sentence length</Label>
                  <Select
                    value={form.sentenceLength}
                    onValueChange={(v) => patch("sentenceLength", v as SentenceLength)}
                  >
                    <SelectTrigger id="brand-sentence-length">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="short">Short</SelectItem>
                      <SelectItem value="medium">Medium</SelectItem>
                      <SelectItem value="long">Long</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="brand-emoji-usage">Emoji usage</Label>
                  <Select
                    value={form.emojiUsage}
                    onValueChange={(v) => patch("emojiUsage", v as EmojiUsage)}
                  >
                    <SelectTrigger id="brand-emoji-usage">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="never">Never</SelectItem>
                      <SelectItem value="sometimes">Sometimes</SelectItem>
                      <SelectItem value="often">Often</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2 md:col-span-2">
                  <Label htmlFor="brand-avoid">Words or topics to avoid</Label>
                  <Input
                    id="brand-avoid"
                    value={avoid}
                    placeholder="Comma-separated"
                    onChange={(e) => setAvoid(e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="space-y-6">
        <Card className="shadow-soft">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <Palette className="h-4 w-4 text-primary" />
              <CardTitle className="text-base"><h2>Visual identity</h2></CardTitle>
            </div>
            <p className="text-xs text-muted-foreground">
              Logos and colors used on your images. Logo changes save immediately; colors save with your profile.
            </p>
          </CardHeader>
          <CardContent className="grid min-w-0 gap-8 lg:grid-cols-2">
            <div className="min-w-0 space-y-3">
            <h3 className="text-sm font-medium">Logo library</h3>
            <BrandLogoLibrary
              key={orgId}
              disabled={saving || refreshing}
              error={logosError}
              onRetry={() => void reloadLogos()}
              orgId={orgId}
              logos={logos}
              loading={logosLoading}
              onLogosChange={(next) => {
                setLogos(next);
                onSaved?.();
              }}
            />
            </div>
            <div className="min-w-0 space-y-4">
            <h3 className="text-sm font-medium">Brand colors</h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <BrandColorField
                id="brand-primary"
                label="Primary"
                value={form.primaryColor ?? ""}
                onChange={(v) => patch("primaryColor", v)}
              />
              <BrandColorField
                id="brand-accent"
                label="Accent"
                value={form.accentColor ?? ""}
                onChange={(v) => patch("accentColor", v)}
              />
            </div>
            <div className="overflow-hidden rounded-lg border border-border">
              <div
                className="flex h-20 flex-col justify-end gap-1.5 bg-muted p-3"
                style={primary ? { backgroundColor: primary } : undefined}
              >
                <span
                  className="h-1 w-8 rounded-full bg-primary"
                  style={accent ? { backgroundColor: accent } : undefined}
                />
                <span className="text-xs font-semibold text-white drop-shadow">
                  {form.brandName || "Your headline"}
                </span>
              </div>
              <p className="bg-card px-3 py-1.5 text-[10px] text-muted-foreground">
                {primary || accent ? "Color swatch · not a generated image" : "No colors set. A palette is picked for each image."}
              </p>
            </div>
            <VisualStylePresetPicker
              value={form.visualStylePreset ?? DEFAULT_VISUAL_STYLE_PRESET}
              recommended={form.visualStylePreset ?? DEFAULT_VISUAL_STYLE_PRESET}
              disabled={saving || refreshing}
              onChange={(next) => patch("visualStylePreset", next)}
            />
            <div className="space-y-1.5">
              <Label htmlFor="brand-visual-style" className="text-xs">Image style</Label>
              <p className="text-[11px] text-muted-foreground">Optional notes added on top of the selected visual template.</p>
              <Textarea id="brand-visual-style" value={form.visualStyle ?? ""} maxLength={600} rows={3} placeholder="e.g. warm natural-light photography, earthy tones, calm uncluttered scenes" onChange={(event) => patch("visualStyle", event.target.value)} />
              <Label htmlFor="brand-visual-style-upload" className="inline-flex cursor-pointer text-xs text-primary underline-offset-2 hover:underline">{extractingStyle ? "Reading image..." : "Describe style from an example image"}</Label>
              <input id="brand-visual-style-upload" type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={extractingStyle || !orgId} onChange={async (event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file || !orgId) return;
                setExtractingStyle(true);
                try {
                  const style = await socialMediaApi.extractVisualStyle(orgId, file);
                  if (scopeRef.current.active) patch("visualStyle", style.slice(0, 600));
                } catch (err) {
                  toast.error(extractErrorMessage(err, "Could not read the image style"));
                } finally {
                  setExtractingStyle(false);
                }
              }} />
            </div>
            </div>
          </CardContent>
        </Card>

        <div className="rounded-xl border border-success/30 bg-success/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-success text-success-foreground">
                <Mic2 className="h-3.5 w-3.5" />
              </span>
              <h2 className="text-sm font-semibold">Voice preview</h2>
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => void refreshPreview()}
              disabled={saving || refreshing || invalidColors}
            >
              <RefreshCcw className={cn("mr-1.5 h-3.5 w-3.5", refreshing && "animate-spin")} />
              {refreshing ? "Generating preview…" : previewError ? "Retry preview" : preview ? "Regenerate preview" : "Generate preview"}
            </Button>
          </div>
          <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-foreground">
            {preview || "Generate a sample caption using your current profile. This does not save your changes."}
          </p>
          {preview && <p className="mt-2 text-xs text-muted-foreground">{previewDraft === draftKey ? "AI-generated from the profile above." : "Profile changed since this preview. Regenerate to use your latest edits."}</p>}
          {previewError && <p role="alert" className="mt-3 text-sm text-destructive">{previewError}</p>}
        </div>
      </div>
      </fieldset>

        <div className="mobile-action-bar space-y-2 rounded-xl border border-border bg-card p-3 sm:space-y-3 sm:p-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <p role="status" className="text-xs text-muted-foreground sm:text-sm">{saving ? "Saving your profile…" : dirty ? "You have unsaved changes." : "All profile changes saved."}</p>
          <div className="grid grid-cols-2 gap-2 [&>button]:min-h-11 [&>button]:px-2 [&>button]:text-xs sm:flex sm:flex-wrap sm:gap-3 sm:[&>button]:px-4 sm:[&>button]:text-sm">
          <Button type="button" variant="outline" disabled={!dirty || saving || refreshing} onClick={() => {
            if (operationRef.current || !snapshot) return;
            applyDraft(snapshot);
            setSaveError(null);
          }}>Reset to saved</Button>
          <Button type="submit" disabled={!dirty || saving || refreshing || !orgId || invalidColors}>
            {saving ? (
              <RefreshCcw className="mr-1.5 hidden h-4 w-4 animate-spin sm:block" />
            ) : (
              <Save className="mr-1.5 hidden h-4 w-4 sm:block" />
            )}
            Save brand profile
          </Button>
          </div>
          </div>
          {saveError && <p role="alert" className="text-sm text-destructive">{saveError} Your changes are still here. Try saving again.</p>}
          <p className="hidden text-xs text-muted-foreground sm:block">
            Every post and image you create uses this profile.
          </p>
        </div>
    </form>
  );
}

/* --------------- Media Tab --------------- */

function MediaTab({
  orgId,
  active,
  onUseInGenerate,
}: {
  orgId: string;
  active: boolean;
  onUseInGenerate: (asset: MediaAsset) => void;
}) {
  const user = useAppSelector(selectUser);
  const plan = String(user?.plan ?? "starter").toLowerCase();
  const canGenerateVideo = plan === "growth" || plan === "enterprise";

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | MediaAssetType>("all");
  const [sourceFilter, setSourceFilter] = useState<"all" | "ai_generated" | "uploaded">("all");
  const [items, setItems] = useState<MediaAsset[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [stats, setStats] = useState({ images: 0, videos: 0, totalBytes: 0 });
  const [loading, setLoading] = useState(true);
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [videoOpen, setVideoOpen] = useState(false);
  const [videoPrompt, setVideoPrompt] = useState("");
  const [videoSeconds, setVideoSeconds] = useState<"4" | "8" | "12">("4");
  const [videoSize, setVideoSize] = useState<"1280x720" | "720x1280">("1280x720");
  const [videoLoading, setVideoLoading] = useState(false);
  const requestSeqRef = useRef(0);

  const load = useCallback(async () => {
    if (!orgId) return;
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const data = await socialMediaApi.listMediaAssets(orgId, {
        mediaType: filter === "all" ? undefined : filter,
        source: sourceFilter === "all" ? undefined : sourceFilter,
        search: query.trim() || undefined,
        page,
        pageSize: 24,
      });
      if (seq !== requestSeqRef.current) return;
      setItems(data.items);
      setTotal(data.total);
      setTotalPages(data.totalPages);
      if (page > Math.max(1, data.totalPages)) setPage(Math.max(1, data.totalPages));
      if (data.stats) setStats(data.stats);
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      setError(extractErrorMessage(err, "Failed to load media"));
    } finally {
      if (seq === requestSeqRef.current) setLoading(false);
    }
  }, [orgId, filter, sourceFilter, query, page]);

  useEffect(() => {
    if (!active) return;
    const handle = window.setTimeout(() => void load(), query.trim() ? 250 : 0);
    return () => {
      window.clearTimeout(handle);
      requestSeqRef.current += 1;
    };
  }, [load, active, query]);

  const handleDelete = async (asset: MediaAsset) => {
    if (!orgId) return;
    setItems((prev) => prev.filter((m) => m.id !== asset.id));
    try {
      await socialMediaApi.deleteMediaAsset(orgId, asset.id);
      toast.success("Deleted");
    } catch (err) {
      toast.error(extractErrorMessage(err, "Delete failed"));
    }
    void load();
  };

  const handleGenerateVideo = async () => {
    if (!orgId) return;
    if (!canGenerateVideo) {
      toast.error("Video generation requires Pro or Growth plan");
      return;
    }
    if (!videoPrompt.trim()) {
      toast.error("Enter a video prompt");
      return;
    }
    setVideoLoading(true);
    try {
      await socialMediaApi.generateVideo(orgId, {
        prompt: videoPrompt.trim(),
        size: videoSize,
        seconds: videoSeconds,
        mode: "create",
      });
      toast.success("Video generated and saved to library");
      setVideoOpen(false);
      setVideoPrompt("");
      void load();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Video generation failed"));
    } finally {
      setVideoLoading(false);
    }
  };

  const imageCount = stats.images;
  const videoCount = stats.videos;
  const usedBytes = stats.totalBytes;

  return (
    <Card className="min-w-0 shadow-soft" aria-busy={loading}>
      <CardHeader className="flex-col gap-4 space-y-0 md:flex-row md:items-center md:justify-between">
        <div>
          <CardTitle className="text-base"><h2>Your creative library</h2></CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            {loading && items.length === 0
              ? "Loading…"
              : `${imageCount} images · ${videoCount} videos · ${total} ${filter === "all" && sourceFilter === "all" && !query.trim() ? "total" : "matching"}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => { setQuery(e.target.value); setPage(1); }}
              aria-label="Search assets"
              placeholder="Search assets"
              className="h-9 w-56 pl-9"
            />
          </div>
          <div className="flex rounded-lg border border-border p-0.5">
            {(["all", "image", "video"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => { setFilter(f); setPage(1); }}
                aria-pressed={filter === f}
                className={cn(
                  "rounded-md px-3 py-1 text-xs font-medium capitalize transition",
                  filter === f
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted",
                )}
              >
                {f}
              </button>
            ))}
          </div>
          <div className="flex rounded-lg border border-border p-0.5">
            {([
              ["all", "Any source"],
              ["ai_generated", "AI"],
              ["uploaded", "Uploaded"],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => { setSourceFilter(value); setPage(1); }}
                aria-pressed={sourceFilter === value}
                className={cn(
                  "rounded-md px-3 py-1 text-xs font-medium transition",
                  sourceFilter === value
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <Button
            disabled={!orgId}
            onClick={() => setMediaPickerOpen(true)}
          >
            <Upload className="mr-1.5 h-4 w-4" />
            Upload / paste / stock
          </Button>
          <Tooltip>
            <TooltipTrigger asChild>
              <span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!orgId || videoLoading}
                  onClick={() => {
                    if (!canGenerateVideo) {
                      toast.error(
                        `Video AI is available on Pro / Growth (current: ${planDisplayName(plan)})`,
                      );
                      return;
                    }
                    setVideoOpen(true);
                  }}
                >
                  <Film className="mr-1.5 h-4 w-4" />
                  Generate video
                  {!canGenerateVideo ? <Lock className="ml-1.5 h-3 w-3" /> : null}
                </Button>
              </span>
            </TooltipTrigger>
            {!canGenerateVideo ? (
              <TooltipContent>Upgrade to Pro to generate AI video</TooltipContent>
            ) : null}
          </Tooltip>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <Dialog open={videoOpen} onOpenChange={setVideoOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Generate AI video</DialogTitle>
              <DialogDescription>
                Creates a short clip and saves it to your media library.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label htmlFor="video-prompt">Prompt</Label>
                <Textarea
                  id="video-prompt"
                  rows={4}
                  placeholder="e.g. Slow pan across a modern product on a marble desk, soft daylight…"
                  value={videoPrompt}
                  onChange={(e) => setVideoPrompt(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label>Duration</Label>
                  <Select
                    value={videoSeconds}
                    onValueChange={(v) => setVideoSeconds(v as "4" | "8" | "12")}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="4">4 seconds</SelectItem>
                      <SelectItem value="8">8 seconds</SelectItem>
                      <SelectItem value="12">12 seconds</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Aspect</Label>
                  <Select
                    value={videoSize}
                    onValueChange={(v) => setVideoSize(v as "1280x720" | "720x1280")}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1280x720">Landscape 16:9</SelectItem>
                      <SelectItem value="720x1280">Portrait 9:16</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setVideoOpen(false)} disabled={videoLoading}>
                Cancel
              </Button>
              <Button onClick={() => void handleGenerateVideo()} disabled={videoLoading}>
                {videoLoading ? (
                  <>
                    <RefreshCcw className="mr-1.5 h-4 w-4 animate-spin" /> Generating…
                  </>
                ) : (
                  <>
                    <ProductGenerateIcon className="mr-1.5 h-4 w-4" /> Generate
                  </>
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <div aria-label="Library summary" className="grid grid-cols-3 gap-3 rounded-xl border border-border bg-muted/30 p-4">
          {[{ label: "Images", value: imageCount.toLocaleString() }, { label: "Videos", value: videoCount.toLocaleString() }, { label: "Storage used", value: formatBytes(usedBytes) }].map(({ label, value }) => <div key={label}><p className="text-lg font-semibold tabular-nums">{loading && !items.length ? "—" : value}</p><p className="mt-1 text-xs text-muted-foreground">{label}</p></div>)}
        </div>

        {loading && items.length === 0 ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="aspect-square animate-pulse rounded-xl bg-muted" />
            ))}
          </div>
        ) : error ? (
          <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-6 text-center text-sm text-destructive">
            {error}
            <div className="mt-3">
              <Button size="sm" variant="outline" onClick={() => void load()}>
                Retry
              </Button>
            </div>
          </div>
        ) : items.length === 0 ? (
          <StudioEmptyState
            icon={ImageIcon}
            title="No assets found"
            body="Upload an image/video, generate an image in AI Generate, or create a video here."
          />
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {items.map((m) => (
              <div key={m.id} className="group overflow-hidden rounded-xl border border-border">
                <div className="relative flex aspect-square items-center justify-center bg-muted">
                  {m.mediaType === "video" ? (
                    <>
                      <video
                        src={m.url}
                        muted
                        playsInline
                        preload="metadata"
                        className="h-full w-full object-cover"
                      />
                      <Play className="pointer-events-none absolute h-8 w-8 text-white/90 drop-shadow" />
                    </>
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={m.url}
                      alt={m.prompt ?? "Asset"}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                  )}
                  <span
                    className={cn(
                      "pointer-events-none absolute left-2 top-2 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                      m.source === "ai_generated"
                        ? "bg-primary text-primary-foreground"
                        : "bg-background/90 text-foreground",
                    )}
                  >
                    {m.source === "ai_generated" ? "AI" : "Upload"}
                  </span>
                  <div className="absolute inset-x-0 bottom-0 flex flex-col items-center justify-end gap-1.5 bg-gradient-to-t from-black/70 to-transparent p-2 transition focus-within:opacity-100 md:inset-0 md:justify-center md:bg-black/60 md:opacity-0 md:group-hover:opacity-100">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="w-full text-[11px]"
                      onClick={() => onUseInGenerate(m)}
                    >
                      <ProductGenerateIcon className="mr-1 h-3 w-3" /> Use in AI Generate
                    </Button>
                    <div className="flex gap-1.5">
                      <Button
                        size="icon"
                        variant="secondary"
                        className="h-7 w-7"
                        asChild
                      >
                        <a href={m.url} target="_blank" rel="noreferrer" aria-label="Open">
                          <Film className="h-3 w-3" />
                        </a>
                      </Button>
                      <Button
                        size="icon"
                        variant="secondary"
                        className="h-7 w-7"
                        asChild
                      >
                        <a href={m.url} download aria-label="Download">
                          <Download className="h-3 w-3" />
                        </a>
                      </Button>
                      <Button
                        size="icon"
                        variant="destructive"
                        className="h-7 w-7"
                        onClick={() => void handleDelete(m)}
                        aria-label="Delete"
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                </div>
                <div className="p-2.5">
                  <p className="truncate text-xs font-medium">
                    {m.prompt?.slice(0, 40) || m.mimeType || m.id.slice(0, 8)}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    {formatBytes(m.fileSizeBytes)} · {m.mediaType === "video" ? "Video" : "Image"}
                  </p>
                  <MediaAttribution provenance={m.provenance} />
                </div>
              </div>
            ))}
          </div>
        )}
        {totalPages > 1 && <nav aria-label="Media pagination" className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4"><p aria-live="polite" className="text-xs text-muted-foreground">Page {page} of {totalPages} · {total} assets</p><div className="flex gap-2"><Button size="sm" variant="outline" disabled={loading || page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</Button><Button size="sm" variant="outline" disabled={loading || page >= totalPages} onClick={() => setPage((value) => value + 1)}>Next</Button></div></nav>}
        <MediaPicker workspaceId={orgId} open={mediaPickerOpen && active} onOpenChange={setMediaPickerOpen} contextKey="studio-library" onSelect={async () => { if (page === 1) await load(); else setPage(1); return true; }} />
      </CardContent>
    </Card>
  );
}

/* --------------- Page shell --------------- */

export default function AIStudioPage({
  initialTab = "generate",
}: {
  initialTab?: AIStudioTab;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const studioRouter = useRef(router);
  studioRouter.current = router;
  const user = useAppSelector(selectUser);
  const orgId = user?.workspaceId ?? "";
  const tabParam = searchParams.get("tab");
  const requestedTab: AIStudioTab = tabParam === "generate" || tabParam === "planner" || tabParam === "brand" || tabParam === "media" ? tabParam : initialTab;
  const [tab, setTab] = useState<AIStudioTab>(requestedTab === "planner" ? "generate" : requestedTab);
  const [visited, setVisited] = useState<Set<AIStudioTab>>(() => new Set([requestedTab === "planner" ? "generate" : requestedTab]));
  const [prefillMedia, setPrefillMedia] = useState<PrefillMedia>(null);
  const sectionNavigation = useRef<HTMLDivElement>(null);

  const draftId = searchParams.get("draftId");
  const templateId = searchParams.get("templateId");
  const assetId = searchParams.get("assetId");
  const scheduleAtParam = searchParams.get("scheduleAt");

  const changeTab = useCallback((next: AIStudioTab) => {
    setTab(next);
    setVisited((prev) => (prev.has(next) ? prev : new Set(prev).add(next)));
  }, []);

  const navigateTab = useCallback((next: AIStudioTab) => {
    if (next === "planner") { router.push("/dashboard/content-studio/planner"); return; }
    changeTab(next);
    const navigation = sectionNavigation.current;
    if (navigation && navigation.getBoundingClientRect().top < 64) {
      navigation.scrollIntoView({ behavior: "instant", block: "start" });
    }
  }, [changeTab, router]);

  const clearPrefillMedia = useCallback(() => setPrefillMedia(null), []);
  const [brandVersion, setBrandVersion] = useState(0);
  const bumpBrandVersion = useCallback(() => setBrandVersion((v) => v + 1), []);
  const openBrand = useCallback(() => navigateTab("brand"), [navigateTab]);

  useEffect(() => {
    if (requestedTab === "planner") {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("tab");
      studioRouter.current.replace(`/dashboard/content-studio/planner${params.size ? `?${params}` : ""}`);
      return;
    }
    changeTab(requestedTab);
  }, [requestedTab, changeTab, searchParams]);

  return (
    <TooltipProvider key={orgId} delayDuration={200}>
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <PageHeader
            icon={ProductAIStudioIcon}
            title="AI Studio"
            description="From your first idea to a ready-to-publish post. Your voice, every time."
          />
          <Link
            href="/dashboard/content-studio/ai-image-activity"
            className="inline-flex h-10 shrink-0 items-center justify-center rounded-lg border border-border bg-card px-4 text-sm font-medium shadow-sm hover:bg-muted/50"
          >
            Image AI usage & prompts
          </Link>
        </div>

        {!orgId && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
            Sign in with a workspace to use AI Studio.
          </div>
        )}

        <Tabs
          value={tab}
          onValueChange={(v) => navigateTab(v as AIStudioTab)}
          className="space-y-6"
        >
          <TabsList ref={sectionNavigation} aria-label="Studio sections" className="grid h-auto w-full scroll-mt-[calc(var(--app-header-height)+1rem)] grid-cols-2 gap-1 rounded-xl border border-border bg-muted/30 p-1 sm:grid-cols-4">
            {STUDIO_TABS.map(({ value, label, description, icon: Icon }) => <TabsTrigger key={value} value={value} title={description} className="h-10 min-w-0 gap-2 whitespace-normal rounded-lg px-2 text-xs data-[state=active]:bg-card data-[state=active]:shadow-soft sm:text-sm"><Icon className="h-4 w-4 shrink-0" /><span>{label}</span></TabsTrigger>)}
          </TabsList>

          <TabsContent value="generate" forceMount className="data-[state=inactive]:hidden">
            {visited.has("generate") && (
              <GenerateTab
                key={JSON.stringify([user?.id, orgId])}
                orgId={orgId}
                prefillMedia={prefillMedia?.workspaceId === orgId ? prefillMedia : null}
                onClearMedia={clearPrefillMedia}
                onSetPrefillMedia={setPrefillMedia}
                draftId={draftId}
                templateId={templateId}
                assetId={assetId}
                scheduleAtParam={scheduleAtParam}
                onOpenBrand={openBrand}
                brandVersion={brandVersion}
                onBrandChanged={bumpBrandVersion}
              />
            )}
          </TabsContent>
          <TabsContent value="brand" forceMount className="data-[state=inactive]:hidden">
            {visited.has("brand") && <BrandTab orgId={orgId} onSaved={bumpBrandVersion} brandVersion={brandVersion} />}
          </TabsContent>
          <TabsContent value="media" forceMount className="data-[state=inactive]:hidden">
            {visited.has("media") && (
              <MediaTab
                orgId={orgId}
                active={tab === "media"}
                onUseInGenerate={(asset) => {
                  setPrefillMedia(prefillFromAsset(asset, orgId));
                  navigateTab("generate");
                  toast.success("Media attached. Continue in Create.");
                }}
              />
            )}
          </TabsContent>
        </Tabs>
      </div>
    </TooltipProvider>
  );
}
