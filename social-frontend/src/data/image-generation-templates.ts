import type { ImageGenerationTemplate } from "@/types/social-media.types";

export const IMAGE_GENERATION_TEMPLATES: ImageGenerationTemplate[] = [
  {
    id: "marketing_hero_banner",
    name: "Marketing Hero Banner",
    category: "Marketing",
    description: "High-impact landscape banner with negative space for headline text & copy",
    thumbnailGradient: ["#1e3a8a", "#3b82f6"],
    thumbnailUrl: "/images/style-presets/style-clean-professional.jpg?v=20261201",
    icon: "CampaignOutlined",
    promptTemplate:
      "Commercial hero image for {{topic}}. Balanced asymmetry, one relevant focal subject and generous breathing room. Follow the actual subject and brand, not a generic office. Do not copy preview wording or invent metrics or claims.",
    style: "clean professional hero art direction, crisp editorial balance, bright neutral foundations, restrained brand accents and a polished commercial finish",
    aspectRatio: "1536x1024",
    platforms: ["linkedin", "facebook", "x"],
  },
  {
    id: "social_promo_card",
    name: "Social Promo & Announcement",
    category: "Sales",
    description: "Square promotional post with bold focal point and vivid contrast",
    thumbnailGradient: ["#0f172a", "#d97706"],
    thumbnailUrl: "/images/style-presets/style-bold-vibrant.jpg?v=20261201",
    icon: "CelebrationOutlined",
    promptTemplate:
      "Social launch image for {{topic}}. One relevant subject spotlight, confident scale, controlled high contrast and energetic colour. Use only supplied offer details; never invent discounts, urgency or claims. Do not copy preview products or wording.",
    style: "bold vibrant campaign art direction, vivid controlled contrast, energetic scale, crisp commercial finish",
    aspectRatio: "1024x1024",
    platforms: ["instagram", "facebook", "linkedin"],
  },
  {
    id: "brand_spotlight_portrait",
    name: "Brand Story & Editorial",
    category: "Brand",
    description: "Vertical portrait for stories and mobile feeds with warm editorial tone",
    thumbnailGradient: ["#111827", "#10b981"],
    thumbnailUrl: "/images/style-presets/style-minimal-elegant.jpg?v=20261201",
    icon: "AutoAwesomeOutlined",
    promptTemplate:
      "Editorial feature image about {{topic}}. One subject-led visual, tactile details, warm neutrals and thoughtful negative space for mobile viewing. Never invent quotes or attribution. Do not copy preview objects, brand or wording.",
    style: "minimal elegant editorial art direction, generous whitespace, warm neutral foundations, restrained brand accents and refined visual hierarchy",
    aspectRatio: "1024x1536",
    platforms: ["instagram", "facebook", "linkedin"],
  },
];

export const IMAGE_TEMPLATE_CATEGORIES = ["All"] as const;
