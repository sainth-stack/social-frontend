import { cleanup, render, screen } from "@testing-library/react";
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
    expect(screen.getByRole("radio", { name: /Clean & Professional/ }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Recommended")).toBeTruthy();

    await user.click(screen.getByRole("radio", { name: /Warm & Organic/ }));
    expect(onChange).toHaveBeenCalledWith("warm_organic");
  });
});
