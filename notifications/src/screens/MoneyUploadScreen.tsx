import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, Text, TextInput, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CircleCheck, FileText, Lock, Upload, X } from '@/components/icons';
import { AccountForm } from '@/components/MoneyWidgets';
import { Button, Chip, Feedback, IconButton } from '@/components/ui/Controls';
import { keyboardBehavior, Screen } from '@/components/ui/Screen';
import { ApiError } from '@/lib/api';
import { createAccount, listAccounts, uploadStatement, type MoneyAccount, type PickedFile, type UploadResult } from '@/services/MoneyService';
import { palette, useTheme } from '@/theme/tokens';
import { formatShortDate } from '@/utils/date';
import { accountLabel, categoryColor, fileSizeLabel, formatMoney } from '@/utils/money';

const FILE_TYPES = [
  'application/pdf',
  'text/csv',
  'text/comma-separated-values',
  'text/plain',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/octet-stream',
];

export function MoneyUploadScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ accountId?: string; newAccount?: string }>();
  const [accounts, setAccounts] = useState<MoneyAccount[] | null>(null);
  const [accountId, setAccountId] = useState<string | null>(params.accountId ?? null);
  const [creating, setCreating] = useState(params.newAccount === '1');
  const [savingAccount, setSavingAccount] = useState(false);
  const [file, setFile] = useState<PickedFile | null>(null);
  const [password, setPassword] = useState('');
  const [needsPassword, setNeedsPassword] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);

  useEffect(() => {
    let active = true;
    void listAccounts()
      .then((items) => {
        if (!active) return;
        setAccounts(items);
        if (items.length === 0) setCreating(true);
        setAccountId((current) => current ?? (items.length === 1 ? items[0].id : null));
      })
      .catch((err) => active && setError(err instanceof Error ? err.message : 'Could not load your accounts.'));
    return () => { active = false; };
  }, []);

  const pick = async () => {
    setError(null);
    const picked = await DocumentPicker.getDocumentAsync({ type: FILE_TYPES, copyToCacheDirectory: true, multiple: false });
    if (picked.canceled || !picked.assets?.[0]) return;
    const asset = picked.assets[0];
    if (asset.size && asset.size > 15 * 1024 * 1024) return setError('Statements must be smaller than 15 MB.');
    setFile({ uri: asset.uri, name: asset.name, mimeType: asset.mimeType ?? null, size: asset.size ?? null });
    setNeedsPassword(false);
    setPassword('');
  };

  const saveAccount = async (input: Parameters<typeof createAccount>[0]) => {
    setSavingAccount(true);
    setError(null);
    try {
      const account = await createAccount(input);
      setAccounts((current) => [...(current ?? []), account]);
      setAccountId(account.id);
      setCreating(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add the account.');
    } finally {
      setSavingAccount(false);
    }
  };

  const submit = async () => {
    if (!accountId || !file) return;
    setUploading(true);
    setError(null);
    try {
      setResult(await uploadStatement(accountId, file, needsPassword ? password : undefined));
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'password_required' || err.code === 'password_incorrect')) {
        setNeedsPassword(true);
        setError(err.code === 'password_incorrect' ? err.message : null);
      } else {
        setError(err instanceof Error ? err.message : 'Could not read this statement.');
      }
    } finally {
      setUploading(false);
    }
  };

  const reset = () => { setResult(null); setFile(null); setPassword(''); setNeedsPassword(false); setError(null); };
  const account = accounts?.find((item) => item.id === accountId) ?? null;
  const close = <IconButton label="Close" onPress={() => router.back()}><X size={20} color={theme.text} /></IconButton>;

  if (uploading) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-canvas px-8 dark:bg-canvas-dark">
        <View className="h-16 w-16 items-center justify-center rounded-3xl bg-accent-soft dark:bg-card-dark"><FileText size={28} color={theme.accent} /></View>
        <Text className="mt-6 text-center text-xl font-semibold text-ink dark:text-white">Reading your statement…</Text>
        <Text className="mt-2 text-center text-sm leading-5 text-ink-muted">Finding transactions and sorting them into categories. This can take up to a minute for long statements.</Text>
        <ActivityIndicator style={{ marginTop: 24 }} color={theme.accent} />
      </SafeAreaView>
    );
  }

  if (result) {
    return (
      <View className="flex-1 bg-canvas dark:bg-canvas-dark">
        <Screen>
          <View className="mt-3 flex-row justify-end">{close}</View>
          <View className="mt-4 items-center">
            <CircleCheck size={48} color={palette.success} />
            <Text className="mt-4 text-center text-2xl font-bold text-ink dark:text-white">
              {result.imported > 0 ? `${result.imported} transactions added` : 'Already up to date'}
            </Text>
            <Text className="mt-2 text-center text-sm leading-5 text-ink-muted">
              {formatShortDate(result.period.from)} – {formatShortDate(result.period.to)}{account ? ` · ${accountLabel(account)}` : ''}
              {result.duplicates > 0 ? `\n${result.duplicates} were already saved and skipped.` : ''}
            </Text>
          </View>
          {result.topCategories.length > 0 ? (
            <View className="mt-6 rounded-3xl border border-line bg-card p-5 dark:border-line-dark dark:bg-card-dark">
              <Text className="mb-3 text-sm text-ink-muted">Biggest spending in this statement</Text>
              {result.topCategories.map((item) => (
                <View key={item.category} className="flex-row items-center gap-2 py-1.5">
                  <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: categoryColor(item.category) }} />
                  <Text className="flex-1 text-[15px] text-ink dark:text-white">{item.category}</Text>
                  <Text className="text-[15px] font-semibold text-ink dark:text-white">{formatMoney(item.amount)}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </Screen>
        <SafeAreaView edges={['bottom']} className="gap-2 border-t border-line bg-canvas px-5 pb-2 pt-3 dark:border-line-dark dark:bg-canvas-dark">
          <Button title="See my money" onPress={() => router.back()} />
          <Button title="Upload another" variant="ghost" onPress={reset} />
        </SafeAreaView>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView behavior={keyboardBehavior} style={{ flex: 1, backgroundColor: theme.canvas }}>
      <Screen>
        <View className="mt-3 flex-row items-center justify-between">
          <Text className="text-sm font-semibold text-accent dark:text-accent-dark">Money</Text>
          {close}
        </View>
        <Text accessibilityRole="header" className="mt-4 text-3xl font-bold tracking-tight text-ink dark:text-white">Upload a statement</Text>
        <Text className="mt-2 text-sm leading-5 text-ink-muted">PDF, CSV or Excel from your bank. We read it once, keep only the transactions and delete the file.</Text>

        <Text className="mb-2 mt-6 text-sm font-semibold text-ink dark:text-white">Account</Text>
        {accounts === null ? <ActivityIndicator color={theme.accent} /> : creating ? (
          <View className="rounded-3xl border border-line bg-card p-5 dark:border-line-dark dark:bg-card-dark">
            <AccountForm submitLabel="Add account" busy={savingAccount} onSubmit={(input) => void saveAccount(input)} />
            {accounts.length > 0 ? <View className="mt-2"><Button title="Use an existing account" variant="ghost" onPress={() => setCreating(false)} /></View> : null}
          </View>
        ) : (
          <View className="flex-row flex-wrap gap-2">
            {accounts.map((item) => <Chip key={item.id} label={accountLabel(item)} selected={accountId === item.id} onPress={() => setAccountId(item.id)} />)}
            <Chip label="+ New account" selected={false} onPress={() => setCreating(true)} />
          </View>
        )}

        <Text className="mb-2 mt-6 text-sm font-semibold text-ink dark:text-white">Statement file</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={file ? `Selected ${file.name}. Choose another file` : 'Choose a statement file'} onPress={() => void pick()}
          className={`flex-row items-center gap-3 rounded-3xl border p-4 active:opacity-80 ${file ? 'border-solid border-line bg-card dark:border-line-dark dark:bg-card-dark' : 'border-dashed border-accent bg-accent-soft/40 dark:bg-card-dark'}`}>
          <View className="h-11 w-11 items-center justify-center rounded-2xl bg-accent-soft dark:bg-canvas-dark">
            {file ? <FileText size={20} color={theme.accent} /> : <Upload size={20} color={theme.accent} />}
          </View>
          <View className="flex-1">
            <Text className="text-[15px] font-semibold text-ink dark:text-white" numberOfLines={1}>{file ? file.name : 'Choose file'}</Text>
            <Text className="text-xs text-ink-muted">{file ? `${fileSizeLabel(file.size)} · tap to change` : 'PDF, CSV, XLS or XLSX · up to 15 MB'}</Text>
          </View>
        </Pressable>

        {needsPassword ? (
          <View className="mt-4 rounded-3xl border border-line bg-card p-4 dark:border-line-dark dark:bg-card-dark">
            <View className="flex-row items-center gap-2">
              <Lock size={16} color={theme.accent} />
              <Text className="text-[15px] font-semibold text-ink dark:text-white">This statement is password protected</Text>
            </View>
            <Text className="mt-1 text-xs leading-4 text-ink-muted">Banks often use your customer ID, date of birth (DDMMYYYY) or a mix. Check the email the statement came with. The password is only used to open the file.</Text>
            <TextInput accessibilityLabel="Statement password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} autoFocus
              placeholder="Statement password" placeholderTextColor={theme.muted}
              className="mt-3 min-h-12 rounded-2xl border border-line bg-canvas px-4 py-3 text-base text-ink dark:border-line-dark dark:bg-canvas-dark dark:text-white" />
          </View>
        ) : null}

        {error ? <Feedback message={error} error /> : null}
      </Screen>
      <SafeAreaView edges={['bottom']} className="border-t border-line bg-canvas px-5 pb-2 pt-3 dark:border-line-dark dark:bg-canvas-dark">
        <Button title={needsPassword ? 'Unlock & import' : 'Import transactions'} onPress={() => void submit()} disabled={!accountId || !file || creating || (needsPassword && !password)} />
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}
