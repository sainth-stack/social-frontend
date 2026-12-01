export type VisualStylePresetId =
  | "minimal_elegant"
  | "bold_vibrant"
  | "warm_organic"
  | "luxury_premium"
  | "playful_fun"
  | "clean_professional"
  | "corporate_wave"
  | "startup_launch"
  | "product_showcase"
  | "event_spotlight"
  | "educational_grid"
  | "quote_spotlight"
  | "case_study"
  | "community_story"
  | "service_spotlight"
  | "seasonal_campaign";

export type VisualStylePreset = {
  id: VisualStylePresetId;
  name: string;
  description: string;
  previewUrl: string;
  sampleHeadline: string;
  foreground: "light" | "dark";
};

export const DEFAULT_VISUAL_STYLE_PRESET: VisualStylePresetId = "clean_professional";
export const DEFAULT_VISUAL_TEMPLATE_COUNT = 6;

export const VISUAL_STYLE_PRESETS: VisualStylePreset[] = [
  {
    id: "clean_professional",
    name: "Marketing Hero Banner",
    description: "Clear headline hierarchy, balanced space and a confident hero visual.",
    previewUrl: "/images/style-presets/style-clean-professional.jpg?v=20261201",
    sampleHeadline: "Make your next move matter.",
    foreground: "dark",
  },
  {
    id: "bold_vibrant",
    name: "Social Promo & Announcement",
    description: "Bold colour, a product spotlight and a focused launch message.",
    previewUrl: "/images/style-presets/style-bold-vibrant.jpg?v=20261201",
    sampleHeadline: "Something good just got here.",
    foreground: "dark",
  },
  {
    id: "minimal_elegant",
    name: "Brand Story & Editorial",
    description: "Refined editorial typography, warm neutrals and considered visual storytelling.",
    previewUrl: "/images/style-presets/style-minimal-elegant.jpg?v=20261201",
    sampleHeadline: "Good ideas deserve to be shared.",
    foreground: "dark",
  },
  {
    id: "warm_organic", name: "Natural & Lifestyle",
    description: "Soft natural light, warm textures and an approachable story-led composition.",
    previewUrl: "/images/style-presets/style-warm-organic.jpg?v=20261202",
    sampleHeadline: "Find your everyday balance.", foreground: "dark",
  },
  {
    id: "luxury_premium", name: "Premium Showcase",
    description: "Sculptural product lighting, generous space and restrained editorial luxury.",
    previewUrl: "/images/style-presets/style-luxury-premium.jpg?v=20261202",
    sampleHeadline: "Considered in every detail.", foreground: "light",
  },
  {
    id: "playful_fun", name: "Playful & Creative",
    description: "Expressive shapes, cheerful colour and a lively, readable headline.",
    previewUrl: "/images/style-presets/style-playful-fun.jpg?v=20261202",
    sampleHeadline: "Make room for a little wonder.", foreground: "dark",
  },
  {
    id: "corporate_wave", name: "Corporate & Global",
    description: "An open corporate layout with flowing accents and a subtle global backdrop.",
    previewUrl: "/images/style-presets/style-corporate-wave.jpg?v=20261202",
    sampleHeadline: "Connecting ideas. Creating possibilities.", foreground: "dark",
  },
  {
    id: "startup_launch", name: "Startup & Growth",
    description: "A dynamic upward composition with a bold headline and launch-focused visual.",
    previewUrl: "/images/style-presets/style-startup-launch.jpg?v=20261202",
    sampleHeadline: "Build what comes next.", foreground: "dark",
  },
  {
    id: "product_showcase", name: "Product Spotlight",
    description: "A product or software spotlight with clear supporting copy. Supply accurate product details.",
    previewUrl: "/images/style-presets/style-product-showcase.jpg?v=20261203",
    sampleHeadline: "Your next idea, in focus.", foreground: "dark",
  },
  {
    id: "event_spotlight", name: "Event & Webinar",
    description: "A clear event headline, focused visual and room for supplied event details.",
    previewUrl: "/images/style-presets/style-event-spotlight.jpg?v=20261202",
    sampleHeadline: "A conversation worth joining.", foreground: "light",
  },
  {
    id: "educational_grid", name: "Tips & Explainers",
    description: "An educational direction with scannable hierarchy. Include your key learning points in the brief.",
    previewUrl: "/images/style-presets/style-educational-grid.jpg?v=20261202",
    sampleHeadline: "Small steps. Clearer thinking.", foreground: "dark",
  },
  {
    id: "quote_spotlight", name: "Quote & Perspective",
    description: "A statement-first editorial composition with optional supplied attribution.",
    previewUrl: "/images/style-presets/style-quote-spotlight.jpg?v=20261202",
    sampleHeadline: "Let your perspective lead.", foreground: "dark",
  },
  {
    id: "case_study", name: "Case Study & Results",
    description: "An evidence-led business story. Supply your challenge, approach and verified outcomes.",
    previewUrl: "/images/style-presets/style-case-study.jpg?v=20261203",
    sampleHeadline: "From a challenge to a new chapter.", foreground: "dark",
  },
  {
    id: "community_story", name: "People & Community",
    description: "An inviting people-led visual with room for a human story or team update.",
    previewUrl: "/images/style-presets/style-community-story.jpg?v=20261202",
    sampleHeadline: "Better ideas start together.", foreground: "dark",
  },
  {
    id: "service_spotlight", name: "Service & Expertise",
    description: "A clear service promise, relevant hero visual and concise supplied benefits.",
    previewUrl: "/images/style-presets/style-service-spotlight.jpg?v=20261202",
    sampleHeadline: "Your next chapter, supported.", foreground: "dark",
  },
  {
    id: "seasonal_campaign", name: "Seasonal & Celebration",
    description: "A celebratory frame, focused message and tasteful seasonal accents.",
    previewUrl: "/images/style-presets/style-seasonal-campaign.jpg?v=20261203",
    sampleHeadline: "A moment worth celebrating.", foreground: "dark",
  },
];

export function visualStylePreset(id?: string | null): VisualStylePreset {
  return VISUAL_STYLE_PRESETS.find((preset) => preset.id === id)
    ?? VISUAL_STYLE_PRESETS.find((preset) => preset.id === DEFAULT_VISUAL_STYLE_PRESET)!;
}
