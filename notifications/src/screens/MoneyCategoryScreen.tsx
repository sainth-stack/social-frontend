import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { AiBadge, AiSpark } from '@/components/Brand';
import { Repeat } from '@/components/icons';
import { ChangeBadge, ShareBar, TransactionRow } from '@/components/MoneyWidgets';
import { BackButton, Button, Card, Divider, Feedback, Section } from '@/components/ui/Controls';
import { Screen } from '@/components/ui/Screen';
import { getCategoryDetail, getCategoryInsights, type CategoryDetail, type CategoryInsights, type CategoryVerdict } from '@/services/MoneyService';
import { palette, useTheme } from '@/theme/tokens';
import { formatShortDate } from '@/utils/date';
import { categoryColor, formatMoney, formatMoneyCompact } from '@/utils/money';

const VERDICT: Record<CategoryVerdict, { label: string; className: string }> = {
  healthy: { label: 'Looks healthy', className: 'bg-success/15 text-success' },
  watch: { label: 'Worth watching', className: 'bg-warning/15 text-warning' },
  high: { label: 'On the high side', className: 'bg-danger/15 text-danger' },
};

export function MoneyCategoryScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ category: string; from: string; to: string; accountId?: string }>();
  const category = params.category ?? '';
  const accountId = params.accountId ?? null;
  const [detail, setDetail] = useState<CategoryDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [insights, setInsights] = useState<CategoryInsights | null>(null);
  const [insightsError, setInsightsError] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const mounted = useRef(true);

  const analyze = useCallback(async (refresh: boolean) => {
    setAnalyzing(true);
    setInsightsError(null);
    try {
      const next = await getCategoryInsights(category, params.from, params.to, accountId, refresh);
      if (mounted.current) setInsights(next);
    } catch (err) {
      if (mounted.current) setInsightsError(err instanceof Error ? err.message : 'Could not analyze this category.');
    } finally {
      if (mounted.current) setAnalyzing(false);
    }
  }, [accountId, category, params.from, params.to]);

  useEffect(() => {
    mounted.current = true;
    getCategoryDetail(category, params.from, params.to, accountId)
      .then((next) => {
        if (!mounted.current) return;
        setDetail(next);
        if (next.totals.count > 0) void analyze(false);
      })
      .catch((err) => mounted.current && setError(err instanceof Error ? err.message : 'Could not load this category.'));
    return () => { mounted.current = false; };
  }, [accountId, analyze, category, params.from, params.to]);

  const openTransactions = (extra: Record<string, string> = {}) =>
    router.push({ pathname: '/money/transactions', params: { from: params.from, to: params.to, category, ...(accountId ? { accountId } : {}), ...extra } });
  const color = categoryColor(category);
  const period = params.from && params.to ? `${formatShortDate(params.from)} – ${formatShortDate(params.to)}` : '';

  return (
    <Screen>
      <BackButton label="Money" />
      <View className="mb-5 mt-2 flex-row items-center gap-3">
        <View className="h-11 w-11 items-center justify-center rounded-2xl" style={{ backgroundColor: `${color}22` }}>
          <View className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: color }} />
        </View>
        <View className="flex-1">
          <Text accessibilityRole="header" className="text-2xl font-bold tracking-tight text-ink dark:text-white" numberOfLines={1}>{category}</Text>
          <Text className="text-sm text-ink-muted">{period}</Text>
        </View>
      </View>

      {error ? <Feedback message={error} error /> : null}
      {!detail && !error ? <View className="items-center py-16"><ActivityIndicator color={theme.accent} /></View> : null}

      {detail && detail.totals.count === 0 ? (
        <Card><Text className="text-sm text-ink-muted">No {category} payments in this period.</Text></Card>
      ) : null}

      {detail && detail.totals.count > 0 ? (
        <>
          <Card>
            <Text className="text-sm text-ink-muted">{detail.direction === 'credit' ? 'Received' : 'Spent'}</Text>
            <Text className="mt-1 text-4xl font-semibold tracking-tight text-ink dark:text-white">{formatMoney(detail.totals.amount)}</Text>
            <View className="mt-2">
              <ChangeBadge current={detail.totals.amount} previous={detail.totals.previousAmount} againstLabel="previous period" goodWhenDown={detail.direction === 'debit'} />
            </View>
            <View className="mt-5 flex-row">
              <Stat label="Payments" value={String(detail.totals.count)} />
              <Stat label="Average" value={formatMoney(detail.totals.average)} />
              <Stat label="Per week" value={detail.totals.perWeek >= 1 ? `${detail.totals.perWeek}` : '<1'} />
              <Stat label={detail.direction === 'credit' ? 'Of income' : 'Of spend'} value={`${detail.totals.share}%`} />
            </View>
          </Card>

          <AnalysisCard insights={insights} loading={analyzing} error={insightsError} onRetry={() => void analyze(false)} onRefresh={() => void analyze(true)} />

          {detail.merchants.length > 0 ? (
            <Section title={detail.merchants.length === 1 ? 'Where it went' : `Where it went · ${detail.merchants.length} places`}>
              <Card className="gap-4">
                {detail.merchants.slice(0, 10).map((item) => (
                  <Pressable key={item.merchant} accessibilityRole="button" accessibilityLabel={`${item.merchant}, ${formatMoney(item.amount)}`}
                    onPress={() => openTransactions({ q: item.merchant })} className="active:opacity-70">
                    <View className="mb-1.5 flex-row items-center gap-2">
                      <View className="flex-1">
                        <Text className="text-[15px] font-medium text-ink dark:text-white" numberOfLines={1}>{item.merchant}</Text>
                        <Text className="text-xs text-ink-muted">
                          {item.count} payment{item.count === 1 ? '' : 's'}{item.count > 1 ? ` · avg ${formatMoney(item.average)}` : ` · ${formatShortDate(item.lastDate)}`}
                        </Text>
                      </View>
                      <View className="items-end">
                        <Text className="text-[15px] font-semibold text-ink dark:text-white">{formatMoney(item.amount)}</Text>
                        <Text className="text-xs text-ink-muted">{item.share}%</Text>
                      </View>
                    </View>
                    <ShareBar percent={item.share} color={color} />
                  </Pressable>
                ))}
              </Card>
            </Section>
          ) : null}

          {detail.history.length > 1 ? (
            <Section title="Month by month">
              <Card><Bars items={detail.history.map((item) => ({ label: item.label, value: item.amount, highlight: item.key === detail.range.to.slice(0, 7) }))} color={color} /></Card>
            </Section>
          ) : null}

          <Section title="Which days">
            <Card>
              <Bars items={detail.weekdays.map((item) => ({ label: item.day, value: item.amount, caption: item.count ? `${item.count}×` : '' }))} color={color} />
            </Card>
          </Section>

          <Section title="Payment sizes">
            <Card className="gap-3">
              {detail.sizeBands.filter((band) => band.count > 0).map((band) => (
                <View key={band.label}>
                  <View className="mb-1.5 flex-row items-center">
                    <Text className="flex-1 text-sm text-ink dark:text-white">{band.label}</Text>
                    <Text className="text-xs text-ink-muted">{band.count} payment{band.count === 1 ? '' : 's'}</Text>
                    <Text className="w-24 text-right text-sm font-semibold text-ink dark:text-white">{formatMoney(band.amount)}</Text>
                  </View>
                  <ShareBar percent={detail.totals.amount ? (band.amount * 100) / detail.totals.amount : 0} color={color} />
                </View>
              ))}
            </Card>
          </Section>

          {detail.recurring.length > 0 ? (
            <Section title="Repeats every month or week">
              <Card className="py-2">
                {detail.recurring.map((item, index) => (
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

          {detail.largest.length > 0 ? (
            <Section title="Biggest payments">
              <Card className="py-1">
                {detail.largest.map((transaction, index) => (
                  <View key={transaction.id}>
                    {index > 0 ? <Divider /> : null}
                    <TransactionRow transaction={transaction} onPress={() => openTransactions({ q: transaction.merchant })} />
                  </View>
                ))}
              </Card>
            </Section>
          ) : null}

          <View className="mt-6 gap-3">
            <Button variant="secondary" title={`See all ${detail.totals.count} transactions`} onPress={() => openTransactions()} />
            <Button variant="ghost" title={`Ask about my ${category} spending`} icon={<AiSpark size={14} color={theme.accent} />}
              onPress={() => router.push({ pathname: '/assistant', params: { prompt: `Look at my ${category} spending from ${params.from} to ${params.to}. What exactly is driving it and what should I change?` } })} />
          </View>
        </>
      ) : null}
    </Screen>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-1">
      <Text className="text-xs text-ink-muted">{label}</Text>
      <Text className="mt-0.5 text-base font-semibold text-ink dark:text-white" numberOfLines={1}>{value}</Text>
    </View>
  );
}

function Bars({ items, color }: { items: { label: string; value: number; caption?: string; highlight?: boolean }[]; color: string }) {
  const max = Math.max(1, ...items.map((item) => item.value));
  const top = items.reduce((best, item) => (item.value > best ? item.value : best), 0);
  return (
    <View className="flex-row items-end gap-1.5" style={{ height: 132 }}>
      {items.map((item) => {
        const strong = item.highlight ?? (item.value === top && top > 0);
        return (
          <View key={item.label} className="flex-1 items-center justify-end">
            {item.value > 0 ? <Text className="mb-1 text-[10px] text-ink-muted" numberOfLines={1}>{formatMoneyCompact(item.value)}</Text> : null}
            <View className="w-full rounded-md" style={{ height: Math.max(3, (item.value / max) * 84), backgroundColor: color, opacity: strong ? 1 : 0.35 }} />
            <Text className={`mt-1.5 text-[11px] ${strong ? 'font-semibold text-ink dark:text-white' : 'text-ink-muted'}`} numberOfLines={1}>{item.label}</Text>
            {item.caption ? <Text className="text-[10px] text-ink-faint">{item.caption}</Text> : null}
          </View>
        );
      })}
    </View>
  );
}

function AnalysisCard({ insights, loading, error, onRetry, onRefresh }: {
  insights: CategoryInsights | null; loading: boolean; error: string | null; onRetry: () => void; onRefresh: () => void;
}) {
  const theme = useTheme();
  const verdict = insights?.verdict ? VERDICT[insights.verdict] : null;
  return (
    <View className="mt-3">
      <Card>
        <View className="flex-row items-center gap-2">
          <AiBadge size={24} />
          <Text className="flex-1 text-xs font-semibold uppercase tracking-widest text-accent dark:text-accent-dark">AI analysis</Text>
          {insights ? <Button size="sm" variant="ghost" title="Refresh" loading={loading} onPress={onRefresh} /> : null}
        </View>
        {!insights && loading ? (
          <View className="flex-row items-center gap-3 py-4">
            <ActivityIndicator color={theme.accent} />
            <Text className="flex-1 text-sm text-ink-muted">Reading every payment in this category…</Text>
          </View>
        ) : null}
        {!insights && error ? (
          <View className="mt-2">
            <Text className="text-sm text-danger">{error}</Text>
            <View className="mt-3 self-start"><Button size="sm" variant="secondary" title="Try again" onPress={onRetry} /></View>
          </View>
        ) : null}
        {insights ? (
          <>
            {verdict ? <Text className={`mt-3 self-start overflow-hidden rounded-full px-2.5 py-1 text-xs font-semibold ${verdict.className}`}>{verdict.label}</Text> : null}
            {insights.summary ? <Text className="mt-2 text-[15px] leading-[22px] text-ink dark:text-white">{insights.summary}</Text> : null}
            {insights.patterns.length > 0 ? (
              <View className="mt-4 gap-2">
                <Text className="text-xs font-semibold uppercase tracking-wide text-ink-muted">What we noticed</Text>
                {insights.patterns.map((item) => (
                  <View key={item} className="flex-row gap-2">
                    <View className="mt-2 h-1.5 w-1.5 rounded-full bg-accent" />
                    <Text className="flex-1 text-sm leading-5 text-ink dark:text-white">{item}</Text>
                  </View>
                ))}
              </View>
            ) : null}
            {insights.actions.length > 0 ? (
              <View className="mt-4 gap-2">
                <Text className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Do this</Text>
                {insights.actions.map((item) => (
                  <View key={item.title} className="rounded-2xl bg-accent-soft/60 p-3 dark:bg-canvas-dark">
                    <View className="flex-row items-start gap-2">
                      <Text className="flex-1 text-sm font-semibold text-ink dark:text-white">{item.title}</Text>
                      {item.monthlySaving ? <Text className="text-xs font-semibold" style={{ color: palette.success }}>~{formatMoney(item.monthlySaving)}/mo</Text> : null}
                    </View>
                    {item.detail ? <Text className="mt-0.5 text-[13px] leading-[18px] text-ink-muted">{item.detail}</Text> : null}
                  </View>
                ))}
              </View>
            ) : null}
            {error ? <Text className="mt-3 text-sm text-danger">{error}</Text> : null}
          </>
        ) : null}
      </Card>
    </View>
  );
}
