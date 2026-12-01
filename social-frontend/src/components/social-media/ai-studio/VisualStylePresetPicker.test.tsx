import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import VisualStylePresetPicker from "./VisualStylePresetPicker";

afterEach(cleanup);

describe("VisualStylePresetPicker", () => {
  it("renders rich preset choices and reports the selected preset", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <VisualStylePresetPicker
        value="clean_professional"
        recommended="clean_professional"
        onChange={onChange}
      />,
    );

    expect(screen.getAllByRole("radio")).toHaveLength(6);
    expect(screen.getByRole("radio", { name: /Marketing Hero Banner/ }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Brand default")).toBeTruthy();
    expect(screen.queryByText("Make your next move matter.")).toBeNull();
    for (const image of document.querySelectorAll("img")) {
      expect(image.getAttribute("width")).toBe("1536");
      expect(image.getAttribute("height")).toBe("1024");
      expect(image.getAttribute("src")).toMatch(/\?v=\d+/);
    }

    await user.click(screen.getByRole("radio", { name: /Social Promo & Announcement/ }));
    expect(onChange).toHaveBeenCalledWith("bold_vibrant");
  });

  it("keeps selection available by keyboard and blocks disabled changes", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(<VisualStylePresetPicker value="clean_professional" onChange={onChange} />);
    await user.tab();
    await user.keyboard("{Enter}");
    expect(onChange).toHaveBeenCalledWith("clean_professional");
    onChange.mockClear();
    rerender(<VisualStylePresetPicker value="clean_professional" onChange={onChange} disabled />);
    await user.click(screen.getByRole("radio", { name: /Brand Story & Editorial/ }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getAllByRole("radio").every((choice) => (choice as HTMLButtonElement).disabled)).toBe(true);
  });

  it("opens ten extra templates and retains an extra selection after closing", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(<VisualStylePresetPicker value="clean_professional" onChange={onChange} />);
    const trigger = screen.getByRole("button", { name: /Show more/ });
    await user.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "More visual templates" });
    expect(within(dialog).getAllByRole("radio")).toHaveLength(10);
    await user.click(within(dialog).getByRole("radio", { name: "Startup & Growth" }));
    expect(onChange).toHaveBeenCalledWith("startup_launch");
    expect(screen.queryByRole("dialog")).toBeNull();
    rerender(<VisualStylePresetPicker value="startup_launch" onChange={onChange} />);
    expect(screen.getByText("Selected: Startup & Growth")).toBeTruthy();
    await user.click(trigger);
    expect(screen.getByRole("radio", { name: "Startup & Growth" }).getAttribute("aria-checked")).toBe("true");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("closes the dialog when disabled and does not reopen it when enabled", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(<VisualStylePresetPicker value="clean_professional" onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: /Show more/ }));
    rerender(<VisualStylePresetPicker value="clean_professional" onChange={onChange} disabled />);
    expect(screen.queryByRole("dialog")).toBeNull();
    rerender(<VisualStylePresetPicker value="clean_professional" onChange={onChange} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("supports arrow navigation with a single tab stop per group", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<VisualStylePresetPicker value="clean_professional" onChange={onChange} />);
    expect(screen.getAllByRole("radio").filter((choice) => choice.tabIndex === 0)).toHaveLength(1);
    await user.tab();
    await user.keyboard("{ArrowRight}");
    expect(onChange).toHaveBeenLastCalledWith("bold_vibrant");
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "Social Promo & Announcement" }));
  });
});
