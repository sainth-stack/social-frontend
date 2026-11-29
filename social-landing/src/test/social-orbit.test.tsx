import { fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SocialOrbit } from "@/components/landing/SocialOrbit";
import HomePage from "@/app/page";

describe("Social orbit", () => {
  it("shows all channel names without status badges or fake connect controls", () => {
    render(<SocialOrbit />);
    const channels = screen.getByRole("list", { name: "Social channels" });
    expect(within(channels).getAllByRole("listitem")).toHaveLength(8);
    expect(channels).not.toHaveTextContent(/available now|coming soon/i);
    expect(channels.querySelector("a,button")).toBeNull();
  });

  it("animates channel badges along the orbit while keeping labels upright", () => {
    const css = readFileSync(join(process.cwd(), "src/styles.css"), "utf8");
    expect(css).toContain("offset-path: circle(43% at 50% 50%)");
    expect(css).toContain("offset-rotate: 0deg");
    expect(css).toContain("animation: orbit-channel-travel 48s linear infinite");
    expect(css).toContain("@keyframes orbit-breathe");
  });

  it("supports pausing and resuming decorative motion", () => {
    const { container } = render(<SocialOrbit />);
    fireEvent.click(screen.getByRole("button", { name: "Pause social animation" }));
    expect(container.querySelector("figure")).toHaveAttribute("data-paused", "true");
    fireEvent.click(screen.getByRole("button", { name: "Play social animation" }));
    expect(container.querySelector("figure")).toHaveAttribute("data-paused", "false");
  });

  it("disables animation for reduced motion", () => {
    const css = readFileSync(join(process.cwd(), "src/styles.css"), "utf8");
    expect(css).toMatch(/@media\(prefers-reduced-motion:reduce\)\s*\{\s*\.social-orbit \*\s*\{\s*animation: none !important/);
  });

  it("keeps the main planner closed by default with its content preserved", () => {
    const { container } = render(<HomePage />);
    const planner = container.querySelector("#weekly-planner .planner-disclosure")!;
    expect(planner).not.toHaveAttribute("open");
    expect(planner).toHaveTextContent("Caption (editable)");
    expect(container.querySelectorAll("#faq .faq-item")).toHaveLength(6);
    expect(container.querySelectorAll("main > section")).toHaveLength(9);
  });
});