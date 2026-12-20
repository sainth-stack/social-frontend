import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import { EmptyState } from '@/components/EmptyState';
import { CreditCard, FileText, Landmark, Plus, SquarePen, Trash2, Upload, Wallet } from '@/components/icons';
import { AccountForm } from '@/components/MoneyWidgets';
import { BackButton, Button, Divider, Feedback, Header, Section, Sheet } from '@/components/ui/Controls';
import { Screen } from '@/components/ui/Screen';
import { deleteAccount, deleteStatement, listAccounts, listStatements, updateAccount, type AccountInput, type MoneyAccount, type Statement } from '@/services/MoneyService';
import { palette, useTheme } from '@/theme/tokens';
import { formatShortDate } from '@/utils/date';
import { ACCOUNT_TYPE_LABELS, formatMoney } from '@/utils/money';

export function MoneyAccountsScreen() {
  const theme = useTheme();
  const [accounts, setAccounts] = useState<MoneyAccount[] | null>(null);
  const [statements, setStatements] = useState<Statement[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<MoneyAccount | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [nextAccounts, nextStatements] = await Promise.all([listAccounts(), listStatements()]);
      setAccounts(nextAccounts);
      setStatements(nextStatements);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your accounts.');
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await action(); await load(); } catch (err) { setError(err instanceof Error ? err.message : 'Something went wrong.'); } finally { setBusy(false); }
  };

  const save = (input: AccountInput) => {
    if (!editing) return;
    void run(async () => { await updateAccount(editing.id, input); setEditing(null); });
  };

  const confirmDeleteAccount = (account: MoneyAccount) => Alert.alert(
    `Delete ${account.name}?`,
    `This removes the account and its ${account.transactionCount} transactions. It can't be undone.`,
    [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => void run(async () => { await deleteAccount(account.id); setEditing(null); }) }],
  );

  const confirmDeleteStatement = (statement: Statement) => Alert.alert(
    'Remove this statement?',
    `${statement.importedCount} transactions imported from ${statement.fileName} will be removed.`,
    [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => void run(() => deleteStatement(statement.id)) }],
  );

  return (
    <Screen>
      <BackButton label="Money" />
      <Header title="Accounts" subtitle="Your bank accounts and the statements imported into each." />
      {error ? <Feedback message={error} error /> : null}

      {accounts === null ? (
        <View className="items-center py-16"><ActivityIndicator color={theme.accent} /></View>
      ) : accounts.length === 0 ? (
        <EmptyState icon={<Landmark size={22} color={theme.accent} />} title="No accounts yet" message="Add a bank account and upload its statement to start tracking." actionLabel="Add account & upload" onAction={() => router.push('/money/upload')} />
      ) : (
        <>
          <View className="gap-3">
            {accounts.map((account) => {
              const own = statements.filter((statement) => statement.accountId === account.id);
              const Icon = account.type === 'credit_card' ? CreditCard : account.type === 'wallet' ? Wallet : Landmark;
              return (
                <View key={account.id} className="rounded-3xl border border-line bg-card p-5 dark:border-line-dark dark:bg-card-dark">
                  <View className="flex-row items-center gap-3">
                    <View className="h-11 w-11 items-center justify-center rounded-2xl bg-accent-soft dark:bg-canvas-dark"><Icon size={20} color={theme.accent} /></View>
                    <View className="flex-1">
                      <Text className="text-base font-semibold text-ink dark:text-white" numberOfLines={1}>{account.name}</Text>
                      <Text className="text-xs text-ink-muted" numberOfLines={1}>
                        {[account.bank, ACCOUNT_TYPE_LABELS[account.type], account.last4 ? `•• ${account.last4}` : null].filter(Boolean).join(' · ')}
                      </Text>
                    </View>
                    <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${account.name}`} hitSlop={8} onPress={() => setEditing(account)}
                      className="h-10 w-10 items-center justify-center rounded-full active:opacity-70">
                      <SquarePen size={18} color={theme.muted} />
                    </Pressable>
                  </View>

                  <View className="mt-4 flex-row">
                    <View className="flex-1">
                      <Text className="text-xs text-ink-muted">Last balance</Text>
                      <Text className="mt-0.5 text-base font-semibold text-ink dark:text-white">{account.balance === null ? '–' : formatMoney(account.balance)}</Text>
                    </View>
                    <View className="flex-1">
                      <Text className="text-xs text-ink-muted">Covers</Text>
                      <Text className="mt-0.5 text-sm font-medium text-ink dark:text-white">
                        {account.firstDate && account.lastDate ? `${formatShortDate(account.firstDate)} – ${formatShortDate(account.lastDate)}` : 'No data yet'}
                      </Text>
                    </View>
                  </View>

                  {own.length > 0 ? (
                    <View className="mt-4 rounded-2xl bg-canvas px-3 dark:bg-canvas-dark">
                      {own.map((statement, index) => (
                        <View key={statement.id}>
                          {index > 0 ? <Divider /> : null}
                          <View className="flex-row items-center gap-3 py-3">
                            <FileText size={16} color={theme.muted} />
                            <View className="flex-1">
                              <Text className="text-sm text-ink dark:text-white" numberOfLines={1}>{statement.fileName}</Text>
                              <Text className="text-xs text-ink-muted">{formatShortDate(statement.periodStart)} – {formatShortDate(statement.periodEnd)} · {statement.importedCount} added</Text>
                            </View>
                            <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${statement.fileName}`} hitSlop={8} disabled={busy} onPress={() => confirmDeleteStatement(statement)}
                              className="h-9 w-9 items-center justify-center rounded-full active:opacity-70">
                              <Trash2 size={16} color={palette.danger} />
                            </Pressable>
                          </View>
                        </View>
                      ))}
                    </View>
                  ) : null}

                  <View className="mt-4">
                    <Button size="sm" variant="secondary" title="Upload statement" icon={<Upload size={16} color={theme.accent} />}
                      onPress={() => router.push({ pathname: '/money/upload', params: { accountId: account.id } })} />
                  </View>
                </View>
              );
            })}
          </View>
          <Section title="Add more">
            <Button variant="secondary" title="Add another account" icon={<Plus size={18} color={theme.accent} />} onPress={() => router.push({ pathname: '/money/upload', params: { newAccount: '1' } })} />
          </Section>
          <Text className="mt-6 text-center text-xs leading-5 text-ink-faint">Statement files are deleted right after they are read. Only the transactions are kept, and only for your account.</Text>
        </>
      )}

      <Sheet visible={editing !== null} title="Edit account" onClose={() => setEditing(null)}>
        {editing ? (
          <>
            <AccountForm key={editing.id} initial={editing} submitLabel="Save" busy={busy} onSubmit={save} />
            <Button title="Delete account" variant="danger" onPress={() => confirmDeleteAccount(editing)} />
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}
