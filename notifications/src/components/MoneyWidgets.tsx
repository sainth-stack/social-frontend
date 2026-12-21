import { useMemo, useState } from 'react';
import { Pressable, Text, TextInput, View, useColorScheme } from 'react-native';
import { matchFont } from 'react-native-skia';
import { Bar, CartesianChart } from 'victory-native';

import { ArrowDownLeft, TrendingDown, TrendingUp } from '@/components/icons';
import { Button, Chip, TextField } from '@/components/ui/Controls';
import type { AccountInput, AccountType, MoneyTransaction } from '@/services/MoneyService';
import { palette, useTheme } from '@/theme/tokens';
import { formatShortDate } from '@/utils/date';
import { ACCOUNT_TYPE_LABELS, categoryColor, formatMoney, formatMoneyCompact } from '@/utils/money';

export function TransactionRow({ transaction, onPress, showDate = true }: { transaction: MoneyTransaction; onPress?: () => void; showDate?: boolean }) {
  const credit = transaction.direction === 'credit';
  const color = categoryColor(transaction.category);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${transaction.merchant}, ${formatMoney(transaction.amount)}`} disabled={!onPress} onPress={onPress}
      className="flex-row items-center gap-3 py-3 active:opacity-70">
      <View className="h-10 w-10 items-center justify-center rounded-2xl" style={{ backgroundColor: `${color}1F` }}>
        {credit ? <ArrowDownLeft size={18} color={color} /> : <Text className="text-sm font-bold" style={{ color }}>{(transaction.merchant[0] ?? '?').toUpperCase()}</Text>}
      </View>
      <View className="flex-1">
        <Text className="text-[15px] font-medium text-ink dark:text-white" numberOfLines={1}>{transaction.merchant}</Text>
        <Text className="mt-0.5 text-xs text-ink-muted" numberOfLines={1}>
          {transaction.category}{showDate ? ` · ${formatShortDate(transaction.date)}` : ''}{transaction.note ? ` · ${transaction.note}` : ''}
        </Text>
      </View>
      <Text className={`text-[15px] font-semibold ${credit ? 'text-success' : 'text-ink dark:text-white'}`}>
        {credit ? '+' : '−'}{formatMoney(transaction.amount, { decimals: true })}
      </Text>
    </Pressable>
  );
}

export function ChangeBadge({ current, previous, againstLabel, goodWhenDown = true }: { current: number; previous: number; againstLabel: string; goodWhenDown?: boolean }) {
  if (previous <= 0) return <Text className="text-xs text-ink-faint">No data for {againstLabel}</Text>;
  const change = Math.round(((current - previous) / previous) * 100);
  if (change === 0) return <Text className="text-xs text-ink-faint">About the same as {againstLabel}</Text>;
  const up = change > 0;
  const good = change === 0 || (goodWhenDown ? !up : up);
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <View className="flex-row items-center gap-1">
      <Icon size={14} color={good ? palette.success : palette.danger} />
      <Text className={`text-xs font-semibold ${good ? 'text-success' : 'text-danger'}`}>{up ? '+' : ''}{change}%</Text>
      <Text className="text-xs text-ink-faint">vs {againstLabel}</Text>
    </View>
  );
}

export function ShareBar({ percent, color }: { percent: number; color: string }) {
  return (
    <View className="h-1.5 overflow-hidden rounded-full bg-line dark:bg-line-dark">
      <View className="h-1.5 rounded-full" style={{ width: `${Math.max(2, Math.min(percent, 100))}%`, backgroundColor: color }} />
    </View>
  );
}

/** Rent, EMIs and other fixed spending; a softer shade of the accent that stays distinct from it in both themes. */
export const fixedSpendColor = (dark: boolean) => (dark ? '#4C5384' : '#A5B4FC');

/** Spending bars. When rent, EMIs and similar commitments exist they can be hidden so everyday patterns stay readable. */
export function SpendChart({ points, granularity }: { points: { label: string; expense: number; fixed: number }[]; granularity: 'day' | 'month' }) {
  const dark = useColorScheme() === 'dark';
  const theme = useTheme();
  const font = useMemo(() => matchFont({ fontFamily: 'sans-serif', fontSize: 10, fontWeight: '500' }), []);
  const hasFixed = points.some((point) => point.fixed > 0);
  const [mode, setMode] = useState<'flexible' | 'all'>('flexible');
  const showAll = !hasFixed || mode === 'all';
  const data = points.map((point, index) => ({
    index,
    label: point.label,
    total: showAll ? point.expense : Math.max(0, point.expense - point.fixed),
    flexible: Math.max(0, point.expense - point.fixed),
  }));
  const max = Math.max(0, ...data.map((point) => point.total));
  const unit = granularity === 'month' ? 'month' : 'day';
  const busiest = data.reduce<(typeof data)[number] | null>((top, point) => (point.total > (top?.total ?? 0) ? point : top), null);
  const active = data.filter((point) => point.total > 0).length;
  const labelEvery = Math.max(1, Math.ceil(data.length / 6));
  const axisColor = dark ? '#B0B4BA' : '#6B6F76';
  const lineColor = dark ? '#2A2D34' : '#E7E5E0';

  return (
    <View className="rounded-3xl border border-line bg-card p-4 dark:border-line-dark dark:bg-card-dark">
      {hasFixed ? (
        <View className="mb-3 flex-row gap-2">
          <Chip small label="Day-to-day" selected={mode === 'flexible'} onPress={() => setMode('flexible')} />
          <Chip small label="Everything" selected={mode === 'all'} onPress={() => setMode('all')} />
        </View>
      ) : null}
      {max === 0 ? (
        <View className="h-40 items-center justify-center px-6">
          <Text className="text-center text-sm text-ink-muted">{hasFixed ? 'Only fixed payments in this period.' : 'No spending in this period.'}</Text>
        </View>
      ) : (
        <View style={{ height: 200 }}>
          <CartesianChart
            data={data}
            xKey="index"
            yKeys={['total', 'flexible']}
            domain={{ y: [0, max * 1.1] }}
            domainPadding={{ left: 14, right: 14, top: 8 }}
            xAxis={{
              font,
              tickCount: Math.min(data.length, 7),
              labelColor: axisColor,
              lineColor,
              formatXLabel: (value) => {
                const index = Number(value);
                return index % labelEvery === 0 ? data[index]?.label ?? '' : '';
              },
            }}
            yAxis={[{ font, tickCount: 4, labelColor: axisColor, lineColor, formatYLabel: (value) => formatMoneyCompact(Number(value)) }]}>
            {({ points: chartPoints, chartBounds }) => (
              <>
                <Bar points={chartPoints.total} chartBounds={chartBounds} color={showAll && hasFixed ? fixedSpendColor(dark) : theme.accent} roundedCorners={{ topLeft: 4, topRight: 4 }} innerPadding={0.35} />
                {showAll && hasFixed ? <Bar points={chartPoints.flexible} chartBounds={chartBounds} color={theme.accent} innerPadding={0.35} /> : null}
              </>
            )}
          </CartesianChart>
        </View>
      )}
      {showAll && hasFixed ? (
        <View className="mt-3 flex-row gap-4">
          <Legend color={theme.accent} label="Day-to-day" />
          <Legend color={fixedSpendColor(dark)} label="Rent, EMIs & other fixed" />
        </View>
      ) : null}
      {busiest && busiest.total > 0 ? (
        <Text className="mt-3 text-xs text-ink-muted">
          Busiest {unit}: <Text className="font-semibold text-ink dark:text-white">{busiest.label} · {formatMoney(busiest.total)}</Text>
          {granularity === 'day' ? ` · spent on ${active} of ${data.length} days` : ''}
        </Text>
      ) : null}
    </View>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View className="flex-row items-center gap-1.5">
      <View className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: color }} />
      <Text className="text-xs text-ink-muted">{label}</Text>
    </View>
  );
}

const ACCOUNT_TYPES: AccountType[] = ['savings', 'current', 'credit_card', 'wallet', 'other'];

export function AccountForm({ initial, submitLabel, onSubmit, busy }: {
  initial?: Partial<AccountInput>;
  submitLabel: string;
  onSubmit: (input: AccountInput) => void;
  busy?: boolean;
}) {
  const theme = useTheme();
  const [name, setName] = useState(initial?.name ?? '');
  const [bank, setBank] = useState(initial?.bank ?? '');
  const [type, setType] = useState<AccountType>(initial?.type ?? 'savings');
  const [last4, setLast4] = useState(initial?.last4 ?? '');
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    if (!name.trim()) return setError('Give the account a name, e.g. "HDFC Salary".');
    if (last4 && !/^\d{4}$/.test(last4)) return setError('Last 4 digits must be exactly 4 numbers.');
    setError(null);
    onSubmit({ name: name.trim(), bank: bank.trim() || null, type, last4: last4 || null });
  };

  return (
    <View className="gap-4">
      <TextField label="Account name" value={name} onChangeText={setName} placeholder="e.g. HDFC Salary" maxLength={60} error={error ?? undefined} />
      <TextField label="Bank (optional)" value={bank} onChangeText={setBank} placeholder="e.g. HDFC Bank" maxLength={60} />
      <View>
        <Text className="mb-2 text-sm font-medium text-ink dark:text-white">Type</Text>
        <View className="flex-row flex-wrap gap-2">
          {ACCOUNT_TYPES.map((value) => <Chip key={value} small label={ACCOUNT_TYPE_LABELS[value]} selected={type === value} onPress={() => setType(value)} />)}
        </View>
      </View>
      <View>
        <Text className="mb-2 text-sm font-medium text-ink dark:text-white">Last 4 digits (optional)</Text>
        <TextInput accessibilityLabel="Last 4 digits" value={last4} onChangeText={(value) => setLast4(value.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" placeholder="1234"
          placeholderTextColor={theme.muted} className="min-h-12 rounded-2xl border border-line bg-card px-4 py-3 text-base text-ink dark:border-line-dark dark:bg-card-dark dark:text-white" />
      </View>
      <Button title={submitLabel} onPress={submit} loading={busy} />
    </View>
  );
}
