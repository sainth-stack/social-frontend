import { describe, expect, it } from "vitest";
import {
  clipboardImageFiles,
  conceptFromImageType,
  defaultImagePrompt,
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
    expect(defaultImagePrompt(types[0], "Most business owners have expertise worth sharing")).toMatch(/documentary photograph/i);
    expect(defaultImagePrompt(types[0], "Most business owners have expertise worth sharing")).toMatch(/no symbolic still-life props/i);
  });

  it("suggests product images for promotional copy and people images for hiring", () => {
    expect(suggestImageTypes({ brief: "20% off our new collection", contentType: "Promotional" })[0].id).toBe("product");
    expect(suggestImageTypes({ caption: "We're hiring a designer to join the team", contentType: "Caption" })[0].id).toBe("people");
    expect(suggestImageTypes({ brief: "How to write a LinkedIn post", contentType: "Educational" })[0].id).toBe("illustration");
  });

  it("builds a concrete concept from the selected type and prompt", () => {
    const type = studioImageType("photo");
    const concept = conceptFromImageType(type, "A founder writing at a sunlit desk, laptop closed, notebook open");
    expect(concept.conceptType).toBe("place");
    expect(concept.subject).toContain("founder writing");
    expect(concept.setting).toContain("environment from the post");
    expect(concept.avoid).toEqual(expect.arrayContaining(["ink bottle", "chess pieces"]));
    expect(conceptFromImageType(type, "Fresh sourdough loaves on a bakery counter").conceptType).toBe("food");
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
