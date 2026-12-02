import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImageTemplateChooser } from "./ImageTemplateChooser";
import { getImageTemplates, planImageScene } from "@/api/endpoints/social-media.api";
import type { VisualTemplate, ImageSceneResult } from "@/types/social-media.types";

vi.mock("@/api/endpoints/social-media.api", () => ({ getImageTemplates: vi.fn(), planImageScene: vi.fn() }));

const templates: VisualTemplate[] = [
  { id: "brand-led", name: "Brand-led", description: "Brand-guided" },
  { id: "product-spotlight", name: "Product spotlight", description: "Actual product" },
  { id: "editorial-still-life", name: "Editorial still life", description: "Objects only" },
  { id: "concept-illustration", name: "Concept illustration", description: "A visual idea" },
  { id: "announcement", name: "Announcement", description: "Launch" },
  { id: "quote-insight", name: "Quote / insight", description: "Insight" },
];
const context = { topic: "Our new ceramic lamp", caption: "A warm light for a quiet room", format: "post" as const, textOverlay: false, useBrand: true };
const props = () => ({ workspaceId: "ws", value: "brand-led" as const, scene: "", context, disabled: false, onTemplateChange: vi.fn(), onSceneChange: vi.fn(), onPlanningChange: vi.fn() });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getImageTemplates).mockResolvedValue(templates);
  vi.mocked(planImageScene).mockResolvedValue({ scene: "A ceramic lamp on a neutral plinth, soft light, no people.", visualTemplate: "brand-led" });
});

describe("Image template direction", () => {
  it("loads six original previews without generating images or enabling overlay text", async () => {
    const p = props();
    render(<ImageTemplateChooser {...p} />);
    await screen.findByRole("button", { name: /Editorial still life/ });
    expect(screen.getByRole("group", { name: "Image templates" }).querySelectorAll("button")).toHaveLength(6);
    fireEvent.click(screen.getByRole("button", { name: /Quote \/ insight/ }));
    expect(p.onTemplateChange).toHaveBeenCalledWith("quote-insight");
    expect(planImageScene).not.toHaveBeenCalled();
    expect(p.onSceneChange).not.toHaveBeenCalled();
  });

  it("plans from current copy and returns an editable scene", async () => {
    const p = props();
    render(<ImageTemplateChooser {...p} />);
    await waitFor(() => expect((screen.getByRole("button", { name: "Plan scene with AI" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Plan scene with AI" }));
    await waitFor(() => expect(p.onSceneChange).toHaveBeenCalledWith(expect.stringContaining("ceramic lamp")));
    expect(planImageScene).toHaveBeenCalledWith("ws", { ...context, visualTemplate: "brand-led", scene: "" }, undefined, expect.any(AbortSignal));
    fireEvent.change(screen.getByLabelText("Scene to create"), { target: { value: "My exact scene" } });
    expect(p.onSceneChange).toHaveBeenCalledWith("My exact scene");
  });

  it("does not replace edits when a stale plan resolves", async () => {
    let resolve!: (result: ImageSceneResult) => void;
    vi.mocked(planImageScene).mockReturnValue(new Promise(done => { resolve = done; }));
    const p = props();
    const { rerender } = render(<ImageTemplateChooser {...p} />);
    await waitFor(() => expect((screen.getByRole("button", { name: "Plan scene with AI" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Plan scene with AI" }));
    rerender(<ImageTemplateChooser {...p} context={{ ...context, caption: "A changed post" }} />);
    resolve({ scene: "Outdated scene", visualTemplate: "brand-led" });
    await waitFor(() => expect(p.onPlanningChange).toHaveBeenLastCalledWith(false));
    expect(p.onSceneChange).not.toHaveBeenCalled();
  });

  it("shows honest errors and retries without substituting a scene", async () => {
    vi.mocked(planImageScene).mockRejectedValueOnce(new Error("offline"));
    const p = props();
    render(<ImageTemplateChooser {...p} />);
    await waitFor(() => expect((screen.getByRole("button", { name: "Plan scene with AI" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Plan scene with AI" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Your edits are kept");
    expect(p.onSceneChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Retry scene" }));
    await waitFor(() => expect(p.onSceneChange).toHaveBeenCalledTimes(1));
  });

  it("requires a real photo for product spotlight", async () => {
    render(<ImageTemplateChooser {...props()} value="product-spotlight" />);
    await waitFor(() => expect((screen.getByRole("button", { name: "Plan scene with AI" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Plan scene with AI" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Add a product photo");
    expect(planImageScene).not.toHaveBeenCalled();
  });

  it("allows retrying a failed catalogue and respects disabled state", async () => {
    vi.mocked(getImageTemplates).mockRejectedValueOnce(new Error("offline"));
    const p = props();
    const { rerender } = render(<ImageTemplateChooser {...p} />);
    fireEvent.click(await screen.findByRole("button", { name: "Retry templates" }));
    await screen.findByRole("button", { name: /Editorial still life/ });
    rerender(<ImageTemplateChooser {...p} disabled />);
    expect((screen.getByLabelText("Scene to create") as HTMLTextAreaElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /Editorial still life/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});

afterEach(cleanup);