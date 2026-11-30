import type { ImageGenerationTemplate } from "@/types/social-media.types";

export const IMAGE_GENERATION_TEMPLATES: ImageGenerationTemplate[] = [
  {
    id: "minimal_elegant", name: "Minimal & Elegant", category: "Brand",
    description: "Clean layouts, generous space, refined restraint",
    thumbnailGradient: ["#07111f", "#27354b"], thumbnailUrl: "/images/style-presets/style-minimal-elegant.jpg",
    icon: "AutoAwesomeOutlined", promptTemplate: "{{topic}}",
    style: "minimal elegant art direction, disciplined negative space, one focal point, refined editorial hierarchy",
    aspectRatio: "1024x1024", platforms: ["linkedin", "facebook", "instagram"],
  },
  {
    id: "bold_vibrant", name: "Bold & Vibrant", category: "Brand",
    description: "Big visual hierarchy, vivid contrast, high energy",
    thumbnailGradient: ["#071006", "#d7ff00"], thumbnailUrl: "/images/style-presets/style-bold-vibrant.jpg",
    icon: "CampaignOutlined", promptTemplate: "{{topic}}",
    style: "bold vibrant campaign art direction, vivid controlled contrast, energetic scale, crisp commercial finish",
    aspectRatio: "1024x1024", platforms: ["linkedin", "facebook", "instagram"],
  },
  {
    id: "warm_organic", name: "Warm & Organic", category: "Brand",
    description: "Natural light, honest textures, human warmth",
    thumbnailGradient: ["#e8dcc9", "#8a7459"], thumbnailUrl: "/images/style-presets/style-warm-organic.jpg",
    icon: "AutoAwesomeOutlined", promptTemplate: "{{topic}}",
    style: "warm organic art direction, natural window light, tactile materials, earthy true-to-life colour",
    aspectRatio: "1024x1024", platforms: ["linkedin", "facebook", "instagram"],
  },
  {
    id: "luxury_premium", name: "Luxury & Premium", category: "Brand",
    description: "Rich materials, controlled light, high-end polish",
    thumbnailGradient: ["#080808", "#8a775e"], thumbnailUrl: "/images/style-presets/style-luxury-premium.jpg",
    icon: "Inventory2Outlined", promptTemplate: "{{topic}}",
    style: "luxury premium art direction, sculptural lighting, rich authentic materials, precise editorial spacing",
    aspectRatio: "1024x1024", platforms: ["linkedin", "facebook", "instagram"],
  },
  {
    id: "playful_fun", name: "Playful & Fun", category: "Brand",
    description: "Bright, friendly, expressive and energetic",
    thumbnailGradient: ["#ff765f", "#1ab7b0"], thumbnailUrl: "/images/style-presets/style-playful-fun.jpg",
    icon: "CelebrationOutlined", promptTemplate: "{{topic}}",
    style: "playful friendly art direction, bright balanced colour, rounded forms, expressive asymmetry",
    aspectRatio: "1024x1024", platforms: ["linkedin", "facebook", "instagram"],
  },
  {
    id: "clean_professional", name: "Clean & Professional", category: "Brand",
    description: "Crisp, trustworthy and straight to the point",
    thumbnailGradient: ["#f8fafc", "#2563eb"], thumbnailUrl: "/images/style-presets/style-clean-professional.jpg",
    icon: "CampaignOutlined", promptTemplate: "{{topic}}",
    style: "clean professional art direction, crisp balance, bright controlled light, restrained brand accents",
    aspectRatio: "1024x1024", platforms: ["linkedin", "facebook", "instagram"],
  },
];

export const IMAGE_TEMPLATE_CATEGORIES = ["All"] as const;
