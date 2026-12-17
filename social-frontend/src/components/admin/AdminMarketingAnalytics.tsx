"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import adminApi from "@/api/endpoints/admin.api";
import { AdminTableView } from "./AdminMobile";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { selectAccessToken, selectUser } from "@/features/auth/authSlice";
import { getStoredAccessToken } from "@/lib/auth/session";
import { useAppSelector } from "@/store/hooks";
import type {
  ContactList,
  ContactSubmission,
  MarketingAnalytics,
  MarketingSiteMetrics,
  MarketingStatusCounts,
} from "@/types/admin";

type PropertyFilter = "all" | "earnedvoice" | "launchcut";

export default function AdminMarketingAnalytics() {
  const user = useAppSelector(selectUser);
  const token = useAppSelector(selectAccessToken);
  if (!user?.isPlatformAdmin) return <p role="alert">Platform administrator access is required.</p>;
  return <MarketingContent key={`${user.id}:${token}`} />;
}

function launchcutMetrics(metrics: MarketingSiteMetrics): [string, number][] {
  return [
    ["Page views", metrics.pageViews],
    ["Order button / checkout clicks", metrics.contactClicks],
    ["Checkout starts", metrics.submissions],
    ["Paid orders", metrics.paidOrders],
  ];
}

function earnedVoiceMetrics(metrics: MarketingSiteMetrics): [string, number][] {
  return [
    ["Page views", metrics.pageViews],
    ["Sign-up clicks", metrics.signupClicks],
    ["Contact clicks", metrics.contactClicks],
    ["Enquiries received", metrics.submissions],
  ];
}

function MarketingContent() {
  const [data, setData] = useState<MarketingAnalytics | null>(null);
  const [property, setProperty] = useState<PropertyFilter>("all");
  const [search, setSearch] = useState("");
  const [submissions, setSubmissions] = useState<ContactList | null>(null);
  const [submissionsLoading, setSubmissionsLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const requestId = useRef(0);
  const submissionRequestId = useRef(0);
  const busy = useRef(true);
  const session = useRef(getStoredAccessToken());

  const submissionType = useMemo((): ContactSubmission["type"] | undefined => {
    if (property === "earnedvoice") return "enquiry";
    if (property === "launchcut") return "launchcut";
    return undefined;
  }, [property]);

  useEffect(() => {
    const id = ++requestId.current;
    const controller = new AbortController();
    const valid = () => id === requestId.current && !controller.signal.aborted && session.current === getStoredAccessToken();
    busy.current = true;
    setLoading(true);
    setError(false);
    void adminApi.getMarketingAnalytics(controller.signal).then((result) => {
      if (valid()) setData(result);
    }).catch(() => {
      if (valid()) setError(true);
    }).finally(() => {
      if (valid()) { busy.current = false; setLoading(false); }
    });
    return () => {
      ++requestId.current;
      controller.abort();
    };
  }, [attempt]);

  useEffect(() => {
    const id = ++submissionRequestId.current;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSubmissionsLoading(true);
      void adminApi.listContacts({
        search: search.trim() || undefined,
        type: submissionType,
        page: 1,
        pageSize: 25,
      }, controller.signal).then((result) => {
        if (id !== submissionRequestId.current || controller.signal.aborted) return;
        setSubmissions(result);
      }).catch(() => {
        if (id === submissionRequestId.current) setSubmissions(null);
      }).finally(() => {
        if (id === submissionRequestId.current) setSubmissionsLoading(false);
      });
    }, search.trim() ? 300 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search, submissionType, attempt]);

  function refresh() {
    if (busy.current || session.current !== getStoredAccessToken()) return;
    busy.current = true;
    setLoading(true);
    setAttempt((value) => value + 1);
  }

  const statusCounts: MarketingStatusCounts | null = useMemo(() => {
    if (!data) return null;
    if (property === "earnedvoice") return data.enquiryStatus;
    if (property === "launchcut") return data.launchcutStatus;
    return {
      new: data.newContacts,
      inProgress: data.inProgressContacts,
      resolved: data.resolvedContacts,
    };
  }, [data, property]);

  const propertyLabel = property === "earnedvoice" ? "EarnedVoice" : property === "launchcut" ? "LaunchCut" : "All properties";

  return (
    <section aria-labelledby="marketing-heading" className="min-w-0 space-y-6 border-t border-border pt-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="marketing-heading" className="text-xl font-semibold tracking-tight">Marketing analytics</h2>
          <p className="mt-1 text-sm text-muted-foreground">Last 30 days (UTC). Switch property to see EarnedVoice or LaunchCut only. Event totals are not unique visitors.</p>
          <p className="mt-2 text-xs text-muted-foreground">LaunchCut page views require the live launch-cut.com tracking script. Checkout clicks are recorded when checkout starts on the server.</p>
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap">
          <Button className="min-h-11 sm:min-h-0" variant="outline" disabled={loading} onClick={refresh}><RefreshCw className="mr-2 size-4" aria-hidden />Refresh marketing analytics</Button>
          <Button className="min-h-11 sm:min-h-0" variant="outline" asChild><Link href={`/admin/contacts${property === "launchcut" ? "?type=launchcut" : property === "earnedvoice" ? "?type=enquiry" : ""}`}>Open submissions</Link></Button>
        </div>
      </div>

      <div className="inline-flex w-full max-w-md rounded-lg border bg-muted/40 p-1" role="tablist" aria-label="Marketing property">
        {([
          ["all", "All"],
          ["earnedvoice", "EarnedVoice"],
          ["launchcut", "LaunchCut"],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={property === value}
            className={`flex-1 rounded-md px-3 py-2 text-sm font-medium transition-colors ${property === value ? "bg-background shadow text-foreground" : "text-muted-foreground"}`}
            onClick={() => setProperty(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm"><p>Marketing analytics could not be loaded. {data ? "Showing previously loaded data; it may be out of date." : "No totals are available."}</p><Button variant="outline" disabled={loading} onClick={refresh}>Retry marketing analytics</Button></div>}
      {loading && data && <p role="status" className="text-sm text-muted-foreground">Refreshing marketing analytics… Showing previously loaded data.</p>}

      <div className="space-y-6">
        {loading && !data ? (
          <div role="status" aria-label="Loading marketing analytics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-28 rounded-xl" />)}
          </div>
        ) : data ? (
          <>
            {property === "all" ? (
              <>
                <PropertySection title="EarnedVoice landing" metrics={earnedVoiceMetrics(data.earnedVoice)} />
                <PropertySection
                  title="LaunchCut (launch-cut.com)"
                  metrics={launchcutMetrics(data.launchCut)}
                  footer={<p className="text-xs text-muted-foreground">Checkout starts match submission rows. Paid orders use the payment completion date.</p>}
                />
              </>
            ) : property === "earnedvoice" ? (
              <PropertySection title="EarnedVoice landing · last 30 days" metrics={earnedVoiceMetrics(data.earnedVoice)} />
            ) : (
              <PropertySection
                title="LaunchCut · last 30 days"
                metrics={launchcutMetrics(data.launchCut)}
                footer={<p className="text-xs text-muted-foreground">If page views stay at 0, redeploy launch-cut.com so it loads pricing and sends page_view events.</p>}
              />
            )}

            {statusCounts ? (
              <Card>
                <CardHeader><CardTitle className="text-base"><h3>Submission status · {propertyLabel} · all time</h3></CardTitle></CardHeader>
                <CardContent>
                  <dl className="grid gap-4 sm:grid-cols-3">
                    {([["New", statusCounts.new], ["In progress", statusCounts.inProgress], ["Resolved", statusCounts.resolved]] as const).map(([label, value]) => (
                      <div key={label}><dt className="text-sm text-muted-foreground">{label}</dt><dd className="mt-1 text-2xl font-semibold tabular-nums">{value.toLocaleString()}</dd></div>
                    ))}
                  </dl>
                </CardContent>
              </Card>
            ) : null}

            <DailyTable data={data} property={property} />

            <Card className="min-w-0">
              <CardHeader>
                <CardTitle className="text-base"><h3>Recent submissions · {propertyLabel}</h3></CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5 max-w-md">
                  <label htmlFor="marketing-submission-search" className="text-sm font-medium">Search by name or email</label>
                  <Input
                    id="marketing-submission-search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={property === "launchcut" ? "Name, email, or product URL" : "Name, email, company, or message"}
                  />
                </div>
                <SubmissionsTable loading={submissionsLoading} rows={submissions?.items ?? []} property={property} />
                {submissions && submissions.total > submissions.items.length ? (
                  <p className="text-xs text-muted-foreground">Showing {submissions.items.length} of {submissions.total.toLocaleString()}. <Link href="/admin/contacts" className="text-primary underline">View all in Enquiries</Link></p>
                ) : null}
              </CardContent>
            </Card>
          </>
        ) : null}
      </div>
    </section>
  );
}

function DailyTable({ data, property }: { data: MarketingAnalytics; property: PropertyFilter }) {
  const columns = property === "earnedvoice"
    ? ["Date (UTC)", "Page views", "Sign-up clicks", "Contact clicks", "Enquiries"]
    : property === "launchcut"
      ? ["Date (UTC)", "Page views", "Checkout clicks", "Checkout starts", "Paid"]
      : ["Date (UTC)", "EV views", "EV enquiries", "LC views", "LC orders", "LC paid"];

  type DailyRow = [date: string, ...metrics: number[]];
  const rows: DailyRow[] = data.daily.map((day) => {
    const date = day.date.slice(0, 10);
    if (property === "earnedvoice") {
      return [date, day.earnedVoice.pageViews, day.earnedVoice.signupClicks, day.earnedVoice.contactClicks, day.enquiries];
    }
    if (property === "launchcut") {
      return [date, day.launchCut.pageViews, day.launchCut.contactClicks, day.launchcutOrders, day.launchcutPaid];
    }
    return [date, day.earnedVoice.pageViews, day.enquiries, day.launchCut.pageViews, day.launchcutOrders, day.launchcutPaid];
  });

  const empty = rows.every((row) => row.slice(1).every((value) => value === 0));

  return (
    <Card className="min-w-0">
      <CardHeader><CardTitle className="text-base"><h3>Daily breakdown · {property === "all" ? "combined" : property === "launchcut" ? "LaunchCut" : "EarnedVoice"}</h3></CardTitle></CardHeader>
      <CardContent className="min-w-0">
        {empty ? <p className="pb-4 text-sm text-muted-foreground">No activity for this property in the last 30 days.</p> : null}
        <AdminTableView>
          <div className="overflow-x-auto rounded-lg md:border" role="region" aria-label="Daily marketing totals" tabIndex={0}>
            <table className="w-full text-left text-sm">
              <thead className="bg-muted/50"><tr>{columns.map((label) => <th key={label} scope="col" className="whitespace-nowrap px-4 py-3 font-medium">{label}</th>)}</tr></thead>
              <tbody>{rows.map((row) => (
                <tr key={row[0]} className="border-t">
                  <th scope="row" className="whitespace-nowrap px-4 py-3 font-normal"><time dateTime={row[0]}>{row[0]}</time></th>
                  {row.slice(1).map((value, index) => <td key={index} className="px-4 py-3 tabular-nums">{Number(value).toLocaleString()}</td>)}
                </tr>
              ))}</tbody>
            </table>
          </div>
        </AdminTableView>
      </CardContent>
    </Card>
  );
}

function SubmissionsTable({ loading, rows, property }: { loading: boolean; rows: ContactSubmission[]; property: PropertyFilter }) {
  if (loading) return <Skeleton className="h-40 w-full rounded-lg" />;
  if (!rows.length) return <p className="text-sm text-muted-foreground">No submissions match this filter.</p>;
  const showProduct = property !== "earnedvoice";
  return (
    <AdminTableView>
      <SubmissionsTableBody rows={rows} showProduct={showProduct} />
    </AdminTableView>
  );
}

function notesAndFilesLabel(row: ContactSubmission): string {
  if (row.type !== "launchcut") return "—";
  const files = row.attachments?.length ?? 0;
  const parts = [row.notes ? "Notes" : null, files ? `${files} ${files === 1 ? "file" : "files"}` : null].filter(Boolean);
  return parts.length ? parts.join(" · ") : "—";
}

function SubmissionsTableBody({ rows, showProduct }: { rows: ContactSubmission[]; showProduct: boolean }) {
  return (
    <div className="overflow-x-auto rounded-lg md:border">
      <table className="w-full text-left text-sm">
        <thead className="bg-muted/50">
          <tr>
            {["Name", "Email", ...(showProduct ? ["Product URL", "Notes / files"] : []), "Type", "Payment", "Status", "Received"].map((label) => (
              <th key={label} scope="col" className="whitespace-nowrap px-4 py-3 font-medium">{label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-t">
              <td className="px-4 py-3 font-medium">{row.name}</td>
              <td className="px-4 py-3 break-all">{row.email}</td>
              {showProduct ? <td className="max-w-[200px] truncate px-4 py-3" title={row.productUrl ?? ""}>{row.productUrl || "—"}</td> : null}
              {showProduct ? <td className="whitespace-nowrap px-4 py-3">{notesAndFilesLabel(row)}</td> : null}
              <td className="px-4 py-3">{row.type === "launchcut" ? "LaunchCut" : "Enquiry"}</td>
              <td className="px-4 py-3">{row.type === "launchcut" ? (row.paymentStatus ?? "—") : "—"}</td>
              <td className="px-4 py-3">{row.status.replace("_", " ")}</td>
              <td className="whitespace-nowrap px-4 py-3">{row.createdAt.slice(0, 10)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PropertySection({ title, metrics, footer }: { title: string; metrics: [string, number][]; footer?: ReactNode }) {
  return (
    <div className="space-y-3">
      <h3 className="text-base font-semibold">{title}</h3>
      <div className={`grid gap-4 sm:grid-cols-2 ${metrics.length >= 5 ? "xl:grid-cols-5" : "xl:grid-cols-4"}`}>
        {metrics.map(([label, value]) => (
          <Card key={label}>
            <CardHeader><CardTitle className="text-sm font-medium text-muted-foreground"><span>{label}</span></CardTitle></CardHeader>
            <CardContent><p className="text-3xl font-semibold tracking-tight tabular-nums">{value.toLocaleString()}</p><p className="mt-1 text-xs text-muted-foreground">Last 30 days · UTC</p></CardContent>
          </Card>
        ))}
      </div>
      {footer}
    </div>
  );
}