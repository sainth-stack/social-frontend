import type { ImageConcept } from "@/types/social-media.types";
import type { VisualStylePresetId } from "@/data/visual-style-presets";

export type StudioImageTypeId = "photo" | "illustration" | "quote" | "product" | "people" | "campaign";

export type StudioImageType = {
  id: StudioImageTypeId;
  label: string;
  hint: string;
  conceptType: ImageConcept["conceptType"];
  medium: string;
  composition: string;
  lighting: string;
  mood: string;
  avoid: string[];
};

const AVOID_LIMIT = 8;

const GENERIC_AVOID = [
  "symbolic props",
  "ink bottle",
  "chess pieces",
  "lightbulb",
  "rocket",
];

const PHYSICAL_PRODUCT_RE = /\b(bottle|packaging|skincare|shoes?|apparel|gadget|hardware|furniture|cosmetic|candle|bag|watch|collection|jewellery|jewelry)\b/i;
const DIGITAL_OFFERING_RE = /\b(app|apps|software|saas|platform|dashboard|content|linkedin|social media|workspace|ai|tool|service|agency|coach|consulting|marketing|martech)\b/i;
const ABSTRACT_PROMPT_RE = /\b(matches this post|create post on|generate post on|actual situation this post|symbolic still-life|chess pieces|ink bottles?|founder working at a sunlit oak desk|richly detailed documentary photograph of a founder)\b/i;

export type StudioBrandHint = { brandName?: string; industry?: string; tagline?: string; hasProductPhoto?: boolean };

export function isDigitalOffering(text: string): boolean {
  return DIGITAL_OFFERING_RE.test(text);
}

export function isWeakImagePrompt(prompt: string): boolean {
  return ABSTRACT_PROMPT_RE.test(prompt) || prompt.trim().length < 24;
}

/** True when the image prompt already names a concrete photographable scene. */
const CONCRETE_SCENE_RE =
  /\b(collaborat\w*|conference table|office table|taking notes|pointing at|wide[- ]angle|eye level|natural (?:window )?light|two professionals|two people|open laptops?|modern office|photograph|documentary|overhead|close-?up|no text or logos)\b/i;

export function isConcreteScenePrompt(prompt: string): boolean {
  const text = prompt.trim();
  return text.length >= 48 && CONCRETE_SCENE_RE.test(text) && !isWeakImagePrompt(text);
}

/** Matches generic stock-photo clichés to avoid for SaaS brands (founder selfies, etc.). */
const GENERIC_STOCK_RE = /\b(founder|speaking into a microphone|mid-30s|man in (a )?suit|businessm[ae]n|stock photo)\b/i;

/**
 * Pick the best concept from an AI response.
 * - For SaaS/digital brands: avoid generic stock clichés (founder, man-in-suit, etc.)
 *   but ALLOW professional collaboration scenes (men + women at a table is fine for campaign ads).
 * - allowPeople: when the brief is about attracting/growing business, people are the right choice.
 */
export function pickImageConcept(
  concepts: ImageConcept[],
  digitalSaaS = false,
  allowPeople = false,
): ImageConcept | null {
  if (!concepts.length) return null;

  // For SaaS without explicit people permission: skip obvious generic stock clichés
  const pool = digitalSaaS && !allowPeople
    ? concepts.filter((c) => !GENERIC_STOCK_RE.test(c.subject))
    : concepts;

  if (!pool.length) return concepts[0]; // fall back to anything

  // Prefer a collaboration/people concept when explicitly allowed
  if (allowPeople) {
    const people = pool.find((c) => c.conceptType === "people");
    if (people) return people;
  }

  // Otherwise prefer place → product → anything
  const place = pool.find((c) => c.conceptType === "place" && !GENERIC_STOCK_RE.test(c.subject));
  const product = pool.find((c) => c.conceptType === "product" && !GENERIC_STOCK_RE.test(c.subject));
  const any = pool.find((c) => !GENERIC_STOCK_RE.test(c.subject));
  return any || place || product || pool[0];
}

/** Pattern that detects attract/B2B campaign framing (same logic as backend _is_attract_campaign). */
const ATTRACT_CAMPAIGN_RE = /\b(attract|grow|pipeline|audience|right business|right clients?|partners?|leads?|inbound|b2b|expertise|authority|credibility|thought leader)\b/i;

export function isAttractCampaign(text: string): boolean {
  return ATTRACT_CAMPAIGN_RE.test(text);
}

/** Scene text is sent as-is; the backend does not rewrite subjects. */
export function sanitizeScenePrompt(prompt: string, _digitalSaaS = false, _allowPeople = false): string {
  return prompt.trim();
}

function cappedAvoid(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of tags) {
    const key = tag.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(tag.trim());
    if (out.length === AVOID_LIMIT) break;
  }
  return out;
}

export const STUDIO_IMAGE_TYPES: StudioImageType[] = [
  {
    id: "photo",
    label: "Photo",
    hint: "Real scene from the post",
    conceptType: "place",
    medium: "natural documentary photography, true-to-life colour, 50mm lens, real environment",
    composition: "clear subject in a real setting, open space for a social crop",
    lighting: "soft natural daylight",
    mood: "credible and specific",
    avoid: GENERIC_AVOID,
  },
  {
    id: "illustration",
    label: "Illustration",
    hint: "Clean graphic of the idea",
    conceptType: "educational",
    medium: "clean editorial illustration, flat shapes, generous negative space, no text in the artwork",
    composition: "one clear visual metaphor, centred subject",
    lighting: "even, simple lighting",
    mood: "clear and useful",
    avoid: ["photorealistic people", "charts", "graphs", ...GENERIC_AVOID],
  },
  {
    id: "quote",
    label: "Quote card",
    hint: "Calm background for the line",
    conceptType: "quote",
    medium: "atmospheric fine-art photograph, soft texture, calm low-detail centre, no text in the artwork",
    composition: "open centre with depth around the edges",
    lighting: "soft directional light",
    mood: "calm and focused",
    avoid: ["letters", "words", "typography", ...GENERIC_AVOID],
  },
  {
    id: "product",
    label: "Product",
    hint: "The thing you sell, as hero",
    conceptType: "product",
    medium: "premium lifestyle photography of the offering in use, natural daylight, real workspace",
    composition: "the actual offering in a real workspace, open space for a social crop",
    lighting: "soft natural daylight",
    mood: "desirable and premium",
    avoid: ["generic black gadget", "blank anonymous device", "unrelated product box", ...GENERIC_AVOID],
  },
  {
    id: "people",
    label: "People",
    hint: "A real workplace moment",
    conceptType: "people",
    medium: "candid documentary photography, natural window light, authentic workplace, shallow depth of field",
    composition: "people in the real setting the post describes",
    lighting: "natural window light",
    mood: "human and approachable",
    avoid: ["staged stock smile", "forced handshake", ...GENERIC_AVOID],
  },
  {
    id: "campaign",
    label: "Campaign",
    hint: "Headline, CTA and brand image — ready to publish",
    conceptType: "place",
    medium: "premium lifestyle photography, natural window light, true-to-life colour, 50mm lens",
    composition: "subject and laptop filling the frame, focal point centred-right, background behind the subject",
    lighting: "soft natural daylight from a window",
    mood: "premium and inviting",
    avoid: ["letters", "words", "typography", "readable screen", ...GENERIC_AVOID],
  },
];

const TYPE_BY_ID = Object.fromEntries(STUDIO_IMAGE_TYPES.map((item) => [item.id, item])) as Record<StudioImageTypeId, StudioImageType>;

export function studioImageType(id: string | null | undefined): StudioImageType {
  return (id && TYPE_BY_ID[id as StudioImageTypeId]) || STUDIO_IMAGE_TYPES[0];
}

function scoreImageType(type: StudioImageType, text: string, contentType: string): number {
  const haystack = `${contentType} ${text}`.toLowerCase();
  switch (type.id) {
    case "product":
      return /\b(product|launch|collection|sale|discount|% off|offer|new feature|restock|shop|buy)\b/.test(haystack) || contentType === "Promotional" ? 6 : 0;
    case "illustration":
      return /\b(how to|tips?|guide|steps?|checklist|mistakes|framework|explained|lesson)\b/.test(haystack) || contentType === "Educational" ? 5 : 1;
    case "quote":
      return /\b(quote|motivation|mindset|once said)\b/.test(haystack) ? 5 : 0;
    case "people":
      return /\b(hiring|team|founder|customer|client|we'?re hiring|testimonial|coach)\b/.test(haystack) ? 5 : 1;
    case "campaign":
      if (/\b(book demo|promotional|campaign|cta|ad creative)\b/.test(haystack) || contentType === "Promotional") return 7;
      if (/\b(saas|b2b|startup|founder|linkedin|business|brand|service|platform|software|agency|consulting|marketing)\b/.test(haystack)) return 5;
      return 2;
    case "photo":
      return contentType === "Announcement" ? 4 : 3;
    default:
      return 0;
  }
}

export function suggestImageTypes(input: { brief?: string; caption?: string; contentType?: string }): StudioImageType[] {
  const text = `${input.brief ?? ""} ${input.caption ?? ""}`;
  const contentType = input.contentType ?? "Caption";
  return [...STUDIO_IMAGE_TYPES].sort((a, b) => scoreImageType(b, text, contentType) - scoreImageType(a, text, contentType) || a.label.localeCompare(b.label));
}

export function topicFromCopy(brief: string, caption: string): string {
  const source = (brief.trim() || caption.replace(/^[\w]+:\s*/gm, "").replace(/#\S+/g, "")).trim();
  const sentence = source.split(/(?<=[.!?])\s+|\n/)[0]?.trim() ?? source;
  return sentence.replace(/\s+/g, " ").slice(0, 220) || "this post";
}

/** Default image-prompt text before the user picks a scene from /image-concepts. */
export function initialScenePrompt(
  _stylePreset: VisualStylePresetId,
  imageType: StudioImageType,
  brief: string,
  caption = "",
  brand?: StudioBrandHint,
): string {
  const excerpt = topicFromCopy(brief, caption).replace(/\s+/g, " ").trim();
  if (isConcreteScenePrompt(excerpt)) return excerpt;
  return defaultImagePrompt(imageType, brief, caption, brand);
}

/** Caption excerpt only — no stock scene templates. LLM art direction fills the rest on the Visuals step. */
export function defaultImagePrompt(type: StudioImageType, brief: string, caption = "", brand?: StudioBrandHint): string {
  const topic = topicFromCopy(brief, caption);
  const brandNote = brand?.brandName ? ` (${brand.brandName})` : "";
  if (topic.length >= 30 && !isWeakImagePrompt(topic)) return topic;
  switch (type.id) {
    case "illustration":
      return `Editorial illustration of the idea in this post${brandNote}: ${topic}.`;
    case "quote":
      return `Calm atmospheric background for: ${topic}. Open centre, no text in the image.`;
    case "product":
      return PHYSICAL_PRODUCT_RE.test(`${brief} ${caption}`) && !isDigitalOffering(`${brief} ${caption}`)
        ? `Product photograph: ${topic}.`
        : `Scene that shows what this post is about${brandNote}: ${topic}.`;
    case "people":
      return `People in a moment that reflects this post${brandNote}: ${topic}.`;
    case "campaign":
      return `Campaign scene grounded in this post${brandNote}: ${topic}.`;
    default:
      return `Documentary photograph of: ${topic}. Natural daylight, specific to the post.`;
  }
}

export function conceptFromImageType(
  type: StudioImageType,
  imagePrompt: string,
  copy = "",
  brand?: StudioBrandHint,
  llmConcept?: ImageConcept | null,
): ImageConcept {
  if (llmConcept?.subject?.trim()) {
    return {
      ...llmConcept,
      title: type.label,
      avoid: cappedAvoid([...(llmConcept.avoid ?? []), ...type.avoid]),
    };
  }
  const text = `${imagePrompt} ${copy} ${brand?.industry ?? ""} ${brand?.tagline ?? ""}`;
  const food = /\b(bakery|bread|coffee|restaurant|recipe|menu|chef|food|meal|cake|pizza)\b/i.test(text);
  const physicalProduct = type.id === "product" && (Boolean(brand?.hasProductPhoto) || (PHYSICAL_PRODUCT_RE.test(text) && !isDigitalOffering(text)));
  const peopleScene =
    type.id !== "illustration"
    && /\b(professionals?|people|colleagues?|coworkers?|collaborat\w*|meeting|taking notes|two people|founder|team)\b/i.test(imagePrompt);
  const conceptType = type.id === "photo" && food
    ? "food"
    : physicalProduct
      ? "product"
      : peopleScene
        ? "people"
        : isDigitalOffering(text) && type.id === "product"
          ? "place"
          : type.conceptType;
  const subject = (imagePrompt || topicFromCopy("", copy)).replace(/\s+/g, " ").trim().slice(0, 600);
  return {
    conceptType,
    title: type.label,
    subject: subject || type.hint,
    setting: physicalProduct ? "styled surface, product as hero" : "from the post copy",
    medium: type.id === "photo" && food
      ? "editorial food photography, natural window light, appetizing texture, shallow depth of field"
      : physicalProduct
        ? "premium commercial product photography, styled surface, controlled soft light, crisp material detail"
        : type.medium,
    composition: physicalProduct ? "product as hero in the lower centre" : type.composition,
    lighting: physicalProduct ? "soft controlled studio light" : type.lighting,
    mood: type.mood,
    avoid: cappedAvoid(physicalProduct ? ["ui screenshot", "floating device mockup", ...GENERIC_AVOID] : type.avoid),
  };
}

export function clipboardImageFiles(clipboard: DataTransfer | null | undefined): File[] {
  if (!clipboard) return [];
  const fromFiles = Array.from(clipboard.files ?? []).filter((file) => file.type.startsWith("image/"));
  if (fromFiles.length) return fromFiles;
  return Array.from(clipboard.items ?? [])
    .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
    .map((item) => item.getAsFile())
    .filter((file): file is File => Boolean(file));
}