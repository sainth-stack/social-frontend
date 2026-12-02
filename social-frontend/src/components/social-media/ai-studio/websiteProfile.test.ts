import { describe, expect, it } from "vitest";
import type { BrandVoicePayload, WebsiteProfile } from "@/types/social-media.types";
import { mergeWebsiteProfile, websiteProfileNotice, type BrandDraft } from "./websiteProfile";

const form: BrandVoicePayload = {
  brandName: "", industry: "", tagline: "", targetAudience: "", tones: ["Professional"], wordsToUse: [], wordsToAvoid: [], ctaPhrases: [],
  sentenceLength: "medium", emojiUsage: "never", primaryLanguage: "en", systemPromptOverride: null, primaryColor: "", accentColor: "",
};
const draft: BrandDraft = { form, description: "", products: "", website: "", avoid: "", cta: "" };
const profile: WebsiteProfile = {
  brandName: "Acme", industry: "Dentistry", whatYouDo: "x".repeat(300), targetAudience: "Families", tones: ["Friendly"],
  keywords: ["Braces", "Whitening"], ctaPhrases: ["Book now", "Call"], primaryColor: "#00aa77", sourceUrl: "https://acme.test/", pageTitle: "",
};

describe("mergeWebsiteProfile", () => {
  it("fills every empty field and reports what changed", () => {
    const { draft: next, filled } = mergeWebsiteProfile(draft, profile);
    expect(next.form).toMatchObject({ brandName: "Acme", industry: "Dentistry", targetAudience: "Families", tones: ["Friendly"], primaryColor: "#00aa77" });
    expect(next.description).toHaveLength(255);
    expect(next.products).toBe("Braces, Whitening");
    expect(next.cta).toBe("Book now");
    expect(next.website).toBe("https://acme.test/");
    expect(filled).toEqual(["business name", "industry", "what you do", "audience", "products", "call to action", "brand colour", "tone"]);
  });

  it("never overwrites what the user already has", () => {
    const filledDraft: BrandDraft = {
      form: { ...form, brandName: "Mine", industry: "Mine", targetAudience: "Mine", tones: ["Luxury"], primaryColor: "#111111" },
      description: "Mine", products: "mine", website: "mine.test", avoid: "", cta: "Mine",
    };
    const { draft: next, filled } = mergeWebsiteProfile(filledDraft, profile);
    expect(next).toEqual(filledDraft);
    expect(filled).toEqual([]);
  });

  it("keeps the default tone when the site gives none and does not mutate the input", () => {
    const snapshot = JSON.stringify(draft);
    const { draft: next } = mergeWebsiteProfile(draft, { ...profile, tones: [] });
    expect(next.form.tones).toEqual(["Professional"]);
    expect(JSON.stringify(draft)).toBe(snapshot);
  });
});

describe("websiteProfileNotice", () => {
  it("reads naturally for none, one and many", () => {
    expect(websiteProfileNotice([])).toMatch(/Nothing was changed/);
    expect(websiteProfileNotice(["industry"])).toBe("Filled industry from your website. Review, then save.");
    expect(websiteProfileNotice(["industry", "tone", "audience"])).toBe("Filled industry, tone and audience from your website. Review, then save.");
  });
});
