"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import apiClient from "@/api/client";
import { getStoredAccessToken } from "@/lib/auth/session";
import { Button } from "@/components/ui/button";

export type WeeklyIdeas = {
  weekStart: string; weekEnd: string; timezone: string; publishedCount: number; minimumPosts: number; brandReady: boolean;
  eligible: boolean; canGenerate: boolean; autoEligible: boolean; status: "idle" | "processing" | "ready" | "failed";
  contextChanged: boolean; error?: string | null; openDateCount: number;
  ideas: { date: string; topic: string; angle: string; reason: string; platform: string; format: string; sourcePostIds: string[]; actionable?: boolean }[];
};

export function NextWeekPanel({ workspaceId }: { workspaceId: string }) {
  const [data, setData] = useState<WeeklyIdeas | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const epoch = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const lock = useRef(false);
  const base = `/api/v1/workspaces/${workspaceId}/social/dashboard/next-week`;

  const request = useCallback(async (generate = false, automatic = false) => {
    if (lock.current) return;
    lock.current = true;
    const id = epoch.current;
    const session = getStoredAccessToken();
    const abort = new AbortController();
    controller.current = abort;
    setBusy(generate);
    setError("");
    const current = () => epoch.current === id && !abort.signal.aborted && getStoredAccessToken() === session;
    try {
      let response = await (generate ? apiClient.post<WeeklyIdeas>(base, null, { params: { automatic }, signal: abort.signal, timeout: 120000 }) : apiClient.get<WeeklyIdeas>(base, { signal: abort.signal }));
      if (!current()) return;
      setData(response.data);
      setLoading(false);
      if (!generate && response.data.autoEligible) {
        setBusy(true);
        response = await apiClient.post<WeeklyIdeas>(base, null, { params: { automatic: true }, signal: abort.signal, timeout: 120000 });
        if (current()) setData(response.data);
      }
    } catch (reason) {
      if (!current()) return;
      const detail = (reason as { response?: { data?: { detail?: string | { message?: string } } } }).response?.data?.detail;
      setError(typeof detail === "string" ? detail : detail?.message || "We couldn't load your next-week ideas. Please retry.");
    } finally {
      if (current()) { setLoading(false); setBusy(false); lock.current = false; }
    }
  }, [base]);

  useEffect(() => {
    epoch.current += 1;
    lock.current = false;
    setData(null);
    setLoading(true);
    void request();
    return () => { epoch.current += 1; controller.current?.abort(); lock.current = false; };
  }, [request]);

  return <section id="next-week" aria-labelledby="next-week-heading" className="min-w-0 scroll-mt-24 rounded-2xl border border-primary/20 bg-card p-4 sm:p-6" aria-busy={loading || busy}>
    <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-medium text-primary">A little direction for your next chapter</p><h2 id="next-week-heading" className="mt-1 text-xl font-semibold">Plan next week</h2>{data && <p className="mt-2 text-sm text-muted-foreground">{data.weekStart} – {data.weekEnd} · {data.timezone}</p>}</div><Link href="/dashboard/content-studio/planner" className="inline-flex min-h-11 items-center text-sm font-medium text-primary">Open planner →</Link></div>
    {loading ? <p role="status" className="py-8 text-sm text-muted-foreground">Checking your next week…</p> : <>
      {error && <p role="alert" className="mt-4 text-sm text-destructive">{error}</p>}
      {busy && <p role="status" className="mt-4 text-sm text-muted-foreground">Preparing your first plan from your brand and recent posts…</p>}
      {data?.ideas.some(idea => idea.actionable === false) && <p role="status" className="mt-4 rounded-lg border p-3 text-sm text-muted-foreground">Some dates or channels are no longer available. You can still create an unscheduled draft; the planner will only import currently available suggestions.</p>}
      {data && !data.eligible && data.status !== "ready" && <div className="mt-5 space-y-3 rounded-xl bg-muted/30 p-4"><p className="text-sm font-medium">Build a useful starting point</p><ul className="space-y-2 text-sm text-muted-foreground"><li>{data.brandReady ? "✓ Brand profile ready" : "Add your brand name and audience or business details."}</li><li>{Math.min(data.publishedCount, data.minimumPosts)} of {data.minimumPosts} distinct published posts available</li>{data.openDateCount === 0 && <li>Your available posting dates are already filled or disabled.</li>}</ul>{!data.brandReady && <Link href="/dashboard/content-studio/brand-voice" className="inline-flex min-h-11 items-center text-sm text-primary">Set up brand profile →</Link>}<p className="text-xs text-muted-foreground">Once eligible, your first set is prepared automatically using one AI text generation. Future weeks are generated only when you ask.</p></div>}
      {data?.status === "ready" && <><p className="mt-4 text-sm text-muted-foreground">Ideas based on your brand and recent published posts. Nothing is scheduled.</p>{data.contextChanged && <p role="status" className="mt-3 text-xs text-muted-foreground">Your context has changed since these ideas were prepared. Your saved plan is kept.</p>}<ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{data.ideas.map(idea => <li key={idea.date} className="min-w-0 rounded-xl border border-border p-4"><p className="text-xs capitalize text-muted-foreground">{idea.date} · {idea.platform} · {idea.format}</p><h3 className="mt-2 break-words text-sm font-semibold">{idea.topic}</h3><p className="mt-2 text-sm leading-relaxed text-muted-foreground">{idea.angle}</p><p className="mt-3 text-xs leading-relaxed text-muted-foreground">{idea.reason}</p><Link className="mt-3 inline-flex min-h-11 items-center text-sm font-medium text-primary" href={`/dashboard/content-studio/generate?topic=${encodeURIComponent(`${idea.topic}\n${idea.angle}`)}`}>Create draft →</Link></li>)}</ul><Link href={`/dashboard/content-studio/planner?week=${data.weekStart}`} className="mt-4 inline-flex min-h-11 items-center text-sm font-medium text-primary">Use this week in the planner →</Link></>}
      {data?.eligible && data.status !== "ready" && !busy && <div className="mt-5"><p className="mb-3 text-sm text-muted-foreground">One set uses one AI text generation. Review the ideas before creating drafts.</p><Button disabled={!data.canGenerate} onClick={() => void request(data.status !== "processing")}>{data.status === "failed" || error ? "Retry next-week ideas" : data.status === "processing" ? "Check progress" : "Generate next week’s ideas"}</Button></div>}
      {(error && !data || data?.status === "processing") && <Button variant="outline" className="mt-4" disabled={busy} onClick={() => void request()}>Check again</Button>}
      {data && !data.canGenerate && <p className="mt-4 text-sm text-muted-foreground">An editor can generate next-week ideas.</p>}
    </>}
  </section>;
}