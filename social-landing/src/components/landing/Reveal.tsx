"use client";
import type { ElementType, ReactNode } from "react";
import { useInView } from "@/hooks/use-in-view";

export type RevealDelay = 0 | 100 | 150 | 200 | 250 | 300 | 400 | 500;
export type RevealDirection = "up" | "left" | "right" | "scale";

type RevealProps = {
  as?: ElementType;
  children: ReactNode;
  className?: string;
  direction?: RevealDirection;
  delay?: RevealDelay;
  id?: string;
  "aria-labelledby"?: string;
};

export function Reveal({
  as: Tag = "div",
  children,
  className = "",
  direction = "up",
  delay = 0,
  id,
  "aria-labelledby": ariaLabelledby,
}: RevealProps) {
  const { ref, inView } = useInView();

  const dirClass =
    direction === "left"
      ? "reveal-left"
      : direction === "right"
        ? "reveal-right"
        : direction === "scale"
          ? "reveal-scale"
          : "";

  const delayClass = delay > 0 ? `reveal-delay-${delay}` : "";

  const classes = ["reveal", dirClass, delayClass, inView ? "is-visible" : "", className]
    .filter(Boolean)
    .join(" ");

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const AnyTag = Tag as any;
  return (
    <AnyTag ref={ref} id={id} aria-labelledby={ariaLabelledby} className={classes}>
      {children}
    </AnyTag>
  );
}
