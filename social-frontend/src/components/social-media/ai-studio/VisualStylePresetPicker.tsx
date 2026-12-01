"use client";

import { Check, Sparkles } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

import { cn } from "@/lib/utils";
import {
  VISUAL_STYLE_PRESETS,
  DEFAULT_VISUAL_TEMPLATE_COUNT,
  type VisualStylePreset,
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
  const [open, setOpen] = useState(false);
  const [disabledPreviously, setDisabledPreviously] = useState(disabled);
  if (disabled !== disabledPreviously) {
    setDisabledPreviously(disabled);
    if (disabled) setOpen(false);
  }
  const featured = VISUAL_STYLE_PRESETS.slice(0, DEFAULT_VISUAL_TEMPLATE_COUNT);
  const additional = VISUAL_STYLE_PRESETS.slice(DEFAULT_VISUAL_TEMPLATE_COUNT);
  const selectedAdditional = additional.find((preset) => preset.id === value);
  const renderChoice = (preset: VisualStylePreset, inDialog = false) => {
    const selected = preset.id === value;
    return (
      <button
        key={preset.id}
        type="button"
        role="radio"
        aria-checked={selected}
        aria-label={preset.name}
        tabIndex={selected || (!(inDialog ? additional : featured).some((item) => item.id === value) && (inDialog ? additional : featured)[0].id === preset.id) ? 0 : -1}
        disabled={disabled}
        onKeyDown={(event) => {
          const choices = inDialog ? additional : featured;
          const index = choices.findIndex((item) => item.id === preset.id);
          let next = index;
          if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % choices.length;
          else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + choices.length) % choices.length;
          else if (event.key === "Home") next = 0;
          else if (event.key === "End") next = choices.length - 1;
          else return;
          event.preventDefault();
          const buttons = event.currentTarget.closest('[role="radiogroup"]')?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
          buttons?.[next]?.focus();
          onChange(choices[next].id);
        }}
        onClick={() => { onChange(preset.id); if (inDialog) setOpen(false); }}
        className={cn(
          "group overflow-hidden rounded-xl border-2 bg-card text-left shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
          selected ? "border-primary ring-1 ring-primary/20" : "border-border hover:border-primary/55 hover:shadow-md",
          disabled && "cursor-not-allowed opacity-60",
        )}
      >
        <div className="relative aspect-[3/2] overflow-hidden bg-muted">
          <img src={preset.previewUrl} alt="" width={1536} height={1024} loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]" />
          {preset.id === recommended && <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-primary px-2 py-1 text-xs font-bold text-primary-foreground shadow"><Sparkles className="h-3 w-3" /> Brand default</span>}
          {selected && <span className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-primary text-primary-foreground shadow"><Check className="h-3.5 w-3.5" /></span>}
        </div>
        <div className={cn("p-2.5", selected && "bg-primary/5")}>
          <div className="text-xs font-semibold text-foreground">{preset.name}</div>
        </div>
      </button>
    );
  };
  return (
    <fieldset className="space-y-2.5" disabled={disabled}>
      <legend className="text-sm font-semibold text-foreground">Template</legend>
      <div
        role="radiogroup"
        aria-label="Visual template"
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3"
      >
        {featured.map((preset) => renderChoice(preset))}
      </div>
      {selectedAdditional && (
        <p className="text-xs text-muted-foreground" aria-live="polite">
          Selected: <span className="font-medium text-foreground">{selectedAdditional.name}</span>
        </p>
      )}
      <Dialog open={open && !disabled} onOpenChange={(next) => setOpen(next && !disabled)}>
        <DialogTrigger asChild>
          <Button type="button" variant="outline" size="sm" className="w-full sm:w-auto" disabled={disabled}>
            More templates ({additional.length})
          </Button>
        </DialogTrigger>
        <DialogContent className="max-w-5xl">
          <DialogHeader>
            <DialogTitle>More templates</DialogTitle>
            <DialogDescription>Pick a look. Your brief and copy shape the final image.</DialogDescription>
          </DialogHeader>
          <div role="radiogroup" aria-label="More visual templates" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {additional.map((preset) => renderChoice(preset, true))}
          </div>
        </DialogContent>
      </Dialog>
    </fieldset>
  );
}
