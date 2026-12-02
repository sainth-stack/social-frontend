import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { axe } from "vitest-axe";
import SocialDashboard from "./SocialDashboard";
import { useDashboardHome } from "@/hooks/useDashboardHome";

vi.mock("@/hooks/useDashboardHome", () => ({ useDashboardHome: vi.fn() }));
vi.mock("./NextWeekPanel", () => ({ NextWeekPanel: () => <section id="next-week" aria-label="Weekly ideas">Weekly ideas</section> }));
const home = { stats: { connectedAccounts: 2, expiredAccounts: 0, postsThisWeek: 8, totalReach: 12750, avgEngagementRate: .045, usage: { plan: "growth", postsThisMonth: { used: 18, limit: 100 }, accounts: { used: 2, limit: null }, templates: { used: 0, limit: null }, approvalWorkflow: true, brandVoice: true }, accounts: [{ id: "a", platform: "linkedin" as const, accountName: "Acme", tokenStatus: "active", followerCount: 0, isDefault: true }] }, activity: [], recommendations: [], scheduledPosts: [], summary: { scheduledCount: 0, publishedCount: 6, failedCount: 0, pendingApprovalCount: 0 } };
const reload = vi.fn();
function renderDashboard() {
  const store = configureStore({ reducer: { auth: () => ({ user: { workspaceId: "ws", name: "Alex Morgan" } }) } });
  return render(<Provider store={store}><SocialDashboard /></Provider>);
}
beforeEach(() => { vi.clearAllMocks(); vi.mocked(useDashboardHome).mockReturnValue({ data: { ...home, stats: { ...home.stats, accounts: home.stats.accounts.map(account => ({ ...account, tokenStatus: "active" as const })) } }, loading: false, refreshing: false, error: null, reload }); });
afterEach(cleanup);

describe("Planning-first dashboard", () => {
  it("keeps one heading and makes next week the primary action", () => {
    renderDashboard();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const header = screen.getByRole("banner");
    expect(within(header).getAllByRole("link").map(link => link.textContent)).toEqual(["Plan next week", "Create a post"]);
    expect(screen.getByRole("link", { name: "Plan next week" }).getAttribute("href")).toBe("#next-week");
    expect(screen.queryByText("A little inspiration")).toBeNull();
    expect(screen.queryByText("12,750")).toBeNull();
    expect(screen.queryByText("4.5%")).toBeNull();
    expect(screen.getByText("Published · last 30 days")).toBeTruthy();
  });
  it("shows meaningful queue and draft actions without duplicate account cards", () => {
    renderDashboard();
    expect(screen.getByRole("heading", { name: "Coming up" })).toBeTruthy();
    expect(screen.getByText("0 scheduled posts")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Continue a draft →" }).getAttribute("href")).toBe("/dashboard/posts/drafts");
    expect(screen.queryByRole("heading", { name: "Needs attention" })).toBeNull();
    expect(screen.queryByText("Your connected channels")).toBeNull();
  });
  it("consolidates account errors, failed posts and approval attention", () => {
    vi.mocked(useDashboardHome).mockReturnValue({ data: { ...home, stats: { ...home.stats, accounts: [{ ...home.stats.accounts[0]!, tokenStatus: "expired" }] }, summary: { ...home.summary, failedCount: 2, pendingApprovalCount: 1 } }, loading: false, refreshing: false, error: null, reload });
    renderDashboard();
    expect(screen.getByRole("heading", { name: "Needs attention" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "2 failed posts →" }).getAttribute("href")).toBe("/dashboard/posts/failed");
    expect(screen.getByRole("link", { name: "1 posts awaiting approval →" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "1 account connections to review →" })).toBeTruthy();
  });
  it("keeps cached content visible and supports retry after refresh errors", () => {
    vi.mocked(useDashboardHome).mockReturnValue({ data: { ...home, stats: { ...home.stats, accounts: [] } }, loading: false, refreshing: false, error: "Offline", reload });
    renderDashboard();
    expect(screen.getByRole("alert").textContent).toContain("Showing your previous overview");
    expect(screen.getByRole("heading", { name: "Coming up" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it("does not fabricate metrics when the initial request fails", () => {
    vi.mocked(useDashboardHome).mockReturnValue({ data: null, loading: false, refreshing: false, error: "Offline", reload });
    renderDashboard();
    expect(screen.queryByRole("region", { name: "Workspace summary" })).toBeNull();
    expect(screen.getByRole("region", { name: "Weekly ideas" })).toBeTruthy();
  });
  it("passes automated accessibility checks", async () => {
    const { container } = renderDashboard();
    expect((await axe(container, { rules: { "color-contrast": { enabled: false } } })).violations).toEqual([]);
  });
});