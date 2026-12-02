import { fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { SiteHeader } from "@/components/landing/SiteHeader";

describe("Product navigation", () => {
  it("uses simple route links instead of an oversized dropdown", () => {
    render(<SiteHeader />);
    const main = screen.getByRole("navigation", { name: "Main" });
    expect(within(main).getByRole("link", { name: "Features" })).toHaveAttribute("href", "/features");
    expect(within(main).getByRole("link", { name: "Pricing" })).toHaveAttribute("href", "/pricing");
    expect(within(main).getByRole("link", { name: "How it works" })).toHaveAttribute("href", "/#how-it-works");
    expect(within(main).getByRole("link", { name: "Contact" })).toHaveAttribute("href", "/contact");
    expect(screen.queryByRole("button", { name: "Features" })).toBeNull();
    expect(screen.getByRole("link", { name: "Sign in" })).toBeInTheDocument();
  });
  it("opens an accessible mobile drawer and closes it explicitly", async () => {
    render(<SiteHeader />);
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("navigation", { name: "Mobile" })).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Contact" })).toHaveAttribute("href", "/contact");
    fireEvent.click(within(dialog).getByRole("button", { name: "Close menu" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});