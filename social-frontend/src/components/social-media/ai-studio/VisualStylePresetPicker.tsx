"use client";

import { Check, Sparkles } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  VISUAL_STYLE_PRESETS,
  type VisualStylePresetId,
} from "@/data/visual-style-presets";

type Props = {
  value: VisualStylePresetId;
  recommended?: VisualStylePresetId;
  disabled?: boolean;
  onChange: (value: VisualStylePresetId) => void;
};

export default function VisualStylePresetPicker({
  value,
  recommended = "clean_professional",
  disabled = false,
  onChange,
}: Props) {
  return (
    <fieldset className="space-y-2.5" disabled={disabled}>
      <div>
        <legend className="text-sm font-semibold text-foreground">Choose a visual template</legend>
        <p className="mt-0.5 text-xs text-muted-foreground">
          The template controls the finish. Your post still determines what appears in the image.
        </p>
      </div>
      <div
        role="radiogroup"
        aria-label="Visual template"
        className="grid grid-cols-2 gap-2.5 lg:grid-cols-3"
      >
        {VISUAL_STYLE_PRESETS.map((preset) => {
          const selected = preset.id === value;
          const isRecommended = preset.id === recommended;
          return (
            <button
              key={preset.id}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              onClick={() => onChange(preset.id)}
              className={cn(
                "group overflow-hidden rounded-xl border-2 bg-card text-left shadow-sm transition",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
                selected
                  ? "border-primary ring-1 ring-primary/20"
                  : "border-border hover:border-primary/55 hover:shadow-md",
                disabled && "cursor-not-allowed opacity-60",
              )}
            >
              <div className="relative aspect-square overflow-hidden bg-muted">
                <img
                  src={preset.previewUrl}
                  alt=""
                  className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
                />
                <div
                  className={cn(
                    "absolute inset-0",
                    preset.foreground === "light"
                      ? "bg-gradient-to-r from-black/70 via-black/15 to-transparent"
                      : "bg-gradient-to-r from-white/80 via-white/20 to-transparent",
                  )}
                />
                {isRecommended && (
                  <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-primary px-2 py-1 text-[9px] font-bold uppercase tracking-wide text-primary-foreground shadow">
                    <Sparkles className="h-2.5 w-2.5" /> Recommended
                  </span>
                )}
                {selected && (
                  <span className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-primary text-primary-foreground shadow">
                    <Check className="h-3.5 w-3.5" />
                  </span>
                )}
                <div
                  className={cn(
                    "absolute bottom-3 left-3 max-w-[72%] text-[clamp(0.72rem,1.5vw,1rem)] font-black uppercase leading-[0.95] tracking-tight",
                    preset.foreground === "light" ? "text-white" : "text-slate-900",
                  )}
                >
                  {preset.sampleHeadline}
                </div>
              </div>
              <div className={cn("space-y-1 p-2.5", selected && "bg-primary/5")}>
                <div className="text-xs font-semibold text-foreground">{preset.name}</div>
                <div className="text-[11px] leading-snug text-muted-foreground">{preset.description}</div>
              </div>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
