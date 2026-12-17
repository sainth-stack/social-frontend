import type { ContactSubmission, LaunchCutOrder } from "@/types/admin";

/** Format an amount held in minor units (cents / paise). Whole amounts drop the decimals: $99, ₹8,299. */
export function formatMoney(minor: number, currency: string): string {
  const code = (currency || "USD").toUpperCase();
  const major = minor / 100;
  try {
    return new Intl.NumberFormat(code === "INR" ? "en-IN" : "en-US", {
      style: "currency",
      currency: code,
      minimumFractionDigits: Number.isInteger(major) ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(major);
  } catch {
    return `${code} ${major.toFixed(2)}`;
  }
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function formatDateTime(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function formatDate(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, { dateStyle: "medium" });
}

export function formatPercent(rate: number): string {
  return `${(rate * 100).toFixed(rate > 0 && rate < 0.1 ? 1 : 0)}%`;
}

/** Fulfilment statuses are stored as new / in_progress / resolved; LaunchCut names them for delivery work. */
export const fulfilmentLabels: Record<ContactSubmission["status"], string> = {
  new: "To do",
  in_progress: "In production",
  resolved: "Delivered",
};

export function paymentStatusLabel(order: Pick<LaunchCutOrder, "paymentStatus" | "abandoned">): string {
  if (order.abandoned) return "Abandoned";
  switch (order.paymentStatus) {
    case "paid": return "Paid";
    case "failed": return "Failed";
    default: return "Awaiting payment";
  }
}

export function rawPaymentStatusLabel(status: string): string {
  switch (status) {
    case "paid": return "Paid";
    case "failed": return "Failed";
    case "created": return "Created";
    default: return "Pending";
  }
}

/** Human delivery countdown, e.g. "Due in 5h" or "Overdue by 2d". */
export function dueLabel(dueAt: string | null | undefined, now: number = Date.now()): string | null {
  if (!dueAt) return null;
  const due = new Date(dueAt).getTime();
  if (Number.isNaN(due)) return null;
  const diff = due - now;
  const abs = Math.abs(diff);
  const hours = Math.floor(abs / 3_600_000);
  const span = hours >= 48 ? `${Math.floor(hours / 24)}d` : hours >= 1 ? `${hours}h` : `${Math.max(1, Math.floor(abs / 60_000))}m`;
  return diff < 0 ? `Overdue by ${span}` : `Due in ${span}`;
}
