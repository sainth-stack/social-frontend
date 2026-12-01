import { describe, expect, it } from "vitest";
import {
  clipboardImageFiles,
  conceptFromImageType,
  defaultImagePrompt,
  initialScenePrompt,
  isConcreteScenePrompt,
  STUDIO_IMAGE_TYPES,
  studioImageType,
  suggestImageTypes,
} from "./studioImageTypes";

describe("studio image types", () => {
  it("puts a photo first for thought-leadership copy instead of a symbolic still life", () => {
    const types = suggestImageTypes({
      brief: "Most business owners have expertise worth sharing",
      caption: "EarnedVoice helps busy business owners turn expertise into on-brand social posts",
      contentType: "Caption",
    });
    expect(types[0].id).toMatch(/photo|campaign/);
    const prompt = defaultImagePrompt(types[0], "Most business owners have expertise worth sharing", "", { brandName: "EarnedVoice", industry: "SaaS" });
    expect(prompt).toMatch(/Most business owners/i);
    expect(prompt).not.toMatch(/sunlit oak desk|founder working at/i);
  });

  it("suggests product images for promotional copy and people images for hiring", () => {
    expect(suggestImageTypes({ brief: "20% off our new collection", contentType: "Promotional" })[0].id).toMatch(/product|campaign/);
    expect(suggestImageTypes({ caption: "We're hiring a designer to join the team", contentType: "Caption" })[0].id).toBe("people");
    expect(suggestImageTypes({ brief: "How to write a LinkedIn post", contentType: "Educational" })[0].id).toMatch(/illustration|campaign/);
  });

  it("uses the given image prompt as the concept subject", () => {
    const type = studioImageType("photo");
    const subject = "Team reviewing a customer pipeline dashboard before a quarterly review";
    const concept = conceptFromImageType(type, subject, "EarnedVoice helps founders attract the right business", { brandName: "EarnedVoice", industry: "SaaS" });
    expect(concept.subject).toBe(subject);
    expect(concept.subject).not.toMatch(/chess|ink bottle|matches this post/i);
  });

  it("builds a concrete concept from the selected type and prompt", () => {
    const type = studioImageType("photo");
    const concept = conceptFromImageType(type, "A founder writing at a sunlit desk, laptop closed, notebook open");
    expect(concept.conceptType).toBe("people");
    expect(concept.subject).toContain("founder writing");
    expect(concept.setting).toBe("from the post copy");
    expect(concept.avoid ?? []).toEqual(expect.arrayContaining(["ink bottle", "chess pieces"]));
    expect((concept.avoid ?? []).length).toBeLessThanOrEqual(8);
    expect(conceptFromImageType(type, "Fresh sourdough loaves on a bakery counter").conceptType).toBe("food");
  });

  it("does not inject a stock collaboration scene for SaaS campaigns", () => {
    const prompt = initialScenePrompt(
      "clean_professional",
      STUDIO_IMAGE_TYPES.find((t) => t.id === "campaign")!,
      "create post on earned voice to attract business and save time",
      "EarnedVoice helps founders attract the right business with consistent content.",
      { brandName: "EarnedVoice", industry: "SaaS" },
    );
    expect(prompt).not.toContain("Two professionals collaborating");
    expect(prompt).toMatch(/attract business|EarnedVoice|Campaign scene/i);
  });

  it("keeps a concrete excerpt instead of replacing it", () => {
    const scene =
      "Two professionals collaborating at a modern conference table with open laptops and printed documents, one pointing at a screen while the other takes notes, wide angle, bright natural window light";
    const prompt = initialScenePrompt("clean_professional", studioImageType("campaign"), scene, "", { industry: "SaaS" });
    expect(prompt).toBe(scene);
  });

  it("locks campaign concepts to people when the image prompt describes collaboration", () => {
    const prompt =
      "Two professionals collaborating at a modern conference table with open laptops and printed documents, one pointing at a screen while the other takes notes, wide angle, bright natural window light";
    expect(isConcreteScenePrompt(prompt)).toBe(true);
    const concept = conceptFromImageType(studioImageType("campaign"), prompt, "", { brandName: "EarnedVoice", industry: "SaaS" });
    expect(concept.conceptType).toBe("people");
    expect(concept.subject).toContain("Two professionals collaborating");
  });

  it("prefers an LLM concept when provided", () => {
    const type = studioImageType("product");
    const llm = {
      conceptType: "data" as const,
      title: "Insight",
      subject: "Wide shot of a revenue ops team comparing funnel charts on a wall monitor",
      setting: "modern ops office",
      medium: "documentary photography",
      composition: "team left, screen right",
      lighting: "office daylight",
      palette: "",
      mood: "focused",
      avoid: ["chess pieces"],
    };
    const concept = conceptFromImageType(type, "ignored", "", undefined, llm);
    expect(concept.subject).toBe(llm.subject);
    expect(concept.conceptType).toBe("data");
  });

  it("keeps a physical product photo when the brief names a real object", () => {
    const concept = conceptFromImageType(studioImageType("product"), "Photograph our new ceramic water bottle on marble");
    expect(concept.conceptType).toBe("product");
    expect(concept.medium).toMatch(/product photography/i);
  });

  it("keeps every image-type avoid list within the API limit of 8", () => {
    for (const type of STUDIO_IMAGE_TYPES) {
      expect((conceptFromImageType(type, "A specific scene from the post").avoid ?? []).length).toBeLessThanOrEqual(8);
    }
  });

  it("reads image files from a paste event and ignores text", () => {
    const file = new File([new Uint8Array([1, 2, 3])], "ref.png", { type: "image/png" });
    const clipboard = { files: [file], items: [], types: ["Files"] } as unknown as DataTransfer;
    expect(clipboardImageFiles(clipboard)).toEqual([file]);
    expect(clipboardImageFiles({ files: [] as unknown as FileList, items: [] } as unknown as DataTransfer)).toEqual([]);
    expect(clipboardImageFiles({
      files: [] as unknown as FileList,
      items: [{ kind: "file", type: "image/jpeg", getAsFile: () => file }],
    } as unknown as DataTransfer)).toEqual([file]);
  });
});