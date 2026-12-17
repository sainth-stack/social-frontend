import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type ChipTone = "green" | "amber" | "red" | "blue" | "slate";

const tones: Record<ChipTone, string> = {
  green: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  amber: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  red: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400",
  blue: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-400",
  slate: "border-border bg-muted/60 text-muted-foreground",
};

export function Chip({ tone = "slate", children, className }: { tone?: ChipTone; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium", tones[tone], className)}>
      {children}
    </span>
  );
}
