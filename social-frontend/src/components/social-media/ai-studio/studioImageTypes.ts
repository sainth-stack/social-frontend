import type { ImageConcept } from "@/types/social-media.types";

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
const SCENE_RE = /\b(laptop|desk|workspace|office|kitchen|store|holding|using|mug|notebook|plant)\b/i;
const ABSTRACT_PROMPT_RE = /\b(matches this post|create post on|generate post on|actual situation this post|symbolic still-life|chess pieces|ink bottles?)\b/i;

export type StudioBrandHint = { brandName?: string; industry?: string; tagline?: string; hasProductPhoto?: boolean };

function isDigitalOffering(text: string): boolean {
  return DIGITAL_OFFERING_RE.test(text);
}

export function isWeakImagePrompt(prompt: string): boolean {
  return ABSTRACT_PROMPT_RE.test(prompt);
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
    hint: "Headline, CTA and product in one ad",
    conceptType: "place",
    medium: "premium lifestyle photography, natural window light, true-to-life colour, 50mm lens",
    composition: "laptop and desk objects on the right, empty bright wood on the left for overlay copy",
    lighting: "soft natural daylight from a window on the right",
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
      return /\b(book demo|promotional|campaign|cta|ad creative)\b/.test(haystack) || contentType === "Promotional" ? 5 : 2;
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

function topicFromCopy(brief: string, caption: string): string {
  const source = (brief.trim() || caption.replace(/^[\w]+:\s*/gm, "").replace(/#\S+/g, "")).trim();
  const sentence = source.split(/(?<=[.!?])\s+|\n/)[0]?.trim() ?? source;
  return sentence.replace(/\s+/g, " ").slice(0, 220) || "this post";
}

export function defaultImagePrompt(type: StudioImageType, brief: string, caption = "", brand?: StudioBrandHint): string {
  const topic = topicFromCopy(brief, caption);
  const text = `${brief} ${caption} ${brand?.industry ?? ""}`;
  const food = /\b(bakery|bread|coffee|restaurant|recipe|menu|chef|food|meal|cake|pizza)\b/i.test(text);
  switch (type.id) {
    case "illustration":
      return `A clean editorial illustration of the idea in this post: ${topic}. One clear visual idea.`;
    case "quote":
      return `A calm textured photograph with open space in the centre, matching the mood of: ${topic}.`;
    case "product":
      return PHYSICAL_PRODUCT_RE.test(text) && !isDigitalOffering(text)
        ? `A premium photograph of the real product from this post: ${topic}. Make that object the hero on a styled surface.`
        : offeringSceneSubject(brand);
    case "people":
      return `A candid photograph of a founder at a sunlit desk using a laptop, notebook and coffee mug, doing the work this post describes: ${topic}. Natural window light, authentic office.`;
    case "campaign":
      return campaignSceneSubject(brand);
    default:
      if (food) return `A documentary photograph of the food or venue in this post: ${topic}. Natural window light, appetizing and specific.`;
      if (SCENE_RE.test(topic) && !isWeakImagePrompt(topic)) {
        return `A documentary photograph of ${topic}. Natural daylight, lived-in and specific.`;
      }
      return offeringSceneSubject(brand);
  }
}

export function conceptFromImageType(
  type: StudioImageType,
  imagePrompt: string,
  copy = "",
  brand?: StudioBrandHint,
): ImageConcept {
  const text = `${imagePrompt} ${copy} ${brand?.industry ?? ""} ${brand?.tagline ?? ""}`;
  const food = /\b(bakery|bread|coffee|restaurant|recipe|menu|chef|food|meal|cake|pizza)\b/i.test(text);
  const physicalProduct = type.id === "product" && (Boolean(brand?.hasProductPhoto) || (PHYSICAL_PRODUCT_RE.test(text) && !isDigitalOffering(text)));
  const needsOfferingScene = !food && !physicalProduct && (type.id === "product" || type.id === "photo" || type.id === "people")
    && (isDigitalOffering(text) || isWeakImagePrompt(imagePrompt) || (type.id === "product" && !SCENE_RE.test(imagePrompt)));
  const campaign = type.id === "campaign";
  const conceptType = type.id === "photo" && food ? "food" : needsOfferingScene ? (type.id === "people" ? "people" : "place") : type.conceptType;
  const subject = (
    campaign && (isWeakImagePrompt(imagePrompt) || !SCENE_RE.test(imagePrompt))
      ? campaignSceneSubject(brand)
      : needsOfferingScene && (!SCENE_RE.test(imagePrompt) || isWeakImagePrompt(imagePrompt))
        ? offeringSceneSubject(brand)
        : imagePrompt
  ).replace(/\s+/g, " ").trim().slice(0, 600);
  return {
    conceptType,
    title: type.label,
    subject: subject || type.hint,
    setting: physicalProduct
      ? "styled surface, product as hero"
      : campaign
        ? "sunlit oak desk, laptop on the right, empty bright wood on the left"
      : needsOfferingScene
        ? "sunlit real office desk, lived-in and specific"
        : type.id === "people" ? "real workplace" : "environment from the post",
    medium: type.id === "photo" && food
      ? "editorial food photography, natural window light, appetizing texture, shallow depth of field"
      : physicalProduct
        ? "premium commercial product photography, styled surface, controlled soft light, crisp material detail"
        : needsOfferingScene
          ? "premium documentary photography of a lived-in workspace, natural window light, true-to-life colour, 50mm lens"
          : type.medium,
    composition: physicalProduct ? "product as hero in the lower centre" : type.composition,
    lighting: physicalProduct ? "soft controlled studio light" : type.lighting,
    mood: type.mood,
    avoid: cappedAvoid(physicalProduct
      ? ["ui screenshot", "floating device mockup", ...GENERIC_AVOID]
      : type.avoid),
  };
}

function offeringSceneSubject(brand?: StudioBrandHint): string {
  const name = brand?.brandName?.trim() || "this product";
  const industry = brand?.industry?.trim() || "software";
  return `A richly detailed documentary photograph of a founder working at a sunlit oak desk, using ${name} on an open laptop, typing beside a notebook, pen and ceramic coffee mug, with a small plant by a large window in a real ${industry} office. Warm natural window light, 50mm lens, shallow depth of field, lived-in and specific.`;
}

function campaignSceneSubject(brand?: StudioBrandHint): string {
  const name = brand?.brandName?.trim() || "this product";
  const industry = brand?.industry?.trim() || "software";
  return `A premium lifestyle photograph of a sunlit oak desk in a real ${industry} office for ${name}. An open laptop sits on the right with a softly glowing empty screen, a ceramic mug and closed notebook beside it, a green plant by the window. The left half of the frame is empty bright wood for overlay copy. Lived-in, specific, no text in the photograph.`;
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
