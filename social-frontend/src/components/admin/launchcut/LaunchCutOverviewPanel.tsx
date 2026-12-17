"use client";

import { useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, Clock, FileText, Hourglass } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { LaunchCutAttentionFilter, LaunchCutMoney, LaunchCutOverview } from "@/types/admin";
import { formatBytes, formatMoney, formatPercent } from "./format";

const tooltipStyle = { background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 };

function MoneyLines({ rows }: { rows: LaunchCutMoney[] }) {
  if (!rows.length) return <p className="text-3xl font-semibold tracking-tight text-muted-foreground">—</p>;
  return (
    <div className="space-y-1">
      {rows.map((row) => (
        <p key={row.currency} className="flex items-baseline gap-2 text-3xl font-semibold tracking-tight tabular-nums">
          {formatMoney(row.paidMinor, row.currency)}
          <span className="text-xs font-medium text-muted-foreground">{row.currency} · {row.orders} {row.orders === 1 ? "order" : "orders"}</span>
        </p>
      ))}
    </div>
  );
}

function Kpi({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle></CardHeader>
      <CardContent>
        {children}
        {hint ? <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p> : null}
      </CardContent>
    </Card>
  );
}

function AttentionTile({ label, hint, value, tone, icon, onOpen }: {
  label: string; hint: string; value: number; tone: "red" | "amber" | "blue"; icon: ReactNode; onOpen: () => void;
}) {
  const active = value > 0;
  const toneClass = tone === "red" ? "border-red-500/30 bg-red-500/5" : tone === "amber" ? "border-amber-500/30 bg-amber-500/5" : "border-sky-500/30 bg-sky-500/5";
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn("flex w-full items-center gap-4 rounded-xl border p-4 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", active ? toneClass : "bg-card")}
      aria-label={`${label}: ${value}. View orders`}
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-background text-muted-foreground shadow-sm" aria-hidden>{icon}</span>
      <span className="min-w-0">
        <span className="block text-2xl font-semibold tabular-nums">{value.toLocaleString()}</span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
    </button>
  );
}

function FunnelRow({ label, value, base, previous }: { label: string; value: number; base: number; previous: number | null }) {
  const width = base > 0 ? Math.max(value > 0 ? 2 : 0, Math.round((value / base) * 100)) : 0;
  const step = previous && previous > 0 ? formatPercent(value / previous) : null;
  return (
    <li className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium">{label}</span>
        <span className="tabular-nums text-muted-foreground"><span className="font-semibold text-foreground">{value.toLocaleString()}</span>{step ? ` · ${step} of previous step` : ""}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden><div className="h-full rounded-full bg-primary" style={{ width: `${width}%` }} /></div>
    </li>
  );
}

export default function LaunchCutOverviewPanel({ data, onOpenOrders }: {
  data: LaunchCutOverview;
  onOpenOrders: (attention?: LaunchCutAttentionFilter) => void;
}) {
  const currencies = useMemo(() => {
    const seen = new Set<string>();
    for (const row of [...data.revenue30d, ...data.revenueAllTime]) seen.add(row.currency);
    return seen.size ? [...seen] : ["USD"];
  }, [data]);
  const [chosen, setChosen] = useState<string | null>(null);
  const currency = chosen && currencies.includes(chosen) ? chosen : currencies[0];

  const days = data.daily.map((day) => ({
    label: day.date.slice(5),
    date: day.date.slice(0, 10),
    checkouts: day.checkouts,
    paid: day.paid,
    revenue: (currency === "INR" ? day.revenueInrMinor : day.revenueUsdMinor) / 100,
  }));
  const hasOrderActivity = days.some((day) => day.checkouts > 0 || day.paid > 0);
  const hasRevenue = days.some((day) => day.revenue > 0);
  const funnel = data.funnel30d;
  const funnelBase = Math.max(funnel.pageViews, funnel.checkoutClicks, funnel.checkoutsStarted, funnel.paid, 1);
  const pipelineTotal = data.pipeline.new + data.pipeline.inProgress + data.pipeline.resolved;
  const average = data.revenue30d.length ? data.revenue30d : data.revenueAllTime;

  return (
    <div className="space-y-6">
      <section aria-labelledby="lc-attention" className="space-y-3">
        <h2 id="lc-attention" className="text-base font-semibold">Needs attention</h2>
        <div className="grid gap-3 md:grid-cols-3">
          <AttentionTile label="Overdue" hint="Paid, past the 48-hour window, not delivered" value={data.attention.overdue} tone="red" icon={<AlertTriangle className="size-5" />} onOpen={() => onOpenOrders("overdue")} />
          <AttentionTile label="Due within 12 hours" hint="Paid and not delivered yet" value={data.attention.dueSoon} tone="amber" icon={<Clock className="size-5" />} onOpen={() => onOpenOrders("due_soon")} />
          <AttentionTile label="Not started" hint="Paid orders still marked To do" value={data.attention.notStarted} tone="blue" icon={<Hourglass className="size-5" />} onOpen={() => onOpenOrders("not_started")} />
        </div>
      </section>

      <section aria-labelledby="lc-kpis" className="space-y-3">
        <h2 id="lc-kpis" className="text-base font-semibold">Revenue and orders</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi label="Revenue · last 30 days" hint={`${data.paid30d.toLocaleString()} paid ${data.paid30d === 1 ? "order" : "orders"}`}><MoneyLines rows={data.revenue30d} /></Kpi>
          <Kpi label="Revenue · all time" hint={`${data.paidAllTime.toLocaleString()} paid ${data.paidAllTime === 1 ? "order" : "orders"}`}><MoneyLines rows={data.revenueAllTime} /></Kpi>
          <Kpi label="Checkout conversion" hint={`All time ${formatPercent(data.conversionAllTime)} · ${data.paidAllTime}/${data.checkoutsAllTime} checkouts paid`}>
            <p className="text-3xl font-semibold tracking-tight tabular-nums">{formatPercent(data.conversion30d)}</p>
            <p className="mt-1 text-xs text-muted-foreground">Last 30 days · {data.paid30d}/{data.checkouts30d} checkouts paid</p>
          </Kpi>
          <Kpi label="Average order value" hint="Paid orders, last 30 days (all time if none)">
            {average.length ? (
              <div className="space-y-1">{average.map((row) => <p key={row.currency} className="text-3xl font-semibold tracking-tight tabular-nums">{formatMoney(row.averageMinor, row.currency)}<span className="ml-2 text-xs font-medium text-muted-foreground">{row.currency}</span></p>)}</div>
            ) : <p className="text-3xl font-semibold tracking-tight text-muted-foreground">—</p>}
          </Kpi>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi label="Open checkouts" hint="Started, not paid yet"><p className="text-3xl font-semibold tabular-nums">{data.pendingCheckouts.toLocaleString()}</p></Kpi>
          <Kpi label="Abandoned" hint="Unpaid for more than 24 hours"><p className="text-3xl font-semibold tabular-nums">{data.abandonedCheckouts.toLocaleString()}</p></Kpi>
          <Kpi label="Failed payments" hint="Declined or errored at Razorpay"><p className="text-3xl font-semibold tabular-nums">{data.failedPayments.toLocaleString()}</p></Kpi>
          <Kpi label="Customer files" hint={`${data.files.ordersWithNotes.toLocaleString()} paid ${data.files.ordersWithNotes === 1 ? "order has" : "orders have"} notes`}>
            <p className="flex items-baseline gap-2 text-3xl font-semibold tabular-nums"><FileText className="size-5 self-center text-muted-foreground" aria-hidden />{data.files.totalFiles.toLocaleString()}<span className="text-xs font-medium text-muted-foreground">{formatBytes(data.files.totalBytes)} · {data.files.ordersWithFiles} {data.files.ordersWithFiles === 1 ? "order" : "orders"}</span></p>
          </Kpi>
        </div>
      </section>

      <section aria-labelledby="lc-charts" className="grid gap-4 xl:grid-cols-2">
        <h2 id="lc-charts" className="sr-only">Charts, last 30 days (UTC)</h2>
        <Card className="min-w-0">
          <CardHeader><CardTitle className="text-base">Orders per day</CardTitle><CardDescription>Checkouts started vs paid · last 30 days (UTC)</CardDescription></CardHeader>
          <CardContent>
            {hasOrderActivity ? (
              <div role="img" aria-label="Bar chart of checkouts started and paid orders per day for the last 30 days">
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={days} accessibilityLayer={false}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" minTickGap={24} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={28} />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="checkouts" name="Checkouts started" fill="var(--chart-3)" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="paid" name="Paid" fill="var(--chart-1)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : <p className="py-10 text-center text-sm text-muted-foreground">No checkouts in the last 30 days.</p>}
          </CardContent>
        </Card>
        <Card className="min-w-0">
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><CardTitle className="text-base">Revenue per day</CardTitle><CardDescription>Paid orders by payment date · {currency}</CardDescription></div>
              {currencies.length > 1 ? (
                <div className="inline-flex rounded-lg border bg-muted/40 p-0.5" role="group" aria-label="Revenue currency">
                  {currencies.map((code) => (
                    <button key={code} type="button" aria-pressed={code === currency} onClick={() => setChosen(code)} className={cn("rounded-md px-2.5 py-1 text-xs font-medium", code === currency ? "bg-background shadow" : "text-muted-foreground")}>{code}</button>
                  ))}
                </div>
              ) : null}
            </div>
          </CardHeader>
          <CardContent>
            {hasRevenue ? (
              <div role="img" aria-label={`Bar chart of ${currency} revenue per day for the last 30 days`}>
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={days} accessibilityLayer={false}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" minTickGap={24} />
                    <YAxis tick={{ fontSize: 11 }} width={44} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(value) => formatMoney(Number(value) * 100, currency)} />
                    <Bar dataKey="revenue" name="Revenue" fill="var(--chart-2)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : <p className="py-10 text-center text-sm text-muted-foreground">No paid orders in {currency} in the last 30 days.</p>}
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="lc-funnel" className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base"><h2 id="lc-funnel">Conversion funnel</h2></CardTitle><CardDescription>Last 30 days (UTC). Page views need the tracking script on launch-cut.com.</CardDescription></CardHeader>
          <CardContent>
            <ol className="space-y-4">
              <FunnelRow label="Page views" value={funnel.pageViews} base={funnelBase} previous={null} />
              <FunnelRow label="Order button clicks" value={funnel.checkoutClicks} base={funnelBase} previous={funnel.pageViews} />
              <FunnelRow label="Checkouts started" value={funnel.checkoutsStarted} base={funnelBase} previous={funnel.checkoutClicks} />
              <FunnelRow label="Paid" value={funnel.paid} base={funnelBase} previous={funnel.checkoutsStarted} />
            </ol>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base"><h2>Delivery pipeline</h2></CardTitle><CardDescription>All paid orders by fulfilment status</CardDescription></CardHeader>
          <CardContent>
            <dl className="grid grid-cols-3 gap-4">
              {([["To do", data.pipeline.new], ["In production", data.pipeline.inProgress], ["Delivered", data.pipeline.resolved]] as const).map(([label, value]) => (
                <div key={label} className="rounded-lg border bg-muted/20 p-4"><dt className="text-sm text-muted-foreground">{label}</dt><dd className="mt-1 text-3xl font-semibold tabular-nums">{value.toLocaleString()}</dd></div>
              ))}
            </dl>
            {pipelineTotal > 0 ? (
              <div className="mt-4 flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                <div className="bg-sky-500" style={{ width: `${(data.pipeline.new / pipelineTotal) * 100}%` }} />
                <div className="bg-amber-500" style={{ width: `${(data.pipeline.inProgress / pipelineTotal) * 100}%` }} />
                <div className="bg-emerald-500" style={{ width: `${(data.pipeline.resolved / pipelineTotal) * 100}%` }} />
              </div>
            ) : <p className="mt-4 text-sm text-muted-foreground">No paid orders yet.</p>}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
