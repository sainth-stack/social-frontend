export type VisualStylePresetId =
  | "minimal_elegant"
  | "bold_vibrant"
  | "warm_organic"
  | "luxury_premium"
  | "playful_fun"
  | "clean_professional";

export type VisualStylePreset = {
  id: VisualStylePresetId;
  name: string;
  description: string;
  previewUrl: string;
  sampleHeadline: string;
  foreground: "light" | "dark";
};

export const DEFAULT_VISUAL_STYLE_PRESET: VisualStylePresetId = "clean_professional";

export const VISUAL_STYLE_PRESETS: VisualStylePreset[] = [
  {
    id: "minimal_elegant",
    name: "Minimal & Elegant",
    description: "Clean layouts, lots of space, refined restraint",
    previewUrl: "/images/style-presets/style-minimal-elegant.jpg",
    sampleHeadline: "Ready For What’s Next?",
    foreground: "light",
  },
  {
    id: "bold_vibrant",
    name: "Bold & Vibrant",
    description: "Big visual hierarchy, vivid contrast, high energy",
    previewUrl: "/images/style-presets/style-bold-vibrant.jpg",
    sampleHeadline: "Grow Smarter",
    foreground: "light",
  },
  {
    id: "warm_organic",
    name: "Warm & Organic",
    description: "Natural light, honest textures, human warmth",
    previewUrl: "/images/style-presets/style-warm-organic.jpg",
    sampleHeadline: "Make It Feel Human",
    foreground: "dark",
  },
  {
    id: "luxury_premium",
    name: "Luxury & Premium",
    description: "Rich materials, controlled light, high-end polish",
    previewUrl: "/images/style-presets/style-luxury-premium.jpg",
    sampleHeadline: "Good Work Speaks",
    foreground: "light",
  },
  {
    id: "playful_fun",
    name: "Playful & Fun",
    description: "Bright, friendly, expressive and energetic",
    previewUrl: "/images/style-presets/style-playful-fun.jpg",
    sampleHeadline: "Bring Ideas To Life",
    foreground: "dark",
  },
  {
    id: "clean_professional",
    name: "Clean & Professional",
    description: "Crisp, trustworthy and straight to the point",
    previewUrl: "/images/style-presets/style-clean-professional.jpg",
    sampleHeadline: "Build Brand Trust",
    foreground: "dark",
  },
];

export function visualStylePreset(id?: string | null): VisualStylePreset {
  return VISUAL_STYLE_PRESETS.find((preset) => preset.id === id)
    ?? VISUAL_STYLE_PRESETS.find((preset) => preset.id === DEFAULT_VISUAL_STYLE_PRESET)!;
}
