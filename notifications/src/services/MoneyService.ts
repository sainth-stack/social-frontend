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

export interface MerchantSpend {
  merchant: string;
  amount: number;
  count: number;
}

export interface CategorySpend {
  category: string;
  amount: number;
  count: number;
  share: number;
  previousAmount: number;
  /** Top merchants inside the category. */
  merchants: MerchantSpend[];
}

export interface CategoryDetail {
  category: string;
  kind: SpendKind;
  direction: Direction;
  range: { from: string; to: string; days: number };
  totals: {
    amount: number; count: number; average: number; median: number; share: number;
    previousAmount: number; previousCount: number; changePercent: number | null; perWeek: number; monthlyAmount: number;
  };
  merchants: (MerchantSpend & { average: number; share: number; firstDate: string; lastDate: string })[];
  weekdays: { day: string; amount: number; count: number }[];
  sizeBands: { label: string; count: number; amount: number }[];
  trend: { granularity: 'day' | 'month'; points: { key: string; label: string; amount: number }[] };
  history: { key: string; label: string; amount: number; count: number }[];
  largest: MoneyTransaction[];
  recurring: RecurringPayment[];
}

export type CategoryVerdict = 'healthy' | 'watch' | 'high';

export interface CategoryInsights {
  verdict: CategoryVerdict | null;
  summary: string;
  patterns: string[];
  actions: { title: string; detail: string; monthlySaving: number | null }[];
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
  totals: { income: number; expense: number; net: number; count: number; savingsRate: number | null; dailyAverageSpend: number; fixedExpense: number; flexibleExpense: number };
  previous: { income: number; expense: number; net: number; count: number };
  byCategory: CategorySpend[];
  incomeSources: { category: string; amount: number }[];
  topMerchants: { merchant: string; amount: number; count: number; category: string | null }[];
  /** `fixed` is the part of `expense` that went to rent, EMIs, insurance and investments. */
  trend: { granularity: 'day' | 'month'; points: { key: string; label: string; income: number; expense: number; fixed: number }[] };
  largest: MoneyTransaction[];
  recurring: RecurringPayment[];
}

export type SpendKind = 'essential' | 'lifestyle' | 'savings' | 'other';

export interface MoneyInsights {
  headline: string;
  /** Percent of spending per kind, computed on the server. */
  split: Record<SpendKind, number>;
  categories: { category: string; kind: SpendKind; amount: number; share: number; changePercent: number | null; note: string | null }[];
  /** Free-text observations from servers that predate `categories`. */
  highlights: string[];
  suggestions: { title: string; detail: string; category: string | null; monthlySaving: number | null }[];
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
      fixedExpense: num(totals.fixed_expense),
      flexibleExpense: num(totals.flexible_expense ?? totals.expense),
    },
    previous: { income: num(previous.income), expense: num(previous.expense), net: num(previous.net), count: num(previous.count) },
    byCategory: ((raw.by_category ?? []) as Raw[]).map((item) => ({
      category: str(item.category),
      amount: num(item.amount),
      count: num(item.count),
      share: num(item.share),
      previousAmount: num(item.previous_amount),
      merchants: ((item.merchants ?? []) as Raw[]).map(mapMerchant),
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
      points: ((trend.points ?? []) as Raw[]).map((point) => ({ key: str(point.key), label: str(point.label), income: num(point.income), expense: num(point.expense), fixed: num(point.fixed) })),
    },
    largest: ((raw.largest ?? []) as Raw[]).map(mapTransaction),
    recurring: ((raw.recurring ?? []) as Raw[]).map(mapRecurring),
  };
}

function mapMerchant(item: Raw): MerchantSpend {
  return { merchant: str(item.merchant) || 'Unknown', amount: num(item.amount), count: num(item.count) };
}

function mapRecurring(item: Raw): RecurringPayment {
  return {
    merchant: str(item.merchant),
    category: strOrNull(item.category),
    averageAmount: num(item.average_amount),
    cadence: item.cadence === 'weekly' ? 'weekly' : 'monthly',
    count: num(item.count),
    lastDate: str(item.last_date),
    nextDate: str(item.next_date),
    monthlyCost: num(item.monthly_cost),
  };
}

const spendKind = (value: unknown): SpendKind => (['essential', 'lifestyle', 'savings'].includes(str(value)) ? str(value) : 'other') as SpendKind;

export async function getCategoryDetail(category: string, from: string, to: string, accountId?: string | null): Promise<CategoryDetail> {
  const raw = await apiRequest<Raw>('/dayflow/money/category', { query: { category, from, to, account_id: accountId } });
  const totals = (raw.totals ?? {}) as Raw;
  const range = (raw.range ?? {}) as Raw;
  const trend = (raw.trend ?? {}) as Raw;
  return {
    category: str(raw.category),
    kind: spendKind(raw.kind),
    direction: raw.direction === 'credit' ? 'credit' : 'debit',
    range: { from: str(range.from), to: str(range.to), days: num(range.days) },
    totals: {
      amount: num(totals.amount),
      count: num(totals.count),
      average: num(totals.average),
      median: num(totals.median),
      share: num(totals.share),
      previousAmount: num(totals.previous_amount),
      previousCount: num(totals.previous_count),
      changePercent: numOrNull(totals.change_percent),
      perWeek: num(totals.per_week),
      monthlyAmount: num(totals.monthly_amount),
    },
    merchants: ((raw.merchants ?? []) as Raw[]).map((item) => ({
      ...mapMerchant(item), average: num(item.average), share: num(item.share), firstDate: str(item.first_date), lastDate: str(item.last_date),
    })),
    weekdays: ((raw.weekdays ?? []) as Raw[]).map((item) => ({ day: str(item.day), amount: num(item.amount), count: num(item.count) })),
    sizeBands: ((raw.size_bands ?? []) as Raw[]).map((item) => ({ label: str(item.label), count: num(item.count), amount: num(item.amount) })),
    trend: {
      granularity: trend.granularity === 'month' ? 'month' : 'day',
      points: ((trend.points ?? []) as Raw[]).map((point) => ({ key: str(point.key), label: str(point.label), amount: num(point.amount) })),
    },
    history: ((raw.history ?? []) as Raw[]).map((item) => ({ key: str(item.key), label: str(item.label), amount: num(item.amount), count: num(item.count) })),
    largest: ((raw.largest ?? []) as Raw[]).map(mapTransaction),
    recurring: ((raw.recurring ?? []) as Raw[]).map(mapRecurring),
  };
}

export async function getCategoryInsights(category: string, from: string, to: string, accountId: string | null, refresh = false): Promise<CategoryInsights> {
  const raw = await apiRequest<Raw>('/dayflow/money/category/insights', { method: 'POST', timeoutMs: 90_000, body: { category, from, to, account_id: accountId, refresh } });
  const verdict = str(raw.verdict);
  return {
    verdict: verdict === 'healthy' || verdict === 'watch' || verdict === 'high' ? verdict : null,
    summary: str(raw.summary),
    patterns: ((raw.patterns ?? []) as unknown[]).map(str).filter(Boolean),
    actions: ((raw.actions ?? []) as Raw[]).map((item) => ({ title: str(item.title), detail: str(item.detail), monthlySaving: numOrNull(item.monthly_saving) })),
  };
}

/** Has the AI re-check categories and merchant names of already imported transactions (user corrections are kept). */
export async function recategorizeWithAi(accountId: string | null): Promise<{ reviewed: number; changed: number }> {
  const raw = await apiRequest<Raw>('/dayflow/money/recategorize', { method: 'POST', timeoutMs: 180_000, body: { account_id: accountId } });
  return { reviewed: num(raw.reviewed), changed: num(raw.changed) };
}

export async function getInsights(from: string, to: string, accountId: string | null, refresh = false): Promise<MoneyInsights> {
  const raw = await apiRequest<Raw>('/dayflow/money/insights', { method: 'POST', timeoutMs: 90_000, body: { from, to, account_id: accountId, refresh } });
  return {
    headline: str(raw.headline),
    split: {
      essential: num((raw.split as Raw | undefined)?.essential),
      lifestyle: num((raw.split as Raw | undefined)?.lifestyle),
      savings: num((raw.split as Raw | undefined)?.savings),
      other: num((raw.split as Raw | undefined)?.other),
    },
    categories: ((raw.categories ?? []) as Raw[]).map((item) => ({
      category: str(item.category),
      kind: spendKind(item.kind),
      amount: num(item.amount),
      share: num(item.share),
      changePercent: numOrNull(item.change_percent),
      note: str(item.note) || null,
    })),
    highlights: ((raw.highlights ?? []) as unknown[]).map(str).filter(Boolean),
    suggestions: ((raw.suggestions ?? []) as Raw[]).map((item) => ({
      title: str(item.title), detail: str(item.detail), category: str(item.category) || null, monthlySaving: numOrNull(item.monthly_saving),
    })),
    watchOuts: ((raw.watch_outs ?? []) as unknown[]).map(str).filter(Boolean),
    generatedAt: str(raw.generated_at),
  };
}
