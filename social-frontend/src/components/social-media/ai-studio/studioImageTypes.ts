import type { ImageConcept } from "@/types/social-media.types";

export type StudioImageTypeId = "photo" | "illustration" | "quote" | "product" | "people";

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

const GENERIC_AVOID = [
  "symbolic props",
  "ink bottle",
  "chess pieces",
  "generic stationery",
  "seedling",
  "floating laptop",
  "handshake",
  "lightbulb",
  "rocket",
];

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
    avoid: [...GENERIC_AVOID, "photorealistic people", "charts", "graphs"],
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
    avoid: [...GENERIC_AVOID, "letters", "words", "typography"],
  },
  {
    id: "product",
    label: "Product",
    hint: "The thing you sell, as hero",
    conceptType: "product",
    medium: "premium commercial product photography, styled surface, controlled soft light, crisp material detail",
    composition: "product as hero in the lower centre",
    lighting: "soft controlled studio light",
    mood: "desirable and premium",
    avoid: [...GENERIC_AVOID, "ui screenshot", "floating device mockup"],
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
    avoid: [...GENERIC_AVOID, "staged stock smile", "forced handshake"],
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

export function defaultImagePrompt(type: StudioImageType, brief: string, caption = ""): string {
  const topic = topicFromCopy(brief, caption);
  switch (type.id) {
    case "illustration":
      return `A clean editorial illustration of the idea in this post: ${topic}. One clear visual idea. No text, logos or charts in the image.`;
    case "quote":
      return `A calm textured photograph with open space in the centre, matching the mood of: ${topic}. No text or logos in the artwork.`;
    case "product":
      return `A premium product photograph of the actual product from this post: ${topic}. Product as hero on a styled surface.`;
    case "people":
      return `A candid documentary photograph of people in a real workplace doing the work this post describes: ${topic}. Natural light, authentic moment, generic models.`;
    default:
      return `A documentary photograph of a real workplace moment that matches this post: ${topic}. Show the actual situation, people or place the post is about. Natural daylight. No symbolic still-life props, ink bottles, chess pieces or generic stock objects.`;
  }
}

export function conceptFromImageType(type: StudioImageType, imagePrompt: string, copy = ""): ImageConcept {
  const food = /\b(bakery|bread|coffee|restaurant|recipe|menu|chef|food|meal|cake|pizza)\b/i.test(`${imagePrompt} ${copy}`);
  const conceptType = type.id === "photo" && food ? "food" : type.conceptType;
  const subject = imagePrompt.replace(/\s+/g, " ").trim().slice(0, 600);
  return {
    conceptType,
    title: type.label,
    subject: subject || type.hint,
    setting: type.id === "product" ? "styled surface, product as hero" : type.id === "people" ? "real workplace" : "environment from the post",
    medium: type.id === "photo" && food
      ? "editorial food photography, natural window light, appetizing texture, shallow depth of field"
      : type.medium,
    composition: type.composition,
    lighting: type.lighting,
    mood: type.mood,
    avoid: type.avoid,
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
