export const MONEY_CATEGORIES = [
  'Income',
  'Refunds',
  'Transfers',
  'Self Transfer',
  'Credit Card Payment',
  'Food & Dining',
  'Groceries',
  'Shopping',
  'Transport',
  'Fuel',
  'Bills & Utilities',
  'Rent',
  'EMI & Loans',
  'Investments',
  'Insurance',
  'Health',
  'Entertainment',
  'Subscriptions',
  'Travel',
  'Education',
  'Cash Withdrawal',
  'Fees & Charges',
  'Other',
] as const;

export type MoneyCategory = (typeof MONEY_CATEGORIES)[number];

export const CATEGORY_COLORS: Record<string, string> = {
  Income: '#1F8A4C',
  Refunds: '#2BA37A',
  Transfers: '#64748B',
  'Self Transfer': '#94A3B8',
  'Credit Card Payment': '#94A3B8',
  'Food & Dining': '#F97316',
  Groceries: '#84CC16',
  Shopping: '#EC4899',
  Transport: '#0EA5E9',
  Fuel: '#F59E0B',
  'Bills & Utilities': '#6366F1',
  Rent: '#8B5CF6',
  'EMI & Loans': '#C2413B',
  Investments: '#14B8A6',
  Insurance: '#06B6D4',
  Health: '#EF4444',
  Entertainment: '#D946EF',
  Subscriptions: '#A855F7',
  Travel: '#3B82F6',
  Education: '#22C55E',
  'Cash Withdrawal': '#78716C',
  'Fees & Charges': '#B45309',
  Other: '#9A9EA6',
};

export function categoryColor(category: string | null | undefined): string {
  return CATEGORY_COLORS[category ?? 'Other'] ?? CATEGORY_COLORS.Other;
}

/** Indian digit grouping: 1234567.5 -> "12,34,567.50". */
export function groupIndian(value: number, decimals = 0): string {
  const fixed = Math.abs(value).toFixed(decimals);
  const [whole, fraction] = fixed.split('.');
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest ? `${rest},` : ''}${last3}${fraction ? `.${fraction}` : ''}`;
}

export function formatMoney(value: number, options: { decimals?: boolean; signed?: boolean } = {}): string {
  const abs = Math.abs(value);
  const hasPaise = Math.round(abs * 100) % 100 !== 0;
  const sign = value < 0 ? '−' : options.signed && value > 0 ? '+' : '';
  return `${sign}₹${groupIndian(abs, options.decimals && hasPaise ? 2 : 0)}`;
}

/** Short labels for charts and tight spaces: ₹950, ₹12.4K, ₹3.2L, ₹1.1Cr. */
export function formatMoneyCompact(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '−' : '';
  const trim = (number: number) => (number >= 100 ? Math.round(number).toString() : number.toFixed(1).replace(/\.0$/, ''));
  if (abs >= 1e7) return `${sign}₹${trim(abs / 1e7)}Cr`;
  if (abs >= 1e5) return `${sign}₹${trim(abs / 1e5)}L`;
  if (abs >= 1e3) return `${sign}₹${trim(abs / 1e3)}K`;
  return `${sign}₹${Math.round(abs)}`;
}

export function percentChange(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

export const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  savings: 'Savings',
  current: 'Current',
  credit_card: 'Credit card',
  wallet: 'Wallet',
  other: 'Other',
};

export function accountLabel(account: { name: string; last4: string | null }): string {
  return account.last4 ? `${account.name} ··${account.last4}` : account.name;
}

export function fileSizeLabel(bytes: number | null | undefined): string {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
