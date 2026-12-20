import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/EmptyState';
import { Search, X } from '@/components/icons';
import { TransactionRow } from '@/components/MoneyWidgets';
import { BackButton, Button, Chip, Divider, Feedback, Sheet } from '@/components/ui/Controls';
import { listTransactions, updateTransaction, type Direction, type MoneyTransaction } from '@/services/MoneyService';
import { palette, tokens, useTheme } from '@/theme/tokens';
import { formatLongDate, formatShortDate } from '@/utils/date';
import { categoryColor, formatMoney, MONEY_CATEGORIES } from '@/utils/money';

const PAGE = 50;

export function MoneyTransactionsScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ from?: string; to?: string; accountId?: string; category?: string; q?: string }>();
  const [query, setQuery] = useState(params.q ?? '');
  const [search, setSearch] = useState(params.q ?? '');
  const [direction, setDirection] = useState<Direction | null>(null);
  const [category, setCategory] = useState<string | null>(params.category ?? null);
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [editing, setEditing] = useState<MoneyTransaction | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(query), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const filters = useMemo(
    () => ({ accountId: params.accountId ?? null, from: params.from, to: params.to, category, direction, q: search }),
    [params.accountId, params.from, params.to, category, direction, search],
  );
  const key = `${JSON.stringify(filters)}#${version}`;
  const current = result?.key === key ? result : null;
  const loading = current === null;
  const items = current?.items ?? [];
  const total = current?.total ?? 0;
  const error = current?.error ?? moreError;

  useEffect(() => {
    let active = true;
    listTransactions({ ...filters, limit: PAGE, offset: 0 })
      .then((page) => active && setResult({ key, items: page.items, total: page.total, debit: page.totalDebit, credit: page.totalCredit, error: null }))
      .catch((err) => active && setResult({ key, items: [], total: 0, debit: 0, credit: 0, error: err instanceof Error ? err.message : 'Could not load transactions.' }));
    return () => { active = false; };
  }, [filters, key]);

  const loadMore = async () => {
    if (!current || loadingMore || items.length >= total) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await listTransactions({ ...filters, limit: PAGE, offset: items.length });
      setResult((latest) => (latest?.key === key ? { ...latest, items: [...latest.items, ...page.items] } : latest));
    } catch (err) {
      setMoreError(err instanceof Error ? err.message : 'Could not load more transactions.');
    } finally {
      setLoadingMore(false);
    }
  };

  const onSaved = (updated: MoneyTransaction, similar: number) => {
    setEditing(null);
    if (similar > 0) { setVersion((value) => value + 1); return; }
    setResult((latest) => (latest ? { ...latest, items: latest.items.map((item) => (item.id === updated.id ? updated : item)) } : latest));
  };

  const chipOrder = params.category ? [params.category, ...MONEY_CATEGORIES.filter((name) => name !== params.category)] : MONEY_CATEGORIES;
  const period = params.from && params.to ? `${formatShortDate(params.from)} – ${formatShortDate(params.to)}` : 'All time';

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-canvas dark:bg-canvas-dark">
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 48, width: '100%', maxWidth: tokens.contentWidth, alignSelf: 'center' }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        onEndReachedThreshold={0.4}
        onEndReached={() => void loadMore()}
        ListHeaderComponent={
          <View>
            <BackButton label="Money" />
            <Text accessibilityRole="header" className="mt-2 text-3xl font-bold tracking-tight text-ink dark:text-white">Transactions</Text>
            <Text className="mt-1 text-sm text-ink-muted">{period}</Text>

            <View className="mt-5 min-h-12 flex-row items-center gap-2 rounded-2xl border border-line bg-card px-4 dark:border-line-dark dark:bg-card-dark">
              <Search size={18} color={theme.muted} />
              <TextInput accessibilityLabel="Search transactions" value={query} onChangeText={setQuery} placeholder="Search merchant or description" placeholderTextColor={theme.muted}
                autoCorrect={false} returnKeyType="search" className="flex-1 py-3 text-base text-ink dark:text-white" />
              {query ? (
                <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={10} onPress={() => setQuery('')}>
                  <X size={18} color={theme.muted} />
                </Pressable>
              ) : null}
            </View>

            <View className="mt-3 flex-row gap-2">
              <Chip small label="All" selected={direction === null} onPress={() => setDirection(null)} />
              <Chip small label="Spent" selected={direction === 'debit'} onPress={() => setDirection('debit')} />
              <Chip small label="Received" selected={direction === 'credit'} onPress={() => setDirection('credit')} />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} className="-mx-5 mt-2" contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
              <Chip small label="Any category" selected={category === null} onPress={() => setCategory(null)} />
              {chipOrder.map((name) => <Chip key={name} small label={name} dot={categoryColor(name)} selected={category === name} onPress={() => setCategory(category === name ? null : name)} />)}
            </ScrollView>

            {current && !current.error ? (
              <View className="mt-4 flex-row gap-3">
                <View className="flex-1 rounded-3xl border border-line bg-card px-4 py-3 dark:border-line-dark dark:bg-card-dark">
                  <Text className="text-xs text-ink-muted">Spent</Text>
                  <Text className="mt-0.5 text-base font-semibold text-ink dark:text-white">{formatMoney(current.debit)}</Text>
                </View>
                <View className="flex-1 rounded-3xl border border-line bg-card px-4 py-3 dark:border-line-dark dark:bg-card-dark">
                  <Text className="text-xs text-ink-muted">Received</Text>
                  <Text className="mt-0.5 text-base font-semibold text-success">{formatMoney(current.credit)}</Text>
                </View>
              </View>
            ) : null}
            {error ? <Feedback message={error} error /> : null}
            {!loading && total > 0 ? <Text className="mb-1 mt-5 text-xs font-semibold uppercase tracking-wide text-ink-muted">{total} transaction{total === 1 ? '' : 's'}</Text> : null}
          </View>
        }
        renderItem={({ item, index }) => {
          const showDay = index === 0 || items[index - 1].date !== item.date;
          return (
            <View>
              {showDay ? <Text className={`text-xs font-medium text-ink-faint ${index === 0 ? 'mt-2' : 'mt-4'}`}>{formatLongDate(item.date)}</Text> : <Divider />}
              <TransactionRow transaction={item} showDate={false} onPress={() => setEditing(item)} />
            </View>
          );
        }}
        ListEmptyComponent={loading ? <View className="items-center py-16"><ActivityIndicator color={theme.accent} /></View> : !error ? (
          <View className="mt-6"><EmptyState title="No matching transactions" message="Try a different search, category or period." /></View>
        ) : undefined}
        ListFooterComponent={loadingMore ? <View className="items-center py-6"><ActivityIndicator color={theme.accent} /></View> : undefined}
      />
      {editing ? <EditSheet key={editing.id} transaction={editing} onClose={() => setEditing(null)} onSaved={onSaved} /> : null}
    </SafeAreaView>
  );
}

interface Result {
  key: string;
  items: MoneyTransaction[];
  total: number;
  debit: number;
  credit: number;
  error: string | null;
}

function EditSheet({ transaction, onClose, onSaved }: { transaction: MoneyTransaction; onClose: () => void; onSaved: (updated: MoneyTransaction, similar: number) => void }) {
  const theme = useTheme();
  const [category, setCategory] = useState(transaction.category);
  const [note, setNote] = useState(transaction.note ?? '');
  const [applyAll, setApplyAll] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const changedCategory = category !== transaction.category;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await updateTransaction(transaction.id, {
        category: changedCategory ? category : undefined,
        note: note.trim() !== (transaction.note ?? '') ? note.trim() : undefined,
        applyToMerchant: changedCategory && applyAll,
      });
      onSaved(result.transaction, result.updatedSimilar);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save this change.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible title={transaction.merchant} onClose={onClose}>
      <View className="rounded-2xl bg-canvas p-4 dark:bg-canvas-dark">
        <Text className={`text-2xl font-semibold ${transaction.direction === 'credit' ? 'text-success' : 'text-ink dark:text-white'}`}>
          {transaction.direction === 'credit' ? '+' : '−'}{formatMoney(transaction.amount, { decimals: true })}
        </Text>
        <Text className="mt-1 text-xs text-ink-muted">{formatLongDate(transaction.date)}{transaction.balance !== null ? ` · balance ${formatMoney(transaction.balance, { decimals: true })}` : ''}</Text>
        <Text className="mt-2 text-xs leading-4 text-ink-faint" selectable>{transaction.description}</Text>
      </View>
      <Text className="mt-1 text-sm font-semibold text-ink dark:text-white">Category</Text>
      <View className="flex-row flex-wrap gap-2">
        {MONEY_CATEGORIES.map((name) => <Chip key={name} small label={name} dot={categoryColor(name)} selected={category === name} onPress={() => setCategory(name)} />)}
      </View>
      {changedCategory ? (
        <View className="flex-row items-center gap-3 rounded-2xl border border-line px-4 py-3 dark:border-line-dark">
          <Text className="flex-1 text-sm text-ink dark:text-white">Also use “{category}” for every {transaction.merchant} transaction</Text>
          <Switch accessibilityLabel="Apply to all transactions from this merchant" value={applyAll} onValueChange={setApplyAll} trackColor={{ true: theme.accent }} thumbColor={palette.white} />
        </View>
      ) : null}
      <TextInput accessibilityLabel="Note" value={note} onChangeText={setNote} placeholder="Add a note (optional)" placeholderTextColor={theme.muted} maxLength={200}
        className="min-h-12 rounded-2xl border border-line bg-card px-4 py-3 text-base text-ink dark:border-line-dark dark:bg-card-dark dark:text-white" />
      {error ? <Text className="text-sm text-danger">{error}</Text> : null}
      <Button title="Save" onPress={() => void save()} loading={busy} disabled={!changedCategory && note.trim() === (transaction.note ?? '')} />
    </Sheet>
  );
}
