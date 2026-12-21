import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import Animated, { FadeIn, FadeInUp } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import * as Crypto from 'expo-crypto';

import { ArrowUp, CircleCheck, Repeat, SquarePen, Target, X } from '@/components/icons';
import { AiBadge } from '@/components/Brand';
import { Markdown } from '@/components/Markdown';
import { Button, IconButton } from '@/components/ui/Controls';
import { keyboardBehavior } from '@/components/ui/Screen';
import { usePlanner } from '@/contexts/PlannerContext';
import { loadConversation, sendMessage, setActionStatus, type AssistantAction, type AssistantMessage } from '@/services/AssistantService';
import { palette, tokens, useTheme } from '@/theme/tokens';
import { formatShortDate, toDateKey } from '@/utils/date';
import { describeSchedule, goalsFromPlan } from '@/utils/planPrompt';

const STARTERS = [
  'How did my week go?',
  'What should I focus on today?',
  'Where is most of my money going?',
  'Help me plan a goal for this month',
];

const SYNC_WAIT_MS = 6000;

export function AssistantScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ prompt?: string }>();
  const { retrySync } = usePlanner();
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const list = useRef<FlatList<AssistantMessage>>(null);
  const promptSent = useRef(false);

  const send = useCallback(async (text: string, currentId: string | null) => {
    const message = text.trim();
    if (!message) return;
    setError(null);
    setSending(true);
    setInput('');
    const pending: AssistantMessage = { id: `pending-${Date.now()}`, role: 'user', content: message, actions: [], suggestions: [], createdAt: new Date().toISOString() };
    setMessages((current) => [...current, pending]);
    try {
      // The assistant reads planner data from the server, so push local changes first.
      await Promise.race([retrySync().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, SYNC_WAIT_MS))]);
      const result = await sendMessage(message, currentId, toDateKey(new Date()));
      setConversationId(result.conversationId);
      setMessages((current) => [...current.filter((item) => item.id !== pending.id), ...result.messages]);
    } catch (err) {
      setMessages((current) => current.filter((item) => item.id !== pending.id));
      setInput(message);
      setError(err instanceof Error ? err.message : 'The assistant could not reply. Try again.');
    } finally {
      setSending(false);
    }
  }, [retrySync]);

  useEffect(() => {
    let active = true;
    void loadConversation()
      .then((conversation) => {
        if (!active) return;
        setConversationId(conversation.conversationId);
        setMessages(conversation.messages);
        if (params.prompt && !promptSent.current) {
          promptSent.current = true;
          void send(params.prompt, conversation.conversationId);
        }
      })
      .catch((err) => active && setError(err instanceof Error ? err.message : 'Could not load the conversation.'))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [params.prompt, send]);

  useEffect(() => {
    if (messages.length > 0) setTimeout(() => list.current?.scrollToEnd({ animated: true }), 80);
  }, [messages.length, sending]);

  const newChat = () => {
    if (sending) return;
    setConversationId(null);
    setMessages([]);
    setError(null);
    setInput('');
  };

  const updateAction = (messageId: string, actionId: string, status: AssistantAction['status']) =>
    setMessages((current) => current.map((message) => (message.id !== messageId ? message : {
      ...message,
      actions: message.actions.map((action) => (action.id === actionId ? { ...action, status } : action)),
    })));

  const last = messages[messages.length - 1];
  const suggestions = !sending && last?.role === 'assistant' ? last.suggestions.slice(0, 3) : [];

  return (
    <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-canvas dark:bg-canvas-dark">
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={keyboardBehavior}>
        <View className="flex-row items-center gap-3 border-b border-line px-5 pb-3 pt-2 dark:border-line-dark">
          <View className="flex-1">
            <Text accessibilityRole="header" className="text-xl font-bold text-ink dark:text-white">Assistant</Text>
            <Text className="text-xs text-ink-muted">Knows your goals, check-ins and money</Text>
          </View>
          {messages.length > 0 ? <IconButton label="New chat" onPress={newChat}><SquarePen size={18} color={theme.text} /></IconButton> : null}
          <IconButton label="Close" onPress={() => router.back()}><X size={20} color={theme.text} /></IconButton>
        </View>

        {loading ? (
          <View className="flex-1 items-center justify-center"><ActivityIndicator color={theme.accent} /></View>
        ) : (
          <FlatList
            ref={list}
            data={messages}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ flexGrow: 1, padding: 20, gap: 14, width: '100%', maxWidth: tokens.contentWidth, alignSelf: 'center' }}
            ListEmptyComponent={<Welcome onPick={(text) => void send(text, conversationId)} />}
            renderItem={({ item }) => <MessageBubble message={item} onAction={(actionId, status) => updateAction(item.id, actionId, status)} />}
            ListFooterComponent={sending ? <Thinking /> : undefined}
          />
        )}

        {error ? (
          <View className="mx-5 mb-2 rounded-2xl border border-danger/30 bg-danger/5 px-4 py-3">
            <Text accessibilityLiveRegion="polite" className="text-sm text-danger">{error}</Text>
          </View>
        ) : null}

        {suggestions.length > 0 ? (
          <Animated.View entering={FadeIn.duration(200)} className="border-t border-line pt-2.5 dark:border-line-dark">
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
              {suggestions.map((text) => (
                <Pressable key={text} accessibilityRole="button" onPress={() => void send(text, conversationId)}
                  className="max-w-[260px] justify-center rounded-2xl border border-accent/30 bg-accent-soft px-3.5 py-2 active:opacity-70 dark:border-line-dark dark:bg-card-dark">
                  <Text numberOfLines={2} className="text-[13px] font-medium leading-[18px] text-accent dark:text-accent-dark">{text}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </Animated.View>
        ) : null}

        <View className="flex-row items-end gap-2 px-4 pb-2 pt-2">
          <TextInput
            accessibilityLabel="Message the assistant"
            value={input}
            onChangeText={setInput}
            placeholder="Ask about your plans, progress or money…"
            placeholderTextColor={theme.muted}
            multiline
            maxLength={2000}
            className="max-h-32 min-h-12 flex-1 rounded-3xl border border-line bg-card px-4 py-3 text-base text-ink dark:border-line-dark dark:bg-card-dark dark:text-white"
          />
          <Pressable accessibilityRole="button" accessibilityLabel="Send" disabled={!input.trim() || sending} onPress={() => void send(input, conversationId)}
            className={`h-12 w-12 items-center justify-center rounded-full bg-accent ${!input.trim() || sending ? 'opacity-40' : 'active:opacity-80'}`}>
            <ArrowUp size={22} color={palette.white} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Welcome({ onPick }: { onPick: (text: string) => void }) {
  return (
    <View className="flex-1 justify-end pb-2">
      <View className="mb-4">
        <AiBadge size={56} />
      </View>
      <Text className="text-2xl font-bold tracking-tight text-ink dark:text-white">Hi! What can I help with?</Text>
      <Text className="mt-2 text-sm leading-5 text-ink-muted">
        I can review your progress, suggest what to do next, plan goals and explain your spending. Goals are only added after you confirm.
      </Text>
      <View className="mt-5 gap-2">
        {STARTERS.map((text) => (
          <Pressable key={text} accessibilityRole="button" onPress={() => onPick(text)}
            className="rounded-2xl border border-line bg-card px-4 py-3.5 active:opacity-70 dark:border-line-dark dark:bg-card-dark">
            <Text className="text-[15px] text-ink dark:text-white">{text}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Thinking() {
  const theme = useTheme();
  return (
    <Animated.View entering={FadeIn.duration(200)} className="mt-3.5 self-start">
      <View className="mb-1.5 flex-row items-center gap-2">
        <AiBadge size={22} />
        <Text className="text-xs font-semibold text-ink-muted">Dayflow AI</Text>
      </View>
      <View className="flex-row items-center gap-2 rounded-3xl rounded-tl-md border border-line bg-card px-4 py-3 dark:border-line-dark dark:bg-card-dark">
        <ActivityIndicator size="small" color={theme.accent} />
        <Text className="text-sm text-ink-muted">Looking at your data…</Text>
      </View>
    </Animated.View>
  );
}

function MessageBubble({ message, onAction }: { message: AssistantMessage; onAction: (actionId: string, status: AssistantAction['status']) => void }) {
  if (message.role === 'user') {
    return (
      <View className="max-w-[85%] self-end rounded-3xl rounded-br-md bg-accent px-4 py-3">
        <Text className="text-[15px] leading-6 text-white">{message.content}</Text>
      </View>
    );
  }
  return (
    <Animated.View entering={FadeInUp.duration(220)} className="gap-3">
      <View className="self-stretch">
        <View className="mb-1.5 flex-row items-center gap-2">
          <AiBadge size={22} />
          <Text className="text-xs font-semibold text-ink-muted">Dayflow AI</Text>
        </View>
        <View className="rounded-3xl rounded-tl-md border border-line bg-card px-4 py-3.5 dark:border-line-dark dark:bg-card-dark">
          <Markdown text={message.content} />
        </View>
      </View>
      {message.actions.map((action) => (
        <ActionCard key={action.id} messageId={message.id} action={action} onChange={(status) => onAction(action.id, status)} />
      ))}
    </Animated.View>
  );
}

function ActionCard({ messageId, action, onChange }: { messageId: string; action: AssistantAction; onChange: (status: AssistantAction['status']) => void }) {
  const theme = useTheme();
  const { categories, settings, createGoal } = usePlanner();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const planned = goalsFromPlan(action.goal, action.tasks);
  const [goalIds] = useState(() => planned.map(() => Crypto.randomUUID()));

  const categoryId = (name: string | null) => {
    if (!name) return null;
    const key = name.trim().toLowerCase();
    return categories.find((category) => category.name.toLowerCase() === key)?.id ?? null;
  };

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const reminderMinutes = settings.notificationsEnabled ? settings.defaultReminderMinutes : null;
      for (const [index, goal] of planned.entries()) {
        await createGoal(
          { title: goal.title, description: goal.description, categoryId: categoryId(goal.category), schedule: goal.schedule, reminderMinutes },
          goalIds[index],
        );
      }
      onChange('applied');
      void setActionStatus(messageId, action.id, 'applied').catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add this.');
    } finally {
      setBusy(false);
    }
  };

  const dismiss = () => {
    onChange('dismissed');
    void setActionStatus(messageId, action.id, 'dismissed').catch(() => undefined);
  };

  const several = planned.length > 1;
  return (
    <View className={`self-stretch rounded-3xl border bg-card p-4 dark:bg-card-dark ${action.status === 'proposed' ? 'border-accent/40' : 'border-line dark:border-line-dark'}`}>
      <View className="flex-row items-center gap-2">
        <Target size={16} color={theme.accent} />
        <Text className="text-xs font-semibold uppercase tracking-wide text-accent dark:text-accent-dark">{several ? `${planned.length} new goals` : 'New goal'}</Text>
      </View>
      <View className="mt-2 gap-2">
        {planned.map((goal, index) => (
          <View key={`${goal.title}-${index}`} className="rounded-2xl bg-canvas px-3 py-2.5 dark:bg-canvas-dark">
            <Text className="text-[15px] font-semibold text-ink dark:text-white">{goal.title}</Text>
            <View className="mt-0.5 flex-row items-center gap-1.5">
              {goal.schedule.repeatType !== 'none' ? <Repeat size={12} color={theme.muted} /> : null}
              <Text className="flex-1 text-xs text-ink-muted">
                {describeSchedule(goal.schedule)}
                {goal.schedule.repeatType !== 'none' ? ` · ${formatShortDate(goal.schedule.startDate)} – ${goal.schedule.untilDate ? formatShortDate(goal.schedule.untilDate) : 'no end'}` : ''}
              </Text>
            </View>
          </View>
        ))}
      </View>
      {error ? <Text className="mt-2 text-sm text-danger">{error}</Text> : null}
      {action.status === 'proposed' ? (
        <View className="mt-4 flex-row gap-2">
          <View className="flex-1"><Button size="sm" variant="secondary" title="Dismiss" onPress={dismiss} disabled={busy} /></View>
          <View className="flex-1"><Button size="sm" title={several ? 'Create goals' : 'Create goal'} onPress={() => void confirm()} loading={busy} disabled={planned.length === 0} /></View>
        </View>
      ) : (
        <View className="mt-3 flex-row items-center gap-1.5">
          {action.status === 'applied' ? <CircleCheck size={16} color={palette.success} /> : null}
          <Text className={`text-sm font-medium ${action.status === 'applied' ? 'text-success' : 'text-ink-faint'}`}>{action.status === 'applied' ? 'Added to your goals' : 'Dismissed'}</Text>
        </View>
      )}
    </View>
  );
}
