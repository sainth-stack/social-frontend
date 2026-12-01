import { describe, expect, it } from "vitest";
import {
  IMAGE_GENERATION_TEMPLATES,
  IMAGE_TEMPLATE_CATEGORIES,
} from "./image-generation-templates";
import { fillTemplatePrompt } from "@/components/social-media/content-studio/shared/templateUtils";

describe("IMAGE_GENERATION_TEMPLATES", () => {
  it("contains exactly three high-quality banner and image templates", () => {
    expect(IMAGE_GENERATION_TEMPLATES).toHaveLength(3);
    const ids = IMAGE_GENERATION_TEMPLATES.map((t) => t.id);
    expect(ids).toEqual([
      "marketing_hero_banner",
      "social_promo_card",
      "brand_spotlight_portrait",
    ]);
  });

  it("ensures each template has valid dimensions, prompt template, and style guidance", () => {
    const validAspectRatios = ["1024x1024", "1024x1536", "1536x1024"];

    for (const template of IMAGE_GENERATION_TEMPLATES) {
      expect(template.id).toBeTruthy();
      expect(template.name).toBeTruthy();
      expect(template.description).toBeTruthy();
      expect(validAspectRatios).toContain(template.aspectRatio);
      expect(template.promptTemplate).toContain("{{topic}}");
      expect(template.style).toBeTruthy();
      expect(template.thumbnailUrl).toMatch(/^\/images\/style-presets\/.+\.jpg\?v=\d+$/);
      expect(template.thumbnailGradient).toHaveLength(2);
      expect(template.platforms.length).toBeGreaterThan(0);
    }
  });

  it("substitutes user topic into promptTemplate properly", () => {
    const banner = IMAGE_GENERATION_TEMPLATES.find(
      (t) => t.id === "marketing_hero_banner",
    )!;
    const filled = fillTemplatePrompt(banner.promptTemplate, "AI Social Media Automation");
    expect(filled).toContain("AI Social Media Automation");
    expect(filled).not.toContain("{{topic}}");
  });

  it("includes All category", () => {
    expect(IMAGE_TEMPLATE_CATEGORIES).toContain("All");
  });
});
