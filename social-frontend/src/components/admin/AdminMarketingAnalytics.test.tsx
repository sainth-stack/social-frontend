import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { axe } from "vitest-axe";
import type { MarketingAnalytics } from "@/types/admin";
import AdminMarketingAnalytics from "./AdminMarketingAnalytics";

const auth = vi.hoisted(() => ({ user: { id: "admin", isPlatformAdmin: true }, token: "session-a", stored: "session-a" }));
const adminMocks = vi.hoisted(() => ({
  getMarketingAnalytics: vi.fn(),
  listContacts: vi.fn(),
}));
vi.mock("@/store/hooks", () => ({ useAppSelector: (selector: (state: unknown) => unknown) => selector({ auth: { user: auth.user, accessToken: auth.token } }) }));
vi.mock("@/lib/auth/session", () => ({ getStoredAccessToken: () => auth.stored }));
vi.mock("@/api/endpoints/admin.api", () => ({ default: adminMocks }));

const site = {
  pageViews: 1000,
  signupClicks: 40,
  contactClicks: 17,
  submissions: 9,
  paidOrders: 3,
};

const analytics: MarketingAnalytics = {
  pageViews30d: 1234,
  signupClicks30d: 40,
  contactClicks30d: 17,
  contacts30d: 9,
  enquiries30d: 6,
  launchcutOrders30d: 3,
  launchcutPaid30d: 3,
  earnedVoice: { ...site, submissions: 6, paidOrders: 0 },
  launchCut: { pageViews: 234, signupClicks: 0, contactClicks: 5, submissions: 3, paidOrders: 3 },
  newContacts: 12,
  inProgressContacts: 5,
  resolvedContacts: 28,
  enquiryStatus: { new: 9, inProgress: 3, resolved: 20 },
  launchcutStatus: { new: 3, inProgress: 2, resolved: 8 },
  daily: [{
    date: "2026-10-23",
    pageViews: 100,
    signupClicks: 4,
    contactClicks: 2,
    contacts: 1,
    enquiries: 1,
    launchcutOrders: 0,
    launchcutPaid: 0,
    earnedVoice: { pageViews: 80, signupClicks: 4, contactClicks: 2, submissions: 1, paidOrders: 0 },
    launchCut: { pageViews: 20, signupClicks: 0, contactClicks: 0, submissions: 0, paidOrders: 0 },
  }],
};

beforeEach(() => {
  vi.resetAllMocks();
  auth.user = { id: "admin", isPlatformAdmin: true }; auth.token = "session-a"; auth.stored = "session-a";
  adminMocks.getMarketingAnalytics.mockResolvedValue(analytics);
  adminMocks.listContacts.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 25, totalPages: 1 });
});
afterEach(cleanup);

describe("AdminMarketingAnalytics", () => {
  it("shows a loading state without invented totals", () => {
    adminMocks.getMarketingAnalytics.mockReturnValue(new Promise(() => {}));
    render(<AdminMarketingAnalytics />);
    expect(screen.getByRole("status", { name: "Loading marketing analytics" })).toBeTruthy();
    expect(screen.queryByText("EarnedVoice landing")).toBeNull();
  });

  it("renders property tabs and LaunchCut totals", async () => {
    render(<AdminMarketingAnalytics />);
    fireEvent.click(await screen.findByRole("tab", { name: "LaunchCut" }));
    await waitFor(() => {
      expect(screen.getByRole("region", { name: "Daily marketing totals" })).toBeTruthy();
    });
    const table = screen.getByRole("region", { name: "Daily marketing totals" });
    expect(within(table).getByRole("columnheader", { name: "Paid" })).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: "Checkout starts" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open submissions" }).getAttribute("href")).toContain("/admin/contacts");
  });

  it("does not display totals on failure and supports retry", async () => {
    adminMocks.getMarketingAnalytics.mockRejectedValueOnce(new Error("Offline"));
    render(<AdminMarketingAnalytics />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText("EarnedVoice landing")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry marketing analytics" }));
    expect(await screen.findByRole("heading", { name: "EarnedVoice landing" })).toBeTruthy();
    expect(adminMocks.getMarketingAnalytics).toHaveBeenCalledTimes(2);
  });

  it("shows an empty state for zero activity", async () => {
    const emptyDay = {
      date: "2026-10-23",
      pageViews: 0,
      signupClicks: 0,
      contactClicks: 0,
      contacts: 0,
      enquiries: 0,
      launchcutOrders: 0,
      launchcutPaid: 0,
      earnedVoice: { pageViews: 0, signupClicks: 0, contactClicks: 0, submissions: 0, paidOrders: 0 },
      launchCut: { pageViews: 0, signupClicks: 0, contactClicks: 0, submissions: 0, paidOrders: 0 },
    };
    adminMocks.getMarketingAnalytics.mockResolvedValue({
      pageViews30d: 0,
      signupClicks30d: 0,
      contactClicks30d: 0,
      contacts30d: 0,
      enquiries30d: 0,
      launchcutOrders30d: 0,
      launchcutPaid30d: 0,
      earnedVoice: emptyDay.earnedVoice,
      launchCut: emptyDay.launchCut,
      enquiryStatus: { new: 0, inProgress: 0, resolved: 0 },
      launchcutStatus: { new: 0, inProgress: 0, resolved: 0 },
      newContacts: 0,
      inProgressContacts: 0,
      resolvedContacts: 0,
      daily: [emptyDay],
    });
    render(<AdminMarketingAnalytics />);
    expect(await screen.findByText(/No activity for this property/i)).toBeTruthy();
  });

  it("has accessible summary markup", async () => {
    const { container } = render(<AdminMarketingAnalytics />);
    await screen.findByRole("heading", { name: "EarnedVoice landing" });
    expect((await axe(container, { rules: { "color-contrast": { enabled: false } } })).violations).toEqual([]);
  });

  it("preserves stale totals on refresh failure", async () => {
    render(<AdminMarketingAnalytics />);
    await screen.findByText("1,000");
    adminMocks.getMarketingAnalytics.mockReturnValueOnce(new Promise((_, reject) => reject(new Error("Offline"))));
    fireEvent.click(screen.getByRole("button", { name: "Refresh marketing analytics" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("1,000")).toBeTruthy();
  });
});