import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { EmptyState } from '@/components/EmptyState';
import { ChevronRight, Landmark, Plus, Repeat, Upload } from '@/components/icons';
import { AiSpark } from '@/components/Brand';
import { ChangeBadge, ShareBar, SpendChart, TransactionRow } from '@/components/MoneyWidgets';
import { RangeSelector } from '@/components/RangeSelector';
import { Button, Card, Chip, Divider, Feedback, Header, IconButton, Section } from '@/components/ui/Controls';
import { Screen } from '@/components/ui/Screen';
import { usePlanner } from '@/contexts/PlannerContext';
import { getInsights, getSummary, listAccounts, listTransactions, type MoneyAccount, type MoneyInsights, type MoneySummary, type MoneyTransaction } from '@/services/MoneyService';
import { palette, useTheme } from '@/theme/tokens';
import { formatShortDate, toDateKey } from '@/utils/date';
import { accountLabel, categoryColor, formatMoney } from '@/utils/money';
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
  const [recent, setRecent] = useState<MoneyTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<{ scope: string; insights: MoneyInsights | null; error: string | null } | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(false);
  const request = useRef(0);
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
      setRecent(page.items);
    } catch (err) {
      if (id === request.current) setError(err instanceof Error ? err.message : 'Could not load your money data.');
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [accountId, range.startDate, range.endDate]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const analyze = async (refresh = false) => {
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
  };

  const openTransactions = (params: Record<string, string>) =>
    router.push({ pathname: '/money/transactions', params: { from: range.startDate, to: range.endDate, ...(accountId ? { accountId } : {}), ...params } });
  const upload = () => router.push({ pathname: '/money/upload', params: accountId ? { accountId } : {} });
  const coverageTo = summary?.coverage.to ?? null;
  const hasAnyData = Boolean(summary?.coverage.from);
  const emptyPeriod = summary !== null && hasAnyData && summary.totals.count === 0;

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
                    <Text className="mt-4 text-xs text-ink-faint">
                      {summary.totals.count} transactions · about {formatMoney(summary.totals.dailyAverageSpend)} a day
                      {coverageTo && coverageTo < range.endDate ? ` · data until ${formatShortDate(coverageTo)}` : ''}
                    </Text>
                  </Card>

                  <InsightsCard insights={insights} loading={insightsLoading} error={insightsError} onAnalyze={() => void analyze(false)} onRefresh={() => void analyze(true)} />
                </>
              )}
            </Animated.View>
          )}

          {summary && hasAnyData && !emptyPeriod ? (
            <>
              <Section title={summary.trend.granularity === 'month' ? 'Spending by month' : 'Spending by day'}>
                <SpendChart points={summary.trend.points} />
              </Section>

              {summary.byCategory.length > 0 ? (
                <Section title="Where it went">
                  <Card className="gap-4">
                    {summary.byCategory.slice(0, 8).map((item) => (
                      <Pressable key={item.category} accessibilityRole="button" accessibilityLabel={`${item.category}, ${formatMoney(item.amount)}`} onPress={() => openTransactions({ category: item.category })} className="active:opacity-70">
                        <View className="mb-1.5 flex-row items-center gap-2">
                          <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: categoryColor(item.category) }} />
                          <Text className="flex-1 text-sm text-ink dark:text-white" numberOfLines={1}>{item.category}</Text>
                          <Text className="text-xs text-ink-muted">{item.share}%</Text>
                          <Text className="w-24 text-right text-sm font-semibold text-ink dark:text-white">{formatMoney(item.amount)}</Text>
                        </View>
                        <ShareBar percent={item.share} color={categoryColor(item.category)} />
                      </Pressable>
                    ))}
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

function Stat({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <View className="flex-1">
      <Text className="text-xs text-ink-muted">{label}</Text>
      <Text className={`mt-0.5 text-base font-semibold ${tone}`} numberOfLines={1}>{value}</Text>
    </View>
  );
}

function InsightsCard({ insights, loading, error, onAnalyze, onRefresh }: {
  insights: MoneyInsights | null; loading: boolean; error: string | null; onAnalyze: () => void; onRefresh: () => void;
}) {
  const theme = useTheme();
  if (!insights) {
    return (
      <Card>
        <View className="flex-row items-center gap-3">
          <View className="h-10 w-10 items-center justify-center rounded-2xl bg-accent-soft dark:bg-canvas-dark"><AiSpark size={18} color={theme.accent} /></View>
          <View className="flex-1">
            <Text className="font-semibold text-ink dark:text-white">AI money review</Text>
            <Text className="text-xs leading-4 text-ink-muted">Patterns, savings ideas and things to watch for this period.</Text>
          </View>
        </View>
        {error ? <Text className="mt-3 text-sm text-danger">{error}</Text> : null}
        <View className="mt-4"><Button title={loading ? 'Analyzing…' : 'Analyze this period'} loading={loading} onPress={onAnalyze} /></View>
      </Card>
    );
  }
  return (
    <Card>
      <View className="flex-row items-center gap-2">
        <AiSpark size={16} color={theme.accent} />
        <Text className="flex-1 text-xs font-semibold uppercase tracking-widest text-accent dark:text-accent-dark">AI review</Text>
        <Button size="sm" variant="ghost" title="Refresh" loading={loading} onPress={onRefresh} />
      </View>
      <Text className="mt-2 text-lg font-semibold leading-6 text-ink dark:text-white">{insights.headline}</Text>
      {insights.highlights.length > 0 ? (
        <View className="mt-3 gap-1.5">
          {insights.highlights.map((item) => <Bullet key={item} text={item} />)}
        </View>
      ) : null}
      {insights.suggestions.length > 0 ? (
        <View className="mt-4 gap-2">
          {insights.suggestions.map((item) => (
            <View key={item.title} className="rounded-2xl bg-accent-soft/60 p-3 dark:bg-canvas-dark">
              <View className="flex-row items-start gap-2">
                <Text className="flex-1 text-sm font-semibold text-ink dark:text-white">{item.title}</Text>
                {item.monthlySaving ? <Text className="text-xs font-semibold text-success">Save ~{formatMoney(item.monthlySaving)}/mo</Text> : null}
              </View>
              {item.detail ? <Text className="mt-1 text-sm leading-5 text-ink-muted">{item.detail}</Text> : null}
            </View>
          ))}
        </View>
      ) : null}
      {insights.watchOuts.length > 0 ? (
        <View className="mt-4 gap-1.5">
          <Text className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Watch out</Text>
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