import { describe, expect, it } from "vitest";
import type { CreativeSetItem, StoredSlide } from "@/types/social-media.types";
import { approvedCaptionContext, copyFingerprint, carouselReady, creativeMedia, creativeResultError, creativeResultMessage, creativeStepLabel, mergeCreativeItems } from "./studioCreative";

const slides: StoredSlide[] = ["one", "two", "three"].map((id) => ({ id, headline: id, body: "Copy", imagePrompt: "Artwork" }));
const item = (slideId: string, platform: "linkedin" | "instagram" = "linkedin"): CreativeSetItem => ({ slideId, platform, imageUrl: `https://example.test/${platform}/${slideId}.jpg`, assetId: `${platform}-${slideId}`, blobKey: `social/studio/${platform}/${slideId}.jpg`, width: 1080, height: platform === "instagram" ? 1350 : 1080, mimeType: "image/jpeg" });

describe("coordinated creative exports", () => {
  it("fingerprints exact values with stable object keys, preserving channel and slide order", () => {
    expect(copyFingerprint({ caption: "Copy", options: { tone: "Professional", logo: null } })).toBe(copyFingerprint({ options: { logo: null, tone: "Professional" }, caption: "Copy" }));
    expect(copyFingerprint({ caption: "Copy" })).not.toBe(copyFingerprint({ caption: "Copy " }));
    expect(copyFingerprint(slides)).not.toBe(copyFingerprint([...slides].reverse()));
    expect(copyFingerprint(slides)).not.toBe(copyFingerprint(slides.map((slide, index) => index === 1 ? { ...slide, body: "Changed" } : slide)));
  });

  it("includes every selected channel caption and its hashtags in the approved visual context", () => {
    expect(approvedCaptionContext([{ platform: "linkedin", caption: "Business copy", hashtags: ["Acme"] }, { platform: "facebook", caption: "Community copy", hashtags: [] }])).toBe("linkedin:\nBusiness copy\n#Acme\n\nfacebook:\nCommunity copy");
  });
  it("invalidates approval on exact first-comment or preference changes", () => {
    const copy = { platforms: [{ platform: "linkedin", caption: "Saved", hashtags: ["Tag"], firstComment: "Exact\n\nComment" }], includeComment: false };
    expect(copyFingerprint(copy)).not.toBe(copyFingerprint({ ...copy, includeComment: true }));
    expect(copyFingerprint(copy)).not.toBe(copyFingerprint({ ...copy, platforms: [{ ...copy.platforms[0], firstComment: "Exact\nComment" }] }));
    expect(copyFingerprint(copy)).not.toBe(copyFingerprint({ ...copy, platforms: [{ ...copy.platforms[0], firstComment: "" }] }));
  });
  it("orders media by durable slide IDs and selects only the requested platform", () => {
    const items = [item("three"), item("one", "instagram"), item("one"), item("two")];
    expect(creativeMedia(items, "linkedin", slides)).toEqual(slides.map((slide) => {
      const { platform: _platform, imageUrl, ...media } = item(slide.id);
      return { ...media, url: imageUrl };
    }));
    expect(creativeMedia(items, "instagram", slides)[0].height).toBe(1350);
  });

  it("retains successful exports on partial retry and updates only matching slots", () => {
    const previous = [item("one"), item("two")];
    const merged = mergeCreativeItems(previous, [{ ...item("two"), imageUrl: "https://example.test/refreshed.jpg" }, item("three")]);
    expect(merged).toHaveLength(3);
    expect(merged[0]).toEqual(previous[0]);
    expect(merged[1].imageUrl).toContain("refreshed");
    expect(mergeCreativeItems(previous, [])).toEqual(previous);
  });

  it("requires owned exports for every selected platform and slide, never X or incomplete drafts", () => {
    const items = slides.map((slide) => item(slide.id));
    expect(carouselReady(["linkedin"], slides, items)).toBe(true);
    expect(carouselReady(["linkedin", "instagram"], slides, items)).toBe(false);
    expect(carouselReady(["x"], slides, items)).toBe(false);
    expect(carouselReady(["linkedin"], [], items)).toBe(false);
    expect(carouselReady(["linkedin"], slides, items.slice(1))).toBe(false);
  });

  it("reports processing and partial sets without claiming completion", () => {
    const result = { creativeSetId: "set", status: "partial", items: [], errors: [], warnings: [] };
    expect(creativeResultMessage(result)).toContain("Retry visuals");
    expect(creativeResultMessage({ ...result, status: "processing" })).toContain("still processing");
    expect(creativeResultMessage({ ...result, status: "completed", warnings: ["Layout warning"] })).toBe("Layout warning");
    expect(creativeResultMessage({ ...result, status: "failed", errors: [{ code: "IMAGE_NOT_CONFIGURED", message: "AI image generation is not configured.", slideId: "single", platform: "linkedin" }] })).toContain("not configured");
  });

  it("names the failed step in plain language and shows only the model's message", () => {
    const base = { creativeSetId: "set", status: "failed", items: [], warnings: [] };
    const failure = (stage: string, message = "Please try again.") => ({ ...base, errors: [{ code: "X", stage, message, slideId: "single", platform: "linkedin" }] });
    expect(creativeResultError(failure("concept", "We couldn't plan the image. Please try again."))).toEqual({ step: "planning the image", message: "We couldn't plan the image. Please try again." });
    expect(creativeResultError(failure("review"))?.step).toBe("checking the image");
    expect(creativeResultError(failure("provider"))?.step).toBe("creating the image");
    expect(creativeResultError(failure("export_upload"))?.step).toBe("preparing the image");
    expect(creativeResultError(failure("something_new"))?.step).toBe("creating the image");
    expect(creativeResultMessage(failure("review", "The image didn't match your brief. Please try again."))).toBe("The image didn't match your brief. Please try again.");
    expect(creativeResultMessage(failure("review"))).not.toMatch(/Regenerate/);
  });

  it("reports no error for processing, completed and error-free sets", () => {
    const base = { creativeSetId: "set", items: [], warnings: [], errors: [{ code: "X", stage: "review", message: "m" }] };
    expect(creativeResultError({ ...base, status: "processing" })).toBeNull();
    expect(creativeResultError({ ...base, status: "completed" })).toBeNull();
    expect(creativeResultError({ ...base, status: "failed", errors: [] })).toBeNull();
    expect(creativeResultError({ ...base, status: "partial" })?.message).toBe("m");
    expect(creativeResultError({ ...base, status: "failed", errors: [{ code: "X", message: "  " }] })?.message).toMatch(/try again/i);
  });

  it("falls back to a safe step label", () => {
    expect(creativeStepLabel(undefined)).toBe("creating the image");
    expect(creativeStepLabel(null)).toBe("creating the image");
  });
});