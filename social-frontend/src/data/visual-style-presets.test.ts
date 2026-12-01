import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_VISUAL_TEMPLATE_COUNT, VISUAL_STYLE_PRESETS, visualStylePreset } from "./visual-style-presets";

describe("visual template catalog", () => {
  it("has six featured and ten additional unique templates with real preview assets", () => {
    expect(DEFAULT_VISUAL_TEMPLATE_COUNT).toBe(6);
    expect(VISUAL_STYLE_PRESETS).toHaveLength(16);
    expect(new Set(VISUAL_STYLE_PRESETS.map((preset) => preset.id)).size).toBe(16);
    expect(new Set(VISUAL_STYLE_PRESETS.map((preset) => preset.previewUrl)).size).toBe(16);
    const backend = readFileSync(path.resolve(process.cwd(), "../social-backend/app/social/ai/style_presets.py"), "utf8");
    for (const preset of VISUAL_STYLE_PRESETS) {
      expect(existsSync(path.join(process.cwd(), "public", preset.previewUrl.split("?")[0]))).toBe(true);
      expect(backend).toContain(`"${preset.id}"`);
      expect(visualStylePreset(preset.id).id).toBe(preset.id);
    }
  });
});