"use client";

import { useEffect, useRef, useState } from "react";
import { getImageTemplates, planImageScene } from "@/api/endpoints/social-media.api";
import type { ImageScenePayload, VisualTemplate, VisualTemplateId } from "@/types/social-media.types";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { clipboardImageFiles } from "./studioHelpers";

function TemplatePreview({ id }: { id: VisualTemplateId }) {
  const geometric = id === "concept-illustration" || id === "brand-led";
  return <svg viewBox="0 0 160 90" className="w-full rounded-md bg-muted" aria-hidden="true"><rect x="12" y="12" width="136" height="66" rx="8" className="fill-background" /><circle cx={geometric ? 60 : 110} cy="43" r="23" className="fill-primary/15" />{id === "product-spotlight" ? <><ellipse cx="80" cy="69" rx="25" ry="5" className="fill-primary/10" /><rect x="66" y="29" width="28" height="37" rx="6" className="fill-primary/70" /><rect x="72" y="23" width="16" height="8" rx="2" className="fill-primary" /></> : id === "quote-insight" ? <><path d="M28 34h17v18H30V42h-5z M49 34h17v18H51V42h-5z" className="fill-primary/70" /><path d="M29 64h70" className="stroke-primary/40" strokeWidth="4" /></> : id === "announcement" ? <><rect x="27" y="28" width="58" height="8" rx="4" className="fill-primary/80" /><rect x="27" y="43" width="42" height="5" rx="2" className="fill-primary/30" /><rect x="27" y="57" width="28" height="9" rx="4" className="fill-primary/60" /></> : <><rect x="64" y="29" width="37" height="37" rx={geometric ? 9 : 2} transform="rotate(-12 80 46)" className="fill-primary/65" /><circle cx="107" cy="57" r="13" className="fill-primary/30" /></>}</svg>;
}

export function ImageTemplateChooser({ workspaceId, value, scene, context, disabled, onTemplateChange, onSceneChange, onPlanningChange, onFiles }: {
  workspaceId: string; value: VisualTemplateId; scene: string; context: Omit<ImageScenePayload, "visualTemplate" | "scene">; disabled: boolean;
  onTemplateChange: (value: VisualTemplateId) => void; onSceneChange: (value: string) => void; onPlanningChange: (value: boolean) => void;
  onFiles?: (files: File[]) => void;
}) {
  const [templates, setTemplates] = useState<VisualTemplate[]>([]);
  const [catalogError, setCatalogError] = useState("");
  const [planError, setPlanError] = useState("");
  const [loading, setLoading] = useState(true);
  const [planning, setPlanning] = useState(false);
  const [reload, setReload] = useState(0);
  const token = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const currentKey = JSON.stringify({ workspaceId, value, scene, context });
  const latestKey = useRef(currentKey);
  latestKey.current = currentKey;
  const planningChange = useRef(onPlanningChange);
  planningChange.current = onPlanningChange;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setCatalogError("");
    setTemplates([]);
    getImageTemplates(workspaceId, controller.signal).then(items => {
      if (!controller.signal.aborted) {
        if (!Array.isArray(items) || !items.length) throw new Error("Templates unavailable");
        setTemplates(items);
      }
    }).catch(() => { if (!controller.signal.aborted) setCatalogError("We couldn't load image templates. Please retry."); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [workspaceId, reload]);

  useEffect(() => {
    token.current += 1;
    abort.current?.abort();
    setPlanning(false);
    planningChange.current(false);
    setPlanError("");
    return () => { token.current += 1; abort.current?.abort(); planningChange.current(false); };
  }, [currentKey]);

  async function plan() {
    if (planning || disabled) return;
    if (value === "product-spotlight" && !context.productAssetId) { setPlanError("Add a product photo below to use Product spotlight."); return; }
    const requestToken = ++token.current;
    const key = latestKey.current;
    const controller = new AbortController();
    abort.current?.abort();
    abort.current = controller;
    setPlanning(true);
    onPlanningChange(true);
    setPlanError("");
    try {
      const result = await planImageScene(workspaceId, { ...context, visualTemplate: value, scene }, undefined, controller.signal);
      if (requestToken !== token.current || key !== latestKey.current || controller.signal.aborted) return;
      if (!result.scene?.trim() || result.visualTemplate !== value) throw new Error("Invalid scene");
      onSceneChange(result.scene);
    } catch (reason) {
      if (requestToken !== token.current || controller.signal.aborted) return;
      const detail = (reason as { response?: { data?: { detail?: { message?: string } } } }).response?.data?.detail;
      setPlanError(detail?.message || "We couldn't plan the scene. Your edits are kept. Please retry.");
    } finally {
      if (requestToken === token.current) { setPlanning(false); onPlanningChange(false); }
    }
  }

  return <section aria-label="Image direction" className="space-y-4">
    <div><h3 className="text-sm font-semibold">Choose a visual direction</h3><p className="mt-1 text-xs text-muted-foreground">Style previews, not generated images. Every direction is people-free.</p></div>
    {loading && <p role="status" className="text-sm text-muted-foreground">Loading image templates…</p>}
    {catalogError && <div role="alert" className="text-sm text-destructive">{catalogError}<Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => setReload(count => count + 1)}>Retry templates</Button></div>}
    <div role="group" aria-label="Image templates" className="grid grid-cols-2 gap-2 sm:grid-cols-3">{templates.map(template => <button key={template.id} type="button" disabled={disabled || planning} aria-pressed={value === template.id} onClick={() => onTemplateChange(template.id)} className={cn("rounded-lg border p-2 text-left transition-colors disabled:opacity-50", value === template.id ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border hover:border-primary/50")}><TemplatePreview id={template.id} /><span className="mt-2 block text-xs font-semibold">{template.name}</span><span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{template.description}</span></button>)}</div>
    <div className="space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><Label htmlFor="studio-art-direction">Scene to create</Label><Button type="button" size="sm" variant="outline" disabled={disabled || planning || loading || !!catalogError || !context.topic.trim()} onClick={() => void plan()}>{planning ? "Planning scene…" : planError ? "Retry scene" : scene.trim() ? "Refine scene with AI" : "Plan scene with AI"}</Button></div><Textarea id="studio-art-direction" value={scene} maxLength={600} rows={4} disabled={disabled || planning} placeholder="Describe the objects, setting and visual treatment, or ask AI to plan from your post." onChange={event => onSceneChange(event.target.value)} onPaste={event => { const files = clipboardImageFiles(event.clipboardData); if (files.length && onFiles) { event.preventDefault(); onFiles(files); } }} /><p className="text-xs text-muted-foreground">Edit before generating. No people, faces, hands or silhouettes. Scene planning uses one AI text generation; image creation uses your image allowance.</p>{planError && <p role="alert" className="text-sm text-destructive">{planError}</p>}</div>
  </section>;
}