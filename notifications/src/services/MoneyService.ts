import { File } from 'expo-file-system';

import { apiRequest } from '@/lib/api';

export type AccountType = 'savings' | 'current' | 'credit_card' | 'wallet' | 'other';
export type Direction = 'debit' | 'credit';

export interface MoneyAccount {
  id: string;
  name: string;
  bank: string | null;
  type: AccountType;
  last4: string | null;
  currency: string;
  transactionCount: number;
  firstDate: string | null;
  lastDate: string | null;
  balance: number | null;
  balanceDate: string | null;
  statementCount: number;
}

export interface AccountInput {
  name: string;
  bank: string | null;
  type: AccountType;
  last4: string | null;
}

export interface MoneyTransaction {
  id: string;
  accountId: string;
  date: string;
  description: string;
  merchant: string;
  amount: number;
  direction: Direction;
  balance: number | null;
  category: string;
  categorizedBy: string | null;
  note: string | null;
}

export interface Statement {
  id: string;
  accountId: string;
  fileName: string;
  fileType: string;
  periodStart: string;
  periodEnd: string;
  importedCount: number;
  duplicateCount: number;
  createdAt: string;
}

export interface UploadResult {
  statement: Statement;
  imported: number;
  duplicates: number;
  period: { from: string; to: string };
  topCategories: { category: string; amount: number }[];
}

export interface CategorySpend {
  category: string;
  amount: number;
  count: number;
  share: number;
  previousAmount: number;
}

export interface RecurringPayment {
  merchant: string;
  category: string | null;
  averageAmount: number;
  cadence: 'monthly' | 'weekly';
  count: number;
  lastDate: string;
  nextDate: string;
  monthlyCost: number;
}

export interface MoneySummary {
  range: { from: string; to: string; days: number };
  coverage: { from: string | null; to: string | null };
  totals: { income: number; expense: number; net: number; count: number; savingsRate: number | null; dailyAverageSpend: number };
  previous: { income: number; expense: number; net: number; count: number };
  byCategory: CategorySpend[];
  incomeSources: { category: string; amount: number }[];
  topMerchants: { merchant: string; amount: number; count: number; category: string | null }[];
  trend: { granularity: 'day' | 'month'; points: { key: string; label: string; income: number; expense: number }[] };
  largest: MoneyTransaction[];
  recurring: RecurringPayment[];
}

export interface MoneyInsights {
  headline: string;
  highlights: string[];
  suggestions: { title: string; detail: string; monthlySaving: number | null }[];
  watchOuts: string[];
  generatedAt: string;
}

export interface TransactionPage {
  items: MoneyTransaction[];
  total: number;
  totalDebit: number;
  totalCredit: number;
}

type Raw = Record<string, unknown>;

const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const strOrNull = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);
const num = (value: unknown): number => (typeof value === 'number' ? value : 0);
const numOrNull = (value: unknown): number | null => (typeof value === 'number' ? value : null);

function mapAccount(raw: Raw): MoneyAccount {
  return {
    id: str(raw.id),
    name: str(raw.name),
    bank: strOrNull(raw.bank),
    type: (str(raw.type) || 'savings') as AccountType,
    last4: strOrNull(raw.last4),
    currency: str(raw.currency) || 'INR',
    transactionCount: num(raw.transaction_count),
    firstDate: strOrNull(raw.first_date),
    lastDate: strOrNull(raw.last_date),
    balance: numOrNull(raw.balance),
    balanceDate: strOrNull(raw.balance_date),
    statementCount: num(raw.statement_count),
  };
}

export function mapTransaction(raw: Raw): MoneyTransaction {
  return {
    id: str(raw.id),
    accountId: str(raw.account_id),
    date: str(raw.date),
    description: str(raw.description),
    merchant: str(raw.merchant) || 'Unknown',
    amount: num(raw.amount),
    direction: raw.direction === 'credit' ? 'credit' : 'debit',
    balance: numOrNull(raw.balance),
    category: str(raw.category) || 'Other',
    categorizedBy: strOrNull(raw.categorized_by),
    note: strOrNull(raw.note),
  };
}

function mapStatement(raw: Raw): Statement {
  return {
    id: str(raw.id),
    accountId: str(raw.account_id),
    fileName: str(raw.file_name),
    fileType: str(raw.file_type),
    periodStart: str(raw.period_start),
    periodEnd: str(raw.period_end),
    importedCount: num(raw.imported_count),
    duplicateCount: num(raw.duplicate_count),
    createdAt: str(raw.created_at),
  };
}

export async function listAccounts(): Promise<MoneyAccount[]> {
  return (await apiRequest<Raw[]>('/dayflow/money/accounts')).map(mapAccount);
}

export async function createAccount(input: AccountInput): Promise<MoneyAccount> {
  return mapAccount(await apiRequest<Raw>('/dayflow/money/accounts', { method: 'POST', body: input }));
}

export async function updateAccount(id: string, input: AccountInput): Promise<MoneyAccount> {
  return mapAccount(await apiRequest<Raw>(`/dayflow/money/accounts/${id}`, { method: 'PUT', body: input }));
}

export async function deleteAccount(id: string): Promise<void> {
  await apiRequest<void>(`/dayflow/money/accounts/${id}`, { method: 'DELETE' });
}

export async function listStatements(accountId?: string): Promise<Statement[]> {
  return (await apiRequest<Raw[]>('/dayflow/money/statements', { query: { account_id: accountId } })).map(mapStatement);
}

export async function deleteStatement(id: string): Promise<void> {
  await apiRequest<void>(`/dayflow/money/statements/${id}`, { method: 'DELETE' });
}

export interface PickedFile {
  uri: string;
  name: string;
  mimeType: string | null;
  size: number | null;
}

export async function uploadStatement(accountId: string, file: PickedFile, password?: string): Promise<UploadResult> {
  const form = new FormData();
  form.append('account_id', accountId);
  if (password) form.append('password', password);
  // Expo's fetch rejects React Native's { uri } parts; it accepts any part with bytes(). The picker's cached copy
  // has a random name, so the original file name is sent explicitly (the server reads the extension).
  const part = { name: file.name, type: file.mimeType ?? 'application/octet-stream', bytes: () => new File(file.uri).bytes() };
  form.append('file', part as unknown as Blob);
  const raw = await apiRequest<Raw>('/dayflow/money/statements', { method: 'POST', form, timeoutMs: 180_000 });
  const period = (raw.period ?? {}) as Raw;
  return {
    statement: mapStatement((raw.statement ?? {}) as Raw),
    imported: num(raw.imported),
    duplicates: num(raw.duplicates),
    period: { from: str(period.from), to: str(period.to) },
    topCategories: ((raw.top_categories ?? []) as Raw[]).map((item) => ({ category: str(item.category), amount: num(item.amount) })),
  };
}

export interface TransactionFilters {
  accountId?: string | null;
  from?: string;
  to?: string;
  category?: string | null;
  direction?: Direction | null;
  q?: string;
  limit?: number;
  offset?: number;
}

export async function listTransactions(filters: TransactionFilters): Promise<TransactionPage> {
  const raw = await apiRequest<Raw>('/dayflow/money/transactions', {
    query: {
      account_id: filters.accountId,
      from: filters.from,
      to: filters.to,
      category: filters.category,
      direction: filters.direction,
      q: filters.q?.trim(),
      limit: filters.limit ?? 50,
      offset: filters.offset ?? 0,
    },
  });
  return {
    items: ((raw.items ?? []) as Raw[]).map(mapTransaction),
    total: num(raw.total),
    totalDebit: num(raw.total_debit),
    totalCredit: num(raw.total_credit),
  };
}

export async function updateTransaction(id: string, patch: { category?: string; note?: string; applyToMerchant?: boolean }): Promise<{ transaction: MoneyTransaction; updatedSimilar: number }> {
  const raw = await apiRequest<Raw>(`/dayflow/money/transactions/${id}`, {
    method: 'PATCH',
    body: { category: patch.category, note: patch.note, apply_to_merchant: patch.applyToMerchant ?? false },
  });
  return { transaction: mapTransaction((raw.transaction ?? {}) as Raw), updatedSimilar: num(raw.updated_similar) };
}

export async function getSummary(from: string, to: string, accountId?: string | null): Promise<MoneySummary> {
  const raw = await apiRequest<Raw>('/dayflow/money/summary', { query: { from, to, account_id: accountId } });
  const totals = (raw.totals ?? {}) as Raw;
  const previous = (raw.previous ?? {}) as Raw;
  const trend = (raw.trend ?? {}) as Raw;
  const coverage = (raw.coverage ?? {}) as Raw;
  const range = (raw.range ?? {}) as Raw;
  return {
    range: { from: str(range.from), to: str(range.to), days: num(range.days) },
    coverage: { from: strOrNull(coverage.from), to: strOrNull(coverage.to) },
    totals: {
      income: num(totals.income),
      expense: num(totals.expense),
      net: num(totals.net),
      count: num(totals.count),
      savingsRate: numOrNull(totals.savings_rate),
      dailyAverageSpend: num(totals.daily_average_spend),
    },
    previous: { income: num(previous.income), expense: num(previous.expense), net: num(previous.net), count: num(previous.count) },
    byCategory: ((raw.by_category ?? []) as Raw[]).map((item) => ({
      category: str(item.category),
      amount: num(item.amount),
      count: num(item.count),
      share: num(item.share),
      previousAmount: num(item.previous_amount),
    })),
    incomeSources: ((raw.income_sources ?? []) as Raw[]).map((item) => ({ category: str(item.category), amount: num(item.amount) })),
    topMerchants: ((raw.top_merchants ?? []) as Raw[]).map((item) => ({
      merchant: str(item.merchant),
      amount: num(item.amount),
      count: num(item.count),
      category: strOrNull(item.category),
    })),
    trend: {
      granularity: trend.granularity === 'month' ? 'month' : 'day',
      points: ((trend.points ?? []) as Raw[]).map((point) => ({ key: str(point.key), label: str(point.label), income: num(point.income), expense: num(point.expense) })),
    },
    largest: ((raw.largest ?? []) as Raw[]).map(mapTransaction),
    recurring: ((raw.recurring ?? []) as Raw[]).map((item) => ({
      merchant: str(item.merchant),
      category: strOrNull(item.category),
      averageAmount: num(item.average_amount),
      cadence: item.cadence === 'weekly' ? 'weekly' : 'monthly',
      count: num(item.count),
      lastDate: str(item.last_date),
      nextDate: str(item.next_date),
      monthlyCost: num(item.monthly_cost),
    })),
  };
}

export async function getInsights(from: string, to: string, accountId: string | null, refresh = false): Promise<MoneyInsights> {
  const raw = await apiRequest<Raw>('/dayflow/money/insights', { method: 'POST', timeoutMs: 90_000, body: { from, to, account_id: accountId, refresh } });
  return {
    headline: str(raw.headline),
    highlights: ((raw.highlights ?? []) as unknown[]).map(str).filter(Boolean),
    suggestions: ((raw.suggestions ?? []) as Raw[]).map((item) => ({ title: str(item.title), detail: str(item.detail), monthlySaving: numOrNull(item.monthly_saving) })),
    watchOuts: ((raw.watch_outs ?? []) as unknown[]).map(str).filter(Boolean),
    generatedAt: str(raw.generated_at),
  };
}
