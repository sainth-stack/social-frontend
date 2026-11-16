import { describe, expect, it } from "vitest";
import {
  clipboardImageFiles,
  conceptFromImageType,
  defaultImagePrompt,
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
    expect(types[0].id).toBe("photo");
    expect(defaultImagePrompt(types[0], "Most business owners have expertise worth sharing", "", { brandName: "EarnedVoice", industry: "SaaS" })).toMatch(/EarnedVoice/i);
    expect(defaultImagePrompt(types[0], "Most business owners have expertise worth sharing")).toMatch(/laptop/i);
    expect(defaultImagePrompt(types[0], "Most business owners have expertise worth sharing")).not.toMatch(/chess|ink bottle|symbolic still-life/i);
  });

  it("suggests product images for promotional copy and people images for hiring", () => {
    expect(suggestImageTypes({ brief: "20% off our new collection", contentType: "Promotional" })[0].id).toBe("product");
    expect(suggestImageTypes({ caption: "We're hiring a designer to join the team", contentType: "Caption" })[0].id).toBe("people");
    expect(suggestImageTypes({ brief: "How to write a LinkedIn post", contentType: "Educational" })[0].id).toBe("illustration");
  });

  it("rewrites abstract photo prompts that name banned still-life objects", () => {
    const type = studioImageType("photo");
    const stale = "A documentary photograph of a real workplace moment that matches this post: create post on earned voice. Natural daylight. No symbolic still-life props, ink bottles, chess pieces or generic stock objects.";
    const concept = conceptFromImageType(type, stale, "EarnedVoice helps founders attract the right business", { brandName: "EarnedVoice", industry: "SaaS" });
    expect(concept.subject).toMatch(/EarnedVoice/i);
    expect(concept.subject).toMatch(/laptop/i);
    expect(concept.subject).not.toMatch(/chess|ink bottle|matches this post/i);
    expect(concept.avoid).toEqual(expect.arrayContaining(["chess pieces", "ink bottle"]));
  });

  it("builds a concrete concept from the selected type and prompt", () => {
    const type = studioImageType("photo");
    const concept = conceptFromImageType(type, "A founder writing at a sunlit desk, laptop closed, notebook open");
    expect(concept.conceptType).toBe("place");
    expect(concept.subject).toContain("founder writing");
    expect(concept.setting).toContain("environment from the post");
    expect(concept.avoid).toEqual(expect.arrayContaining(["ink bottle", "chess pieces"]));
    expect(concept.avoid.length).toBeLessThanOrEqual(8);
    expect(conceptFromImageType(type, "Fresh sourdough loaves on a bakery counter").conceptType).toBe("food");
  });

  it("shows software products in a real workspace instead of a generic physical object", () => {
    const type = studioImageType("product");
    const concept = conceptFromImageType(
      type,
      "A premium product photograph of the actual product from this post: generate post on the earned voice product. Product as hero on a styled surface.",
      "EarnedVoice helps busy business owners turn expertise into on-brand social posts",
      { brandName: "EarnedVoice", industry: "B2B SaaS" },
    );
    expect(concept.conceptType).toBe("place");
    expect(concept.subject).toMatch(/EarnedVoice/i);
    expect(concept.subject).toMatch(/laptop/i);
    expect(concept.medium).toMatch(/workspace|in use|lifestyle|documentary/i);
    expect(concept.avoid.join(" ")).toMatch(/generic black|gadget|blank/i);
    expect(concept.avoid.join(" ")).not.toMatch(/ui screenshot|laptop/i);
    expect(defaultImagePrompt(type, "generate post on the earned voice product")).toMatch(/laptop/i);
  });

  it("keeps a physical product photo when the brief names a real object", () => {
    const concept = conceptFromImageType(studioImageType("product"), "Photograph our new ceramic water bottle on marble");
    expect(concept.conceptType).toBe("product");
    expect(concept.medium).toMatch(/product photography/i);
  });

  it("builds a campaign scene with empty left space for overlay copy", () => {
    const type = studioImageType("campaign");
    const concept = conceptFromImageType(type, "", "Book Demo and see how EarnedVoice works", { brandName: "EarnedVoice", industry: "SaaS" });
    expect(concept.subject).toMatch(/laptop/i);
    expect(concept.subject).toMatch(/left/i);
    expect(concept.subject).not.toMatch(/chess|ink bottle/i);
    expect(concept.composition).toMatch(/right/i);
    expect(defaultImagePrompt(type, "create post on earned voice", "", { brandName: "EarnedVoice" })).toMatch(/empty bright wood|left/i);
    expect(suggestImageTypes({ caption: "Book Demo and grow inbound", contentType: "Caption" })[0].id).toBe("campaign");
  });

  it("keeps every image-type avoid list within the API limit of 8", () => {
    for (const type of STUDIO_IMAGE_TYPES) {
      expect(conceptFromImageType(type, "A founder at a sunlit desk").avoid.length).toBeLessThanOrEqual(8);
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
