import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import adminApi from "@/api/endpoints/admin.api";
import type { LaunchCutOrder, LaunchCutOrderList, LaunchCutOverview } from "@/types/admin";
import AdminLaunchCut from "./AdminLaunchCut";
import { dueLabel, formatMoney } from "./launchcut/format";

const auth = vi.hoisted(() => ({ user: { id: "admin", isPlatformAdmin: true } as { id: string; isPlatformAdmin: boolean } | null }));
vi.mock("@/store/hooks", () => ({ useAppSelector: (selector: (state: unknown) => unknown) => selector({ auth: { user: auth.user, accessToken: "token" } }) }));
vi.mock("@/api/endpoints/admin.api", () => ({
  default: {
    getLaunchCutOverview: vi.fn(),
    listLaunchCutOrders: vi.fn(),
    updateContact: vi.fn(),
    getContactAttachmentDownload: vi.fn(),
    getLaunchCutPricing: vi.fn(),
  },
}));
vi.mock("recharts", () => {
  const Container = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  const Empty = () => null;
  return {
    ResponsiveContainer: Container, BarChart: Container, CartesianGrid: Empty, Legend: Empty, Tooltip: Empty, XAxis: Empty, YAxis: Empty,
    Bar: ({ name }: { name: string }) => <span>{`chart:${name}`}</span>,
  };
});

const overview: LaunchCutOverview = {
  generatedAt: "2026-12-17T08:00:00Z",
  revenueAllTime: [{ currency: "USD", paidMinor: 29700, orders: 3, averageMinor: 9900 }, { currency: "INR", paidMinor: 829900, orders: 1, averageMinor: 829900 }],
  revenue30d: [{ currency: "USD", paidMinor: 19800, orders: 2, averageMinor: 9900 }, { currency: "INR", paidMinor: 829900, orders: 1, averageMinor: 829900 }],
  paidAllTime: 4, paid30d: 3, checkoutsAllTime: 10, checkouts30d: 6,
  pendingCheckouts: 5, abandonedCheckouts: 2, failedPayments: 1,
  conversion30d: 0.5, conversionAllTime: 0.4,
  pipeline: { new: 1, inProgress: 2, resolved: 1 },
  attention: { overdue: 2, dueSoon: 1, notStarted: 1 },
  files: { ordersWithFiles: 2, ordersWithNotes: 3, totalFiles: 5, totalBytes: 12 * 1024 * 1024 },
  funnel30d: { pageViews: 480, checkoutClicks: 64, checkoutsStarted: 6, paid: 3 },
  daily: Array.from({ length: 30 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, "0")}`, pageViews: 5, checkouts: i === 29 ? 2 : 0, paid: i === 29 ? 1 : 0, revenueUsdMinor: i === 29 ? 9900 : 0, revenueInrMinor: 0 })),
};

const order: LaunchCutOrder = {
  id: "contact-1", orderRef: "LC-948A1996", name: "Guraka Sainath", email: "sainath@example.com",
  productUrl: "https://app.acme.io", notes: "Open with the dashboard.\nTone: friendly.",
  attachments: [
    { id: "att-1", filename: "brand-guidelines.pdf", sizeBytes: 307_200, contentType: "application/pdf", uploadedAt: "2026-12-17T08:00:00Z" },
    { id: "att-2", filename: "logo.png", sizeBytes: 40_960, contentType: "image/png" },
  ],
  attachmentBytes: 348_160, status: "new", paymentStatus: "paid",
  payment: { id: "pay-1", status: "paid", amountMinor: 9900, listPriceMinor: 9900, discountMinor: 0, currency: "USD", providerOrderId: "order_Qx9876", providerPaymentId: "pay_QxY12345", createdAt: "2026-12-14T08:00:00Z", paidAt: "2026-12-14T08:05:00Z" },
  dueAt: "2026-12-16T08:05:00Z", overdue: true, dueSoon: false, abandoned: false,
  createdAt: "2026-12-14T08:00:00Z", updatedAt: "2026-12-14T08:05:00Z",
};
const pendingOrder: LaunchCutOrder = {
  ...order, id: "contact-2", orderRef: "LC-11112222", name: "Pending Pat", email: "pat@example.com", notes: null,
  attachments: [], attachmentBytes: 0, paymentStatus: "pending", status: "new", overdue: false, dueAt: null, abandoned: true,
  payment: { id: "pay-2", status: "pending", amountMinor: 829900, listPriceMinor: 829900, discountMinor: 0, currency: "INR", providerOrderId: "order_pend", providerPaymentId: null, createdAt: "2026-12-10T08:00:00Z", paidAt: null },
};
const list = (items: LaunchCutOrder[] = [order, pendingOrder]): LaunchCutOrderList => ({ items, total: items.length, page: 1, pageSize: 20, totalPages: 1 });

async function openTab(name: string) {
  await userEvent.setup().click(screen.getByRole("tab", { name }));
}

beforeEach(() => {
  vi.resetAllMocks();
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
  window.HTMLElement.prototype.hasPointerCapture = () => false;
  window.HTMLElement.prototype.setPointerCapture = vi.fn();
  window.HTMLElement.prototype.releasePointerCapture = vi.fn();
  auth.user = { id: "admin", isPlatformAdmin: true };
  vi.mocked(adminApi.getLaunchCutOverview).mockResolvedValue(overview);
  vi.mocked(adminApi.listLaunchCutOrders).mockResolvedValue(list());
  vi.mocked(adminApi.updateContact).mockResolvedValue({ id: "contact-1", type: "launchcut", name: "x", email: "x", company: null, message: "", status: "in_progress", createdAt: "", updatedAt: "2026-12-17T09:00:00Z" });
  vi.mocked(adminApi.getLaunchCutPricing).mockResolvedValue({ priceUsdCents: 9900, priceInrPaise: 829900, defaultCurrency: "USD", isOverride: false, envPriceUsdCents: 9900, envPriceInrPaise: 829900 });
});
afterEach(cleanup);

describe("AdminLaunchCut", () => {
  it("requires a platform administrator", () => {
    auth.user = { id: "u", isPlatformAdmin: false };
    render(<AdminLaunchCut />);
    expect(screen.getByRole("alert").textContent).toMatch(/Platform administrator access is required/);
    expect(adminApi.getLaunchCutOverview).not.toHaveBeenCalled();
  });

  it("shows revenue in each currency, conversion, funnel, pipeline and customer files on the overview", async () => {
    render(<AdminLaunchCut />);
    expect(await screen.findByText("$198")).toBeTruthy();
    expect(screen.getAllByText("₹8,299").length).toBeGreaterThan(0);
    expect(screen.getByText("$297")).toBeTruthy(); // all time
    expect(screen.getByText("50%")).toBeTruthy(); // 30d conversion
    expect(screen.getByText(/All time 40%/)).toBeTruthy();
    expect(screen.getByText("480")).toBeTruthy(); // page views in funnel
    expect(screen.getByText(/12\.0 MB · 2 orders/)).toBeTruthy();
    expect(screen.getByText(/3 paid orders have notes/)).toBeTruthy();
    expect(screen.getByText("In production").nextElementSibling?.textContent).toBe("2");
    expect(screen.getByText("To do").nextElementSibling?.textContent).toBe("1");
    expect(screen.getByText("Delivered").nextElementSibling?.textContent).toBe("1");
    expect(screen.getByText("chart:Paid")).toBeTruthy();
  });

  it("jumps from an attention tile to the filtered orders list", async () => {
    render(<AdminLaunchCut />);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Overdue: 2. View orders" }));
    await waitFor(() => expect(adminApi.listLaunchCutOrders).toHaveBeenCalledWith(expect.objectContaining({ attention: "overdue", page: 1 }), expect.any(AbortSignal)));
    expect(await screen.findByText("Guraka Sainath")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Orders" }).getAttribute("aria-selected")).toBe("true");
  });

  it("shows every order detail: payment, delivery window, notes and attachments", async () => {
    render(<AdminLaunchCut />);
    await openTab("Orders");
    expect(await screen.findByText("Guraka Sainath")).toBeTruthy();
    const card = screen.getByText("Guraka Sainath").closest("[class*='space-y-5']") as HTMLElement;
    expect(within(card).getByText("LC-948A1996")).toBeTruthy();
    expect(within(card).getAllByText("Paid").length).toBe(2); // status chip + payment section
    expect(within(card).getAllByText("To do").length).toBeGreaterThan(0);
    expect(within(card).getByText(/^Overdue by/)).toBeTruthy();
    expect(within(card).getByText("pay_QxY12345")).toBeTruthy();
    expect(within(card).getByText("order_Qx9876")).toBeTruthy();
    expect(within(card).getAllByText(/\$99/).length).toBeGreaterThan(0);
    expect(within(card).getByRole("link", { name: /app\.acme\.io/ }).getAttribute("href")).toBe("https://app.acme.io");
    expect(within(card).getByText(/Open with the dashboard\./).textContent).toContain("Tone: friendly.");
    expect(within(card).getByText(/Attachments \(2\)/)).toBeTruthy();
    expect(within(card).getByText(/340\.0 KB|340 KB|348 KB/)).toBeTruthy();
    expect(within(card).getByText("brand-guidelines.pdf")).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Download logo.png" })).toBeTruthy();
    const pending = screen.getByText("Pending Pat").closest("[class*='space-y-5']") as HTMLElement;
    expect(within(pending).getByText("Abandoned")).toBeTruthy();
    expect(within(pending).getByText("No notes provided.")).toBeTruthy();
    expect(within(pending).getByText("No files uploaded.")).toBeTruthy();
    expect(within(pending).getByText(/48-hour delivery window starts once payment is confirmed/)).toBeTruthy();
  });

  it("downloads an attachment through a signed link and reports failures", async () => {
    vi.mocked(adminApi.getContactAttachmentDownload).mockResolvedValueOnce({ url: "https://files.test/brand.pdf", filename: "brand-guidelines.pdf" });
    const assign = vi.fn();
    const original = window.location;
    Object.defineProperty(window, "location", { configurable: true, value: { ...original, assign } });
    try {
      render(<AdminLaunchCut />);
      await openTab("Orders");
      fireEvent.click(await screen.findByRole("button", { name: "Download brand-guidelines.pdf" }));
      await waitFor(() => expect(assign).toHaveBeenCalledWith("https://files.test/brand.pdf"));
      expect(adminApi.getContactAttachmentDownload).toHaveBeenCalledWith("contact-1", "att-1");

      vi.mocked(adminApi.getContactAttachmentDownload).mockRejectedValueOnce(new Error("nope"));
      fireEvent.click(screen.getByRole("button", { name: "Download logo.png" }));
      expect((await screen.findByRole("alert")).textContent).toMatch(/Could not prepare logo\.png/);
    } finally {
      Object.defineProperty(window, "location", { configurable: true, value: original });
    }
  });

  it("saves the fulfilment status and refreshes the overview counts", async () => {
    render(<AdminLaunchCut />);
    await openTab("Orders");
    await screen.findByText("Guraka Sainath");
    const user = userEvent.setup();
    await user.click(screen.getByRole("combobox", { name: "Status for Guraka Sainath" }));
    await user.click(screen.getByRole("option", { name: "In production" }));
    await user.click(screen.getByRole("button", { name: "Save status for Guraka Sainath" }));
    await waitFor(() => expect(adminApi.updateContact).toHaveBeenCalledWith("contact-1", { status: "in_progress" }));
    expect(await screen.findByText("Fulfilment status saved.")).toBeTruthy();
    await waitFor(() => expect(adminApi.getLaunchCutOverview).toHaveBeenCalledTimes(2));
  });

  it("searches and filters server-side", async () => {
    render(<AdminLaunchCut />);
    await openTab("Orders");
    await screen.findByText("Guraka Sainath");
    fireEvent.change(screen.getByLabelText("Search orders"), { target: { value: "pay_QxY" } });
    await waitFor(() => expect(adminApi.listLaunchCutOrders).toHaveBeenLastCalledWith(expect.objectContaining({ search: "pay_QxY", page: 1 }), expect.any(AbortSignal)));
    const user = userEvent.setup();
    await user.click(screen.getByRole("combobox", { name: "Filter payment" }));
    await user.click(screen.getByRole("option", { name: "Paid" }));
    await waitFor(() => expect(adminApi.listLaunchCutOrders).toHaveBeenLastCalledWith(expect.objectContaining({ payment: "paid", search: "pay_QxY" }), expect.any(AbortSignal)));
  });

  it("lists payments with Razorpay references in the Payments tab", async () => {
    render(<AdminLaunchCut />);
    await openTab("Payments");
    const table = await screen.findByRole("region", { name: "LaunchCut payments" });
    expect(within(table).getByText("pay_QxY12345")).toBeTruthy();
    expect(within(table).getByText("order_pend")).toBeTruthy();
    expect(within(table).getByText("₹8,299")).toBeTruthy();
    expect(within(table).getByText("Abandoned")).toBeTruthy();
    expect(within(table).getAllByRole("row")).toHaveLength(3);
  });

  it("shows empty and error states", async () => {
    vi.mocked(adminApi.listLaunchCutOrders).mockResolvedValue(list([]));
    render(<AdminLaunchCut />);
    await openTab("Orders");
    expect(await screen.findByText("No orders found")).toBeTruthy();
    expect(screen.getByText(/Orders appear here as soon as someone starts checkout/)).toBeTruthy();
  });

  it("offers a retry when analytics fail to load", async () => {
    vi.mocked(adminApi.getLaunchCutOverview).mockRejectedValueOnce(new Error("down"));
    render(<AdminLaunchCut />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/LaunchCut analytics could not be loaded/);
    fireEvent.click(screen.getByRole("button", { name: "Retry LaunchCut analytics" }));
    expect(await screen.findByText("$198")).toBeTruthy();
  });

  it("embeds pricing controls in the Pricing tab", async () => {
    render(<AdminLaunchCut />);
    await openTab("Pricing");
    await waitFor(() => expect(adminApi.getLaunchCutPricing).toHaveBeenCalled());
  });
});

describe("launchcut formatting", () => {
  it("formats minor units per currency", () => {
    expect(formatMoney(9900, "USD")).toBe("$99");
    expect(formatMoney(9950, "USD")).toBe("$99.50");
    expect(formatMoney(829900, "INR")).toBe("₹8,299");
  });
  it("describes delivery countdowns", () => {
    const now = Date.parse("2026-12-17T12:00:00Z");
    expect(dueLabel("2026-12-17T17:00:00Z", now)).toBe("Due in 5h");
    expect(dueLabel("2026-12-14T12:00:00Z", now)).toBe("Overdue by 3d");
    expect(dueLabel("2026-12-17T11:30:00Z", now)).toBe("Overdue by 30m");
    expect(dueLabel(null, now)).toBeNull();
  });
});
