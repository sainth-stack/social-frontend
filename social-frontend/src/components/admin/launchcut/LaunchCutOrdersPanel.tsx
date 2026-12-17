"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Download, ExternalLink, FileText, Paperclip } from "lucide-react";
import adminApi from "@/api/endpoints/admin.api";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import type {
  ContactAttachment,
  ContactSubmission,
  LaunchCutAttentionFilter,
  LaunchCutOrder,
  LaunchCutOrderList,
  LaunchCutPaymentFilter,
} from "@/types/admin";
import { AdminFilters, AdminTableView } from "../AdminMobile";
import { Chip, type ChipTone } from "./Chip";
import {
  dueLabel,
  formatBytes,
  formatDate,
  formatDateTime,
  formatMoney,
  fulfilmentLabels,
  paymentStatusLabel,
  rawPaymentStatusLabel,
} from "./format";

type Status = ContactSubmission["status"];
type Filters = {
  search: string;
  payment: LaunchCutPaymentFilter;
  status: Status | "all";
  attention: LaunchCutAttentionFilter | "all";
  page: number;
};

const PAGE_SIZE = 20;
const statusOptions = (Object.keys(fulfilmentLabels) as Status[]).map((value) => ({ value, label: fulfilmentLabels[value] }));
const attentionOptions: { value: Filters["attention"]; label: string }[] = [
  { value: "all", label: "All orders" },
  { value: "overdue", label: "Overdue" },
  { value: "due_soon", label: "Due within 12h" },
  { value: "not_started", label: "Not started" },
];
const paymentOptions: { value: LaunchCutPaymentFilter; label: string }[] = [
  { value: "all", label: "All payments" },
  { value: "paid", label: "Paid" },
  { value: "pending", label: "Awaiting payment" },
  { value: "failed", label: "Failed" },
];

function paymentTone(order: Pick<LaunchCutOrder, "paymentStatus" | "abandoned">): ChipTone {
  if (order.abandoned) return "slate";
  return order.paymentStatus === "paid" ? "green" : order.paymentStatus === "failed" ? "red" : "amber";
}
const fulfilmentTone: Record<Status, ChipTone> = { new: "blue", in_progress: "amber", resolved: "green" };

function useOrders(filters: Filters, reloadKey: number) {
  const [result, setResult] = useState<LaunchCutOrderList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const requestId = useRef(0);

  useEffect(() => {
    const id = ++requestId.current;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      setError(false);
      void adminApi.listLaunchCutOrders({
        search: filters.search.trim() || undefined,
        payment: filters.payment === "all" ? undefined : filters.payment,
        status: filters.status === "all" ? undefined : filters.status,
        attention: filters.attention === "all" ? undefined : filters.attention,
        page: filters.page,
        pageSize: PAGE_SIZE,
      }, controller.signal).then((data) => {
        if (id === requestId.current && !controller.signal.aborted) setResult(data);
      }).catch(() => {
        if (id === requestId.current && !controller.signal.aborted) setError(true);
      }).finally(() => {
        if (id === requestId.current && !controller.signal.aborted) setLoading(false);
      });
    }, filters.search.trim() ? 300 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [filters, reloadKey]);

  return { result, setResult, loading, error };
}

function AttachmentList({ order }: { order: LaunchCutOrder }) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function download(attachment: ContactAttachment) {
    if (busyId) return;
    setBusyId(attachment.id);
    setError("");
    try {
      const { url } = await adminApi.getContactAttachmentDownload(order.id, attachment.id);
      window.location.assign(url);
    } catch {
      setError(`Could not prepare ${attachment.filename}. Try again.`);
    } finally {
      setBusyId(null);
    }
  }

  if (!order.attachments.length) return <p className="text-sm text-muted-foreground">No files uploaded.</p>;
  return (
    <div>
      <ul className="divide-y rounded-lg border">
        {order.attachments.map((attachment) => (
          <li key={attachment.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-3">
              <FileText className="size-5 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0">
                <p className="break-all text-sm font-medium">{attachment.filename}</p>
                <p className="text-xs text-muted-foreground">{formatBytes(attachment.sizeBytes)}{attachment.contentType ? ` · ${attachment.contentType}` : ""}{attachment.uploadedAt ? ` · uploaded ${formatDateTime(attachment.uploadedAt)}` : ""}</p>
              </div>
            </div>
            <Button type="button" variant="outline" size="sm" disabled={busyId !== null} onClick={() => void download(attachment)} aria-label={`Download ${attachment.filename}`}>
              <Download className="mr-1.5 size-4" aria-hidden />{busyId === attachment.id ? "Preparing…" : "Download"}
            </Button>
          </li>
        ))}
      </ul>
      {error ? <p role="alert" className="mt-2 text-sm text-destructive">{error}</p> : null}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm">{children}</dd>
    </div>
  );
}

function OrderCard({ order, saving, disabled, onSave }: {
  order: LaunchCutOrder;
  saving: boolean;
  disabled: boolean;
  onSave: (id: string, status: Status) => Promise<void>;
}) {
  const [status, setStatus] = useState<Status>(order.status);
  const payment = order.payment;
  const due = order.status === "resolved" ? null : dueLabel(order.dueAt);
  const discounted = payment && payment.discountMinor > 0;

  return (
    <Card>
      <CardContent className="space-y-5 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold">{order.name}</h3>
              <Chip tone={paymentTone(order)}>{paymentStatusLabel(order)}</Chip>
              <Chip tone={fulfilmentTone[order.status]}>{fulfilmentLabels[order.status]}</Chip>
              {order.overdue ? <Chip tone="red">{due}</Chip> : order.dueSoon && due ? <Chip tone="amber">{due}</Chip> : null}
            </div>
            <a href={`mailto:${order.email}`} className="break-all text-sm text-primary underline underline-offset-4">{order.email}</a>
          </div>
          <div className="sm:text-right">
            <p className="text-2xl font-semibold tabular-nums">{payment ? formatMoney(payment.amountMinor, payment.currency) : "—"}</p>
            <p className="font-mono text-xs text-muted-foreground">{order.orderRef}</p>
          </div>
        </div>

        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Product URL">
            {order.productUrl ? <a href={order.productUrl} target="_blank" rel="noreferrer" className="inline-flex items-start gap-1 break-all text-primary underline underline-offset-4">{order.productUrl}<ExternalLink className="mt-0.5 size-3 shrink-0" aria-hidden /></a> : "—"}
          </Field>
          <Field label="Checkout started"><time dateTime={order.createdAt}>{formatDateTime(order.createdAt)}</time></Field>
          <Field label="Paid at">{payment?.paidAt ? <time dateTime={payment.paidAt}>{formatDateTime(payment.paidAt)}</time> : "—"}</Field>
          <Field label="Deliver by">{order.dueAt ? <><time dateTime={order.dueAt}>{formatDateTime(order.dueAt)}</time>{due && !order.overdue && !order.dueSoon ? <span className="block text-xs text-muted-foreground">{due}</span> : null}</> : "Starts when paid"}</Field>
        </dl>

        <div className="grid gap-5 lg:grid-cols-2">
          <section aria-label={`Payment details for ${order.orderRef}`} className="space-y-3 rounded-lg border bg-muted/20 p-4">
            <h4 className="text-sm font-semibold">Payment</h4>
            {payment ? (
              <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                <Field label="Status">{rawPaymentStatusLabel(payment.status)}</Field>
                <Field label="Amount">{formatMoney(payment.amountMinor, payment.currency)} <span className="text-xs text-muted-foreground">{payment.currency}</span></Field>
                {discounted ? <Field label="List price / discount">{formatMoney(payment.listPriceMinor, payment.currency)} − {formatMoney(payment.discountMinor, payment.currency)}{payment.couponCode ? ` (${payment.couponCode})` : ""}</Field> : null}
                <Field label="Razorpay payment ID"><span className="font-mono text-xs">{payment.providerPaymentId || "—"}</span></Field>
                <Field label="Razorpay order ID"><span className="font-mono text-xs">{payment.providerOrderId || "—"}</span></Field>
              </dl>
            ) : <p className="text-sm text-muted-foreground">No payment record.</p>}
          </section>
          <section aria-label={`Delivery status for ${order.orderRef}`} className="space-y-3 rounded-lg border bg-muted/20 p-4">
            <h4 className="text-sm font-semibold">Delivery</h4>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1 space-y-1 sm:max-w-56">
                <label htmlFor={`lc-status-${order.id}`} className="text-xs font-medium">Fulfilment status</label>
                <Select value={status} onValueChange={(value) => setStatus(value as Status)} disabled={disabled}>
                  <SelectTrigger id={`lc-status-${order.id}`} aria-label={`Status for ${order.name}`}><SelectValue /></SelectTrigger>
                  <SelectContent>{statusOptions.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <Button onClick={() => void onSave(order.id, status)} disabled={status === order.status || disabled} aria-label={`Save status for ${order.name}`}>{saving ? "Saving…" : "Save"}</Button>
            </div>
            {order.paymentStatus !== "paid" ? <p className="text-xs text-muted-foreground">The 48-hour delivery window starts once payment is confirmed.</p> : null}
          </section>
        </div>

        <section aria-label={`Customer notes for ${order.orderRef}`} className="space-y-2">
          <h4 className="text-sm font-semibold">Customer notes</h4>
          {order.notes ? <p className="whitespace-pre-wrap break-words rounded-lg border bg-muted/20 p-3 text-sm leading-relaxed">{order.notes}</p> : <p className="text-sm text-muted-foreground">No notes provided.</p>}
        </section>

        <section aria-label={`Attachments for ${order.orderRef}`} className="space-y-2">
          <h4 className="flex items-center gap-1.5 text-sm font-semibold"><Paperclip className="size-4" aria-hidden />Attachments ({order.attachments.length}){order.attachments.length ? <span className="text-xs font-normal text-muted-foreground">· {formatBytes(order.attachmentBytes)} total</span> : null}</h4>
          <AttachmentList order={order} />
        </section>
      </CardContent>
    </Card>
  );
}

function PaymentsTable({ rows }: { rows: LaunchCutOrder[] }) {
  return (
    <AdminTableView>
      <div className="overflow-x-auto rounded-lg md:border" role="region" aria-label="LaunchCut payments" tabIndex={0}>
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/50">
            <tr>{["Date", "Customer", "Order", "Amount", "Status", "Razorpay payment", "Razorpay order", "Paid at"].map((label) => <th key={label} scope="col" className="whitespace-nowrap px-4 py-3 font-medium">{label}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((order) => {
              const payment = order.payment;
              return (
                <tr key={order.id} className="border-t align-top">
                  <td data-label="Date" className="whitespace-nowrap px-4 py-3">{formatDate(payment?.createdAt ?? order.createdAt)}</td>
                  <td data-label="Customer" className="min-w-[14rem] px-4 py-3"><span className="block font-medium">{order.name}</span><a href={`mailto:${order.email}`} className="break-all text-xs text-primary underline underline-offset-4">{order.email}</a></td>
                  <td data-label="Order" className="whitespace-nowrap px-4 py-3 font-mono text-xs">{order.orderRef}</td>
                  <td data-label="Amount" className="whitespace-nowrap px-4 py-3 tabular-nums">{payment ? formatMoney(payment.amountMinor, payment.currency) : "—"}{payment && payment.discountMinor > 0 ? <span className="block text-xs text-muted-foreground">−{formatMoney(payment.discountMinor, payment.currency)} discount</span> : null}</td>
                  <td data-label="Status" className="px-4 py-3"><Chip tone={paymentTone(order)}>{paymentStatusLabel(order)}</Chip></td>
                  <td data-label="Razorpay payment" className="min-w-[10rem] px-4 py-3 font-mono text-xs break-all">{payment?.providerPaymentId || "—"}</td>
                  <td data-label="Razorpay order" className="min-w-[10rem] px-4 py-3 font-mono text-xs break-all">{payment?.providerOrderId || "—"}</td>
                  <td data-label="Paid at" className="whitespace-nowrap px-4 py-3">{payment?.paidAt ? formatDateTime(payment.paidAt) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </AdminTableView>
  );
}

export default function LaunchCutOrdersPanel({ mode, initialAttention = "all", reloadKey, onChanged }: {
  mode: "orders" | "payments";
  initialAttention?: LaunchCutAttentionFilter | "all";
  reloadKey: number;
  onChanged: () => void;
}) {
  const [filters, setFilters] = useState<Filters>({ search: "", payment: "all", status: "all", attention: initialAttention, page: 1 });
  const { result, setResult, loading, error } = useOrders(filters, reloadKey);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const saving = useRef(false);
  const noun = mode === "orders" ? "order" : "payment";

  const change = useCallback((next: Partial<Filters>) => setFilters((current) => ({ ...current, page: 1, ...next })), []);
  const activeFilters = Number(filters.payment !== "all") + Number(filters.status !== "all") + Number(filters.attention !== "all");
  const filtered = Boolean(filters.search.trim()) || activeFilters > 0;

  async function saveStatus(id: string, status: Status) {
    if (saving.current) return;
    saving.current = true;
    setSavingId(id);
    setSaveMessage(null);
    try {
      const updated = await adminApi.updateContact(id, { status });
      setResult((current) => current ? { ...current, items: current.items.map((row) => row.id === id ? { ...row, status: updated.status, updatedAt: updated.updatedAt } : row) } : current);
      setSaveMessage({ kind: "ok", text: "Fulfilment status saved." });
      onChanged();
    } catch {
      setSaveMessage({ kind: "error", text: "Could not save the status. Select it again and press Save to retry." });
    } finally {
      saving.current = false;
      setSavingId(null);
    }
  }

  return (
    <div className="space-y-5">
      <Card><CardContent className="flex flex-col gap-4 p-4 lg:flex-row lg:items-end">
        <div className="flex-1 space-y-1.5">
          <label htmlFor={`lc-search-${mode}`} className="text-sm font-medium">Search {mode}</label>
          <Input id={`lc-search-${mode}`} value={filters.search} placeholder="Name, email, URL, notes, file, LC- ref or Razorpay ID" onChange={(event) => change({ search: event.target.value })} />
        </div>
        <AdminFilters activeCount={activeFilters}>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5 sm:w-44">
              <label htmlFor={`lc-payment-${mode}`} className="text-sm font-medium">Payment</label>
              <Select value={filters.payment} onValueChange={(value) => change({ payment: value as LaunchCutPaymentFilter })}>
                <SelectTrigger id={`lc-payment-${mode}`} aria-label="Filter payment"><SelectValue /></SelectTrigger>
                <SelectContent>{paymentOptions.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            {mode === "orders" ? (
              <>
                <div className="space-y-1.5 sm:w-44">
                  <label htmlFor="lc-status-filter" className="text-sm font-medium">Fulfilment</label>
                  <Select value={filters.status} onValueChange={(value) => change({ status: value as Filters["status"] })}>
                    <SelectTrigger id="lc-status-filter" aria-label="Filter fulfilment status"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="all">All statuses</SelectItem>{statusOptions.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5 sm:w-44">
                  <label htmlFor="lc-attention-filter" className="text-sm font-medium">Attention</label>
                  <Select value={filters.attention} onValueChange={(value) => change({ attention: value as Filters["attention"] })}>
                    <SelectTrigger id="lc-attention-filter" aria-label="Filter attention"><SelectValue /></SelectTrigger>
                    <SelectContent>{attentionOptions.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </>
            ) : null}
          </div>
        </AdminFilters>
      </CardContent></Card>

      {saveMessage ? <p role={saveMessage.kind === "error" ? "alert" : "status"} className={saveMessage.kind === "error" ? "rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm" : "text-sm text-muted-foreground"}>{saveMessage.text}</p> : null}
      {error ? <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm">LaunchCut {mode} could not be loaded. {result ? "Showing previously loaded data; it may be out of date." : "No results are available."} Use Refresh to retry.</div> : null}

      <div aria-busy={loading} className="space-y-4">
        {loading && !result ? (
          <div role="status" aria-label={`Loading ${mode}`} className="space-y-4"><span className="sr-only">Loading {mode}…</span>{Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-56 rounded-xl" />)}</div>
        ) : result ? (
          <>
            <p className="text-sm text-muted-foreground" aria-live="polite">{result.total.toLocaleString()} {result.total === 1 ? noun : `${noun}s`}{filtered ? " matching current filters" : ""}{loading ? " · refreshing…" : ""}</p>
            {result.items.length === 0 ? (
              <div className="space-y-3 rounded-xl border bg-card p-8 text-center">
                <h3 className="font-semibold">No {noun}s found</h3>
                <p className="text-sm text-muted-foreground">{filtered ? "Try another search or clear your filters." : "Orders appear here as soon as someone starts checkout on launch-cut.com."}</p>
                {filtered ? <Button variant="outline" onClick={() => change({ search: "", payment: "all", status: "all", attention: "all" })}>Clear filters</Button> : null}
              </div>
            ) : mode === "orders" ? (
              <div className="space-y-4">{result.items.map((order) => <OrderCard key={`${order.id}-${order.updatedAt}-${order.status}`} order={order} saving={savingId === order.id} disabled={loading || savingId !== null} onSave={saveStatus} />)}</div>
            ) : <PaymentsTable rows={result.items} />}
            <nav aria-label={`LaunchCut ${mode} pagination`} className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">Page {result.page} of {Math.max(1, result.totalPages)}</p>
              <div className="flex gap-2">
                <Button variant="outline" disabled={loading || result.page <= 1} onClick={() => setFilters((current) => ({ ...current, page: result.page - 1 }))}>Previous</Button>
                <Button variant="outline" disabled={loading || result.page >= result.totalPages} onClick={() => setFilters((current) => ({ ...current, page: result.page + 1 }))}>Next</Button>
              </div>
            </nav>
          </>
        ) : null}
      </div>
    </div>
  );
}
