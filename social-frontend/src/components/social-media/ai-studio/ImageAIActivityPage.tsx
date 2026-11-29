"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, ChevronRight, ImageIcon } from "lucide-react";

import socialApi from "@/api/endpoints/social-media.api";
import { PageHeader } from "@/components/layouts/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { selectUser } from "@/features/auth/authSlice";
import { useAppSelector } from "@/store/hooks";
import type { AIImageActivityEvent, AIImageActivityReport, AIImageActivitySession } from "@/types/social-media.types";

const usd = (value: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 6 }).format(value);

function SessionHeader({
  session,
}: {
  session: AIImageActivitySession;
}) {
  const when = session.startedAt ? new Date(session.startedAt).toLocaleString() : "Unknown time";
  return (
    <div className="min-w-0 flex-1 space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-medium">{session.operation || "AI request"}</p>
        <Badge variant="outline">{when}</Badge>
      </div>
      {(session.creativeSetId || session.clientRequestId) && (
        <p className="truncate text-xs text-muted-foreground">
          {session.creativeSetId ? `Creative set ${session.creativeSetId}` : null}
          {session.creativeSetId && session.clientRequestId ? " · " : null}
          {session.clientRequestId ? `Client request ${session.clientRequestId}` : null}
        </p>
      )}
      <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
        <span>{session.imageCalls} image calls</span>
        <span>·</span>
        <span>{session.textCalls} text calls</span>
        <span>·</span>
        <span>
          {session.inputTokens.toLocaleString()} in / {session.outputTokens.toLocaleString()} out tokens
        </span>
        <span>·</span>
        <span className="font-medium text-foreground">{usd(session.estimatedCostUsd)} est.</span>
      </div>
    </div>
  );
}

function SessionCard({ session }: { session: AIImageActivitySession }) {
  const [open, setOpen] = useState(false);
  return (
    <Card className="overflow-hidden">
      <button
        type="button"
        className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted/40"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        {open ? <ChevronDown className="mt-1 h-4 w-4 shrink-0" /> : <ChevronRight className="mt-1 h-4 w-4 shrink-0" />}
        <SessionHeader session={session} />
      </button>
      {open ? (
        <CardContent className="space-y-3 border-t px-4 pb-4 pt-3">
          {session.events.map((event) => (
            <EventRow key={event.id} event={event} />
          ))}
        </CardContent>
      ) : null}
    </Card>
  );
}

function EventRow({ event }: { event: AIImageActivityEvent }) {
  const statusTone =
    event.status === "success" ? "default" : event.status === "filtered" ? "secondary" : "destructive";
  return (
    <div className="rounded-lg border bg-muted/20 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={statusTone}>{event.status}</Badge>
        <Badge variant="outline">{event.kind}</Badge>
        {event.stage ? <Badge variant="secondary">{event.stage}</Badge> : null}
        <span className="text-muted-foreground">
          {event.provider} · {event.modelId}
        </span>
        {event.estimatedCostUsd != null ? (
          <span className="ml-auto font-medium tabular-nums">{usd(event.estimatedCostUsd)}</span>
        ) : null}
      </div>
      <dl className="mt-2 grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
        {event.kind === "text" ? (
          <>
            <div>Input tokens: {event.inputTokens ?? "—"}</div>
            <div>Output tokens: {event.outputTokens ?? "—"}</div>
          </>
        ) : (
          <div>Images generated: {event.quantity}</div>
        )}
        {event.size ? <div>Size: {event.size}</div> : null}
        {event.mode ? <div>Mode: {event.mode}</div> : null}
        {event.slideId ? <div>Slide: {event.slideId}</div> : null}
        {event.platform ? <div>Platforms: {event.platform}</div> : null}
      </dl>
      {(event.inputText || event.prompt) ? (
        <div className="mt-3 space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">LLM input</p>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md border bg-background p-3 text-xs text-foreground">
            {event.inputText || event.prompt}
          </pre>
        </div>
      ) : null}
      {event.outputText ? (
        <div className="mt-3 space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">LLM output</p>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md border bg-background p-3 text-xs text-foreground">
            {event.outputText}
          </pre>
        </div>
      ) : event.kind === "image" && event.status === "success" ? (
        <p className="mt-2 text-xs text-muted-foreground">Output: image bytes (no text response from model)</p>
      ) : null}
      {event.negativePrompt ? (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs font-medium text-foreground">Negative prompt</summary>
          <p className="mt-2 whitespace-pre-wrap break-words rounded-md bg-muted/40 p-2 text-xs">{event.negativePrompt}</p>
        </details>
      ) : null}
    </div>
  );
}

export default function ImageAIActivityPage() {
  const user = useAppSelector(selectUser);
  const orgId = user?.workspaceId;
  const [days, setDays] = useState("30");
  const [report, setReport] = useState<AIImageActivityReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    if (!orgId) return;
    const id = ++request.current;
    setLoading(true);
    setError(null);
    try {
      const data = await socialApi.getAIImageActivity(orgId, { days: Number(days), page: 1, pageSize: 30 });
      if (id === request.current) setReport(data);
    } catch {
      if (id === request.current) setError("Could not load image AI activity.");
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [days, orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <Link href="/dashboard/content-studio" className="inline-flex items-center gap-2 text-sm text-primary">
        <ArrowLeft className="h-4 w-4" /> Back to AI Studio
      </Link>
      <PageHeader
        icon={ImageIcon}
        title="Image AI activity"
        description="Every creative image call in this workspace: prompts, models, tokens, and estimated cost."
      />
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">Period</p>
          <Select value={days} onValueChange={setDays}>
            <SelectTrigger className="w-[140px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="7">Last 7 days</SelectItem>
              <SelectItem value="30">Last 30 days</SelectItem>
              <SelectItem value="90">Last 90 days</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
          Refresh
        </Button>
      </div>
      {loading ? <Skeleton className="h-32 w-full rounded-xl" /> : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {report ? (
        <Card>
          <CardContent className="grid gap-2 p-4 text-sm sm:grid-cols-4">
            <p>
              <span className="text-muted-foreground">Sessions</span>
              <br />
              <span className="text-lg font-semibold">{report.summary.sessions}</span>
            </p>
            <p>
              <span className="text-muted-foreground">Image calls</span>
              <br />
              <span className="text-lg font-semibold">{report.summary.imageProviderCalls}</span>
            </p>
            <p>
              <span className="text-muted-foreground">Text calls (art direction)</span>
              <br />
              <span className="text-lg font-semibold">{report.summary.textProviderCalls}</span>
            </p>
            <p>
              <span className="text-muted-foreground">Estimated cost</span>
              <br />
              <span className="text-lg font-semibold">{usd(report.summary.estimatedCostUsd)}</span>
            </p>
          </CardContent>
        </Card>
      ) : null}
      {!loading && !report?.sessions.length ? (
        <p className="text-sm text-muted-foreground">
          No image AI activity in this period. Generate a creative to see prompts and costs here.
        </p>
      ) : null}
      {!loading && report?.sessions.length ? (
        <div className="space-y-3">
          {report.sessions.map((session) => (
            <SessionCard key={session.requestId} session={session} />
          ))}
        </div>
      ) : null}
    </div>
  );
}