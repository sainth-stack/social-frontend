import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { EmptyState } from '@/components/EmptyState';
import { ChevronRight, Landmark, Plus, Repeat, Upload } from '@/components/icons';
import { AiBadge, AiSpark } from '@/components/Brand';
import { ChangeBadge, FIXED_SPEND_COLOR, ShareBar, SpendChart, TransactionRow } from '@/components/MoneyWidgets';
import { RangeSelector } from '@/components/RangeSelector';
import { Button, Card, Chip, Divider, Feedback, Header, IconButton, Section } from '@/components/ui/Controls';
import { Screen } from '@/components/ui/Screen';
import { usePlanner } from '@/contexts/PlannerContext';
import { getInsights, getSummary, listAccounts, listTransactions, recategorizeWithAi, type MoneyAccount, type MoneyInsights, type MoneySummary, type MoneyTransaction, type SpendKind } from '@/services/MoneyService';
import { palette, useTheme } from '@/theme/tokens';
import { formatShortDate, toDateKey } from '@/utils/date';
import { accountLabel, categoryColor, formatMoney, percentChange } from '@/utils/money';
import { buildRange, type DateRange } from '@/utils/ranges';

const PREVIOUS_LABEL: Record<DateRange['preset'], string> = {
  day: 'previous day',
  week: 'last week',
  month: 'last month',
  year: 'last year',
  custom: 'previous period',
};

export function MoneyScreen() {
  const theme = useTheme();
  const { settings } = usePlanner();
  const [accounts, setAccounts] = useState<MoneyAccount[] | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [range, setRange] = useState(() => buildRange('month', toDateKey(new Date()), settings.weekStartsOn));
  const [summary, setSummary] = useState<MoneySummary | null>(null);
  const [summaryScope, setSummaryScope] = useState<string | null>(null);
  const [recent, setRecent] = useState<MoneyTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<{ scope: string; insights: MoneyInsights | null; error: string | null } | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [rechecking, setRechecking] = useState(false);
  const [recheckNote, setRecheckNote] = useState<{ message: string; error: boolean } | null>(null);
  const request = useRef(0);
  const autoReviewed = useRef(new Set<string>());
  const openedLatest = useRef(false);
  const scope = `${accountId ?? 'all'}|${range.startDate}|${range.endDate}`;
  const insights = review?.scope === scope ? review.insights : null;
  const insightsError = review?.scope === scope ? review.error : null;

  const load = useCallback(async () => {
    const id = ++request.current;
    setError(null);
    try {
      const nextAccounts = await listAccounts();
      if (id !== request.current) return;
      setAccounts(nextAccounts);
      const scoped = accountId && nextAccounts.some((account) => account.id === accountId) ? accountId : null;
      if (scoped !== accountId) setAccountId(scoped);
      if (nextAccounts.length === 0) { setSummary(null); setRecent([]); return; }
      const [nextSummary, page] = await Promise.all([
        getSummary(range.startDate, range.endDate, scoped),
        listTransactions({ accountId: scoped, from: range.startDate, to: range.endDate, limit: 6 }),
      ]);
      if (id !== request.current) return;
      setSummary(nextSummary);
      setSummaryScope(`${scoped ?? 'all'}|${range.startDate}|${range.endDate}`);
      setRecent(page.items);
    } catch (err) {
      if (id === request.current) setError(err instanceof Error ? err.message : 'Could not load your money data.');
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [accountId, range.startDate, range.endDate]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const analyze = useCallback(async (refresh = false) => {
    const target = scope;
    setInsightsLoading(true);
    try {
      const next = await getInsights(range.startDate, range.endDate, accountId, refresh);
      setReview({ scope: target, insights: next, error: null });
    } catch (err) {
      setReview((current) => ({ scope: target, insights: current?.scope === target ? current.insights : null, error: err instanceof Error ? err.message : 'Could not analyze this period.' }));
    } finally {
      setInsightsLoading(false);
    }
  }, [scope, range.startDate, range.endDate, accountId]);

  const periodHasSpending = summary !== null && summaryScope === scope && summary.totals.expense > 0;
  useEffect(() => {
    if (!periodHasSpending || insights || autoReviewed.current.has(scope)) return;
    autoReviewed.current.add(scope);
    void analyze(false);
  }, [periodHasSpending, insights, scope, analyze]);

  const recheck = async () => {
    setRechecking(true);
    setRecheckNote(null);
    try {
      const result = await recategorizeWithAi(accountId);
      setReview(null);
      autoReviewed.current.clear();
      setRecheckNote({ message: result.changed > 0 ? `AI corrected ${result.changed} of ${result.reviewed} transactions.` : `AI checked ${result.reviewed} transactions; all were already right.`, error: false });
      await load();
    } catch (err) {
      setRecheckNote({ message: err instanceof Error ? err.message : 'Could not re-check categories.', error: true });
    } finally {
      setRechecking(false);
    }
  };

  const openTransactions = (params: Record<string, string>) =>
    router.push({ pathname: '/money/transactions', params: { from: range.startDate, to: range.endDate, ...(accountId ? { accountId } : {}), ...params } });
  const openCategory = (category: string) =>
    router.push({ pathname: '/money/category', params: { category, from: range.startDate, to: range.endDate, ...(accountId ? { accountId } : {}) } });
  const upload = () => router.push({ pathname: '/money/upload', params: accountId ? { accountId } : {} });
  const coverageTo = summary?.coverage.to ?? null;
  const hasAnyData = Boolean(summary?.coverage.from);
  const emptyPeriod = summary !== null && hasAnyData && summary.totals.count === 0;

  useEffect(() => {
    if (openedLatest.current || !summary || summaryScope !== scope) return;
    openedLatest.current = true;
    if (emptyPeriod && coverageTo && coverageTo < range.startDate) setRange(buildRange(range.preset, coverageTo, settings.weekStartsOn));
  }, [summary, summaryScope, scope, emptyPeriod, coverageTo, range.startDate, range.preset, settings.weekStartsOn]);

  return (
    <Screen refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }}>
      <Header title="Money" subtitle="Spending, savings and patterns from your bank statements."
        right={accounts && accounts.length > 0 ? <IconButton label="Upload statement" tone="accent" onPress={upload}><Upload size={20} color={palette.white} /></IconButton> : undefined} />

      {error ? <Feedback message={error} error /> : null}

      {loading && !accounts ? (
        <View className="items-center py-16"><ActivityIndicator color={theme.accent} /></View>
      ) : accounts && accounts.length === 0 ? (
        <EmptyState
          icon={<Landmark size={22} color={theme.accent} />}
          title="Track where your money goes"
          message="Add a bank account and upload a statement (PDF, CSV or Excel). We read it once, keep only the transactions and delete the file."
          actionLabel="Add account & upload"
          onAction={upload}
        />
      ) : accounts ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 pb-1" className="-mx-5 mb-3" contentContainerStyle={{ paddingHorizontal: 20 }}>
            <Chip small label="All accounts" selected={accountId === null} onPress={() => setAccountId(null)} />
            {accounts.map((account) => <Chip key={account.id} small label={accountLabel(account)} selected={accountId === account.id} onPress={() => setAccountId(account.id)} />)}
            <Chip small label="Manage" selected={false} onPress={() => router.push('/money/accounts')} />
          </ScrollView>
          <RangeSelector range={range} presets={['week', 'month', 'year', 'custom']} weekStartsOn={settings.weekStartsOn} onChange={setRange} allowFuture={false} />

          {!summary ? (
            <View className="items-center py-16"><ActivityIndicator color={theme.accent} /></View>
          ) : !hasAnyData ? (
            <View className="mt-4">
              <EmptyState icon={<Upload size={22} color={theme.accent} />} title="Upload your first statement" message="Download a statement from your bank's app or net banking and upload it here." actionLabel="Upload statement" onAction={upload} />
            </View>
          ) : (
            <Animated.View entering={FadeInDown.duration(260)} className="mt-4 gap-3">
              {emptyPeriod ? (
                <Card>
                  <Text className="text-base font-semibold text-ink dark:text-white">No transactions in this period</Text>
                  <Text className="mt-1 text-sm leading-5 text-ink-muted">
                    Your statements cover {formatShortDate(summary.coverage.from ?? '')} – {formatShortDate(coverageTo ?? '')}. Upload a newer statement or pick another period.
                  </Text>
                  <View className="mt-4 flex-row gap-3">
                    {coverageTo ? <Button size="sm" variant="secondary" title="Go to latest month" onPress={() => setRange(buildRange('month', coverageTo, settings.weekStartsOn))} /> : null}
                    <Button size="sm" title="Upload" onPress={upload} />
                  </View>
                </Card>
              ) : (
                <>
                  <Card>
                    <Text className="text-sm text-ink-muted">Spent</Text>
                    <Text className="mt-1 text-4xl font-semibold tracking-tight text-ink dark:text-white">{formatMoney(summary.totals.expense)}</Text>
                    <View className="mt-2"><ChangeBadge current={summary.totals.expense} previous={summary.previous.expense} againstLabel={PREVIOUS_LABEL[range.preset]} /></View>
                    <View className="mt-5 flex-row">
                      <Stat label="Received" value={formatMoney(summary.totals.income)} tone="text-success" />
                      <Stat label="Net" value={formatMoney(summary.totals.net, { signed: true })} tone={summary.totals.net >= 0 ? 'text-success' : 'text-danger'} />
                      <Stat label="Saved" value={summary.totals.savingsRate === null ? '–' : `${summary.totals.savingsRate}%`} tone="text-ink dark:text-white" />
                    </View>
                    {summary.totals.fixedExpense > 0 && summary.totals.flexibleExpense > 0 ? (
                      <SpendSplit fixed={summary.totals.fixedExpense} flexible={summary.totals.flexibleExpense} />
                    ) : null}
                    <Text className="mt-4 text-xs text-ink-faint">
                      {summary.totals.count} transactions · about {formatMoney(summary.totals.dailyAverageSpend)} a day
                      {coverageTo && coverageTo < range.endDate ? ` · data until ${formatShortDate(coverageTo)}` : ''}
                    </Text>
                  </Card>

                  <InsightsCard insights={insights} loading={insightsLoading} error={insightsError} onAnalyze={() => void analyze(false)} onRefresh={() => void analyze(true)}
                    onOpenCategory={openCategory} />
                </>
              )}
            </Animated.View>
          )}

          {summary && hasAnyData && !emptyPeriod ? (
            <>
              <Section title={summary.trend.granularity === 'month' ? 'Spending by month' : 'Spending by day'}>
                <SpendChart points={summary.trend.points} granularity={summary.trend.granularity} />
              </Section>

              {summary.byCategory.length > 0 ? (
                <Section title="Where it went" action={<Button size="sm" variant="ghost" title={rechecking ? 'Checking…' : 'Re-check with AI'} loading={rechecking} onPress={() => void recheck()} />}>
                  {recheckNote ? <View className="mb-2"><Feedback message={recheckNote.message} error={recheckNote.error} /></View> : null}
                  <Card className="gap-4">
                    {summary.byCategory.map((item) => {
                      const change = summary.previous.count > 0 ? percentChange(item.amount, item.previousAmount) : null;
                      const merchants = item.merchants.map((merchant) => merchant.merchant).filter((name) => name !== 'Unknown').slice(0, 3);
                      return (
                        <Pressable key={item.category} accessibilityRole="button" accessibilityLabel={`${item.category}, ${formatMoney(item.amount)}, open analysis`} onPress={() => openCategory(item.category)} className="active:opacity-70">
                          <View className="mb-1.5 flex-row items-center gap-2">
                            <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: categoryColor(item.category) }} />
                            <Text className="flex-1 text-[15px] font-medium text-ink dark:text-white" numberOfLines={1}>{item.category}</Text>
                            {change !== null && Math.abs(change) >= 5 ? (
                              <Text className={`text-xs font-semibold ${change > 0 ? 'text-danger' : 'text-success'}`}>{change > 0 ? '▲' : '▼'} {Math.abs(change)}%</Text>
                            ) : null}
                            <Text className="w-24 text-right text-[15px] font-semibold text-ink dark:text-white">{formatMoney(item.amount)}</Text>
                            <ChevronRight size={16} color={theme.muted} />
                          </View>
                          <ShareBar percent={item.share} color={categoryColor(item.category)} />
                          <Text className="mt-1.5 text-xs text-ink-muted" numberOfLines={1}>
                            {item.share}% · {item.count} payment{item.count === 1 ? '' : 's'}{merchants.length > 0 ? ` · ${merchants.join(', ')}` : ''}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </Card>
                </Section>
              ) : null}

              {summary.topMerchants.length > 0 ? (
                <Section title="Top merchants">
                  <Card className="py-2">
                    {summary.topMerchants.slice(0, 5).map((item, index) => (
                      <View key={`${item.merchant}-${index}`}>
                        {index > 0 ? <Divider /> : null}
                        <Pressable accessibilityRole="button" onPress={() => openTransactions({ q: item.merchant })} className="flex-row items-center gap-3 py-3 active:opacity-70">
                          <Text className="w-5 text-sm font-semibold text-ink-faint">{index + 1}</Text>
                          <View className="flex-1">
                            <Text className="text-[15px] font-medium text-ink dark:text-white" numberOfLines={1}>{item.merchant}</Text>
                            <Text className="text-xs text-ink-muted">{item.count} payment{item.count === 1 ? '' : 's'}{item.category ? ` · ${item.category}` : ''}</Text>
                          </View>
                          <Text className="text-[15px] font-semibold text-ink dark:text-white">{formatMoney(item.amount)}</Text>
                        </Pressable>
                      </View>
                    ))}
                  </Card>
                </Section>
              ) : null}

              {summary.recurring.length > 0 ? (
                <Section title="Recurring payments">
                  <Card className="py-2">
                    {summary.recurring.slice(0, 6).map((item, index) => (
                      <View key={`${item.merchant}-${index}`}>
                        {index > 0 ? <Divider /> : null}
                        <View className="flex-row items-center gap-3 py-3">
                          <View className="h-9 w-9 items-center justify-center rounded-2xl bg-accent-soft dark:bg-canvas-dark"><Repeat size={16} color={theme.accent} /></View>
                          <View className="flex-1">
                            <Text className="text-[15px] font-medium text-ink dark:text-white" numberOfLines={1}>{item.merchant}</Text>
                            <Text className="text-xs text-ink-muted">{item.cadence === 'monthly' ? 'Monthly' : 'Weekly'} · next around {formatShortDate(item.nextDate)}</Text>
                          </View>
                          <Text className="text-[15px] font-semibold text-ink dark:text-white">{formatMoney(item.averageAmount)}</Text>
                        </View>
                      </View>
                    ))}
                  </Card>
                </Section>
              ) : null}

              {recent.length > 0 ? (
                <Section title="Recent transactions" action={<Button size="sm" variant="ghost" title="See all" onPress={() => openTransactions({})} />}>
                  <Card className="py-1">
                    {recent.map((transaction, index) => (
                      <View key={transaction.id}>
                        {index > 0 ? <Divider /> : null}
                        <TransactionRow transaction={transaction} onPress={() => openTransactions({ q: transaction.merchant })} />
                      </View>
                    ))}
                  </Card>
                </Section>
              ) : null}
            </>
          ) : null}

          <Pressable accessibilityRole="button" onPress={() => router.push('/money/accounts')} className="mt-6 flex-row items-center gap-3 rounded-3xl border border-line bg-card p-4 active:opacity-80 dark:border-line-dark dark:bg-card-dark">
            <View className="h-9 w-9 items-center justify-center rounded-2xl bg-accent-soft dark:bg-canvas-dark"><Landmark size={16} color={theme.accent} /></View>
            <View className="flex-1">
              <Text className="font-semibold text-ink dark:text-white">Accounts & statements</Text>
              <Text className="text-xs text-ink-muted">{accounts.length} account{accounts.length === 1 ? '' : 's'} · add, rename or remove</Text>
            </View>
            <ChevronRight size={18} color={theme.muted} />
          </Pressable>
          <View className="mt-3 flex-row justify-center">
            <Button size="sm" variant="ghost" title="Add another account" icon={<Plus size={16} color={theme.accent} />} onPress={() => router.push({ pathname: '/money/upload', params: { newAccount: '1' } })} />
          </View>
        </>
      ) : null}
    </Screen>
  );
}

function SpendSplit({ fixed, flexible }: { fixed: number; flexible: number }) {
  const theme = useTheme();
  return (
    <View className="mt-5">
      <View className="h-2 flex-row gap-0.5 overflow-hidden rounded-full">
        <View style={{ flex: flexible, backgroundColor: theme.accent }} />
        <View style={{ flex: fixed, backgroundColor: FIXED_SPEND_COLOR }} />
      </View>
      <View className="mt-2.5 flex-row">
        <View className="flex-1">
          <Text className="text-xs text-ink-muted">Day-to-day</Text>
          <Text className="mt-0.5 text-[15px] font-semibold text-ink dark:text-white">{formatMoney(flexible)}</Text>
        </View>
        <View className="flex-1">
          <Text className="text-xs text-ink-muted">Rent, EMIs & fixed</Text>
          <Text className="mt-0.5 text-[15px] font-semibold text-ink dark:text-white">{formatMoney(fixed)}</Text>
        </View>
      </View>
    </View>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <View className="flex-1">
      <Text className="text-xs text-ink-muted">{label}</Text>
      <Text className={`mt-0.5 text-base font-semibold ${tone}`} numberOfLines={1}>{value}</Text>
    </View>
  );
}

const SPEND_KINDS: { key: SpendKind; label: string; color: string }[] = [
  { key: 'essential', label: 'Essentials', color: palette.brand },
  { key: 'lifestyle', label: 'Lifestyle', color: palette.warning },
  { key: 'savings', label: 'Invested', color: palette.success },
  { key: 'other', label: 'Other', color: palette.faint },
];

function ReviewLabel({ children }: { children: string }) {
  return <Text className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-muted">{children}</Text>;
}

function InsightsCard({ insights, loading, error, onAnalyze, onRefresh, onOpenCategory }: {
  insights: MoneyInsights | null; loading: boolean; error: string | null; onAnalyze: () => void; onRefresh: () => void; onOpenCategory: (category: string) => void;
}) {
  const theme = useTheme();
  if (!insights) {
    return (
      <Card>
        <View className="flex-row items-center gap-3">
          <AiBadge size={40} />
          <View className="flex-1">
            <Text className="font-semibold text-ink dark:text-white">AI money review</Text>
            <Text className="text-xs leading-4 text-ink-muted">Where your money went, and 2–3 simple ways to save.</Text>
          </View>
        </View>
        {error ? <Text className="mt-3 text-sm text-danger">{error}</Text> : null}
        <View className="mt-4"><Button title={loading ? 'Analyzing…' : 'Analyze this period'} loading={loading} onPress={onAnalyze} /></View>
      </Card>
    );
  }
  const mix = SPEND_KINDS.filter((kind) => insights.split[kind.key] > 0);
  const totalSaving = insights.suggestions.reduce((sum, item) => sum + (item.monthlySaving ?? 0), 0);
  return (
    <Card>
      <View className="flex-row items-center gap-2">
        <AiBadge size={24} />
        <Text className="flex-1 text-xs font-semibold uppercase tracking-widest text-accent dark:text-accent-dark">AI review</Text>
        <Button size="sm" variant="ghost" title="Refresh" loading={loading} onPress={onRefresh} />
      </View>
      <Text className="mt-2 text-lg font-semibold leading-6 text-ink dark:text-white">{insights.headline}</Text>

      {mix.length > 0 ? (
        <View className="mt-4">
          <View className="h-2.5 flex-row gap-0.5 overflow-hidden rounded-full">
            {mix.map((kind) => <View key={kind.key} style={{ flex: insights.split[kind.key], backgroundColor: kind.color }} />)}
          </View>
          <View className="mt-2 flex-row flex-wrap gap-x-3 gap-y-1">
            {mix.map((kind) => (
              <View key={kind.key} className="flex-row items-center gap-1.5">
                <View className="h-2 w-2 rounded-full" style={{ backgroundColor: kind.color }} />
                <Text className="text-xs text-ink-muted">{kind.label} <Text className="font-semibold text-ink dark:text-white">{insights.split[kind.key]}%</Text></Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {insights.categories.length > 0 ? (
        <View className="mt-5">
          <ReviewLabel>Category check</ReviewLabel>
          {insights.categories.map((item, index) => (
            <Pressable key={item.category} accessibilityRole="button" onPress={() => onOpenCategory(item.category)}
              className={`py-2.5 active:opacity-70 ${index > 0 ? 'border-t border-line dark:border-line-dark' : ''}`}>
              <View className="flex-row items-center gap-2">
                <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: categoryColor(item.category) }} />
                <Text className="flex-1 text-sm font-medium text-ink dark:text-white" numberOfLines={1}>{item.category}</Text>
                {item.changePercent !== null && Math.abs(item.changePercent) >= 5 ? (
                  <Text className={`text-xs font-semibold ${item.changePercent > 0 ? 'text-danger' : 'text-success'}`}>
                    {item.changePercent > 0 ? '▲' : '▼'} {Math.abs(item.changePercent)}%
                  </Text>
                ) : null}
                <Text className="w-20 text-right text-sm font-semibold text-ink dark:text-white">{formatMoney(item.amount)}</Text>
              </View>
              {item.note ? <Text className="ml-[18px] mt-0.5 text-xs leading-4 text-ink-muted">{item.note}</Text> : null}
            </Pressable>
          ))}
        </View>
      ) : insights.highlights.length > 0 ? (
        <View className="mt-3 gap-1.5">
          {insights.highlights.map((item) => <Bullet key={item} text={item} />)}
        </View>
      ) : null}

      {insights.suggestions.length > 0 ? (
        <View className="mt-4">
          <View className="flex-row items-baseline justify-between">
            <ReviewLabel>Do this</ReviewLabel>
            {totalSaving > 0 ? <Text className="text-xs font-semibold text-success">Up to {formatMoney(totalSaving)}/month</Text> : null}
          </View>
          <View className="gap-2">
            {insights.suggestions.map((item, index) => (
              <View key={item.title} className="flex-row gap-3 rounded-2xl bg-accent-soft/60 p-3 dark:bg-canvas-dark">
                <View className="h-6 w-6 items-center justify-center rounded-full bg-accent">
                  <Text className="text-xs font-bold text-white">{index + 1}</Text>
                </View>
                <View className="flex-1">
                  <View className="flex-row items-start gap-2">
                    <Text className="flex-1 text-sm font-semibold text-ink dark:text-white">{item.title}</Text>
                    {item.monthlySaving ? <Text className="text-xs font-semibold text-success">~{formatMoney(item.monthlySaving)}/mo</Text> : null}
                  </View>
                  {item.detail ? <Text className="mt-0.5 text-[13px] leading-[18px] text-ink-muted">{item.detail}</Text> : null}
                </View>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {insights.watchOuts.length > 0 ? (
        <View className="mt-4 gap-1.5">
          <ReviewLabel>Watch out</ReviewLabel>
          {insights.watchOuts.map((item) => <Bullet key={item} text={item} tone="warning" />)}
        </View>
      ) : null}
      {error ? <Text className="mt-3 text-sm text-danger">{error}</Text> : null}
      <View className="mt-4">
        <Button size="sm" variant="secondary" title="Ask a follow-up" icon={<AiSpark size={14} color={theme.accent} />}
          onPress={() => router.push({ pathname: '/assistant', params: { prompt: 'Based on my recent spending, what are the top 3 changes I should make to save more each month?' } })} />
      </View>
    </Card>
  );
}

function Bullet({ text, tone }: { text: string; tone?: 'warning' }) {
  return (
    <View className="flex-row gap-2">
      <View className={`mt-2 h-1.5 w-1.5 rounded-full ${tone === 'warning' ? 'bg-warning' : 'bg-accent'}`} />
      <Text className="flex-1 text-sm leading-5 text-ink dark:text-white">{text}</Text>
    </View>
  );
}