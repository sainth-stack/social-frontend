import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import apiClient from "@/api/client";
import { NextWeekPanel, type WeeklyIdeas } from "./NextWeekPanel";

vi.mock("@/api/client", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/lib/auth/session", () => ({ getStoredAccessToken: () => "test-session" }));
const state: WeeklyIdeas = { weekStart: "2026-12-07", weekEnd: "2026-12-13", timezone: "Asia/Kolkata", publishedCount: 3, minimumPosts: 3, brandReady: true, eligible: true, canGenerate: true, autoEligible: false, status: "idle", ideas: [], contextChanged: false, openDateCount: 7 };
const ready: WeeklyIdeas = { ...state, status: "ready", ideas: [{ date: "2026-12-07", topic: "A useful material choice", angle: "Explain a ceramic lighting decision.", reason: "Build on the earlier product lesson.", platform: "linkedin", format: "caption", sourcePostIds: ["p1"] }] };
beforeEach(() => { vi.resetAllMocks(); vi.mocked(apiClient.get).mockResolvedValue({ data: state }); vi.mocked(apiClient.post).mockResolvedValue({ data: ready }); });
afterEach(cleanup);

describe("Next week dashboard", () => {
  it("generates only on click after first setup and opens a populated Studio brief", async () => {
    render(<NextWeekPanel workspaceId="ws" />);
    fireEvent.click(await screen.findByRole("button", { name: "Generate next week’s ideas" }));
    const link = await screen.findByRole("link", { name: "Create draft →" });
    expect(new URL(link.getAttribute("href")!, "http://localhost").searchParams.get("topic")).toContain(ready.ideas[0]!.angle);
    expect(apiClient.post).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "Use this week in the planner →" }).getAttribute("href")).toContain("week=2026-12-07");
  });
  it("automatically prepares the eligible first set once", async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ data: { ...state, autoEligible: true } });
    render(<NextWeekPanel workspaceId="ws" />);
    await screen.findByText(ready.ideas[0]!.topic);
    expect(apiClient.post).toHaveBeenCalledTimes(1);
    expect(vi.mocked(apiClient.post).mock.calls[0]![2]).toMatchObject({ params: { automatic: true } });
  });
  it("reuses a saved week without generating or charging", async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ data: { ...ready, contextChanged: true } });
    render(<NextWeekPanel workspaceId="ws" />);
    await screen.findByText(ready.ideas[0]!.topic);
    expect(apiClient.post).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("Your saved plan is kept");
  });
  it("explains minimum history instead of showing invented ideas", async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ data: { ...state, eligible: false, publishedCount: 2, brandReady: false } });
    render(<NextWeekPanel workspaceId="ws" />);
    await screen.findByText("2 of 3 distinct published posts available");
    expect(screen.getByRole("link", { name: "Set up brand profile →" })).toBeTruthy();
    expect(apiClient.post).not.toHaveBeenCalled();
  });
  it("retries failure explicitly and keeps automatic attempts bounded", async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ data: { ...state, autoEligible: true } });
    vi.mocked(apiClient.post).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ data: ready });
    render(<NextWeekPanel workspaceId="ws" />);
    await screen.findByRole("alert");
    expect(apiClient.post).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Retry next-week ideas" }));
    await screen.findByText(ready.ideas[0]!.topic);
    expect(apiClient.post).toHaveBeenCalledTimes(2);
  });
  it("does not leak a previous workspace response", async () => {
    let resolve!: (value: { data: WeeklyIdeas }) => void;
    vi.mocked(apiClient.get).mockReturnValueOnce(new Promise(done => { resolve = done; })).mockResolvedValueOnce({ data: state });
    const { rerender } = render(<NextWeekPanel workspaceId="old" />);
    rerender(<NextWeekPanel workspaceId="new" />);
    resolve({ data: ready });
    await waitFor(() => expect(screen.queryByText(ready.ideas[0]!.topic)).toBeNull());
    expect(await screen.findByRole("button", { name: "Generate next week’s ideas" })).toBeTruthy();
  });
});