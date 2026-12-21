import { apiRequest } from '@/lib/api';
import type { RepeatType, TaskPriority } from '@/types';

export interface AssistantTask {
  title: string;
  description: string | null;
  date: string;
  startTime: string;
  endTime: string | null;
  anytime: boolean;
  priority: TaskPriority;
  repeatType: RepeatType;
  repeatDays: number[];
  untilDate: string | null;
  category: string | null;
}

export interface AssistantAction {
  id: string;
  type: 'create_task' | 'create_goal';
  status: 'proposed' | 'applied' | 'dismissed';
  goal: { title: string; description: string | null; targetDate: string | null; category: string | null } | null;
  tasks: AssistantTask[];
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  actions: AssistantAction[];
  suggestions: string[];
  createdAt: string;
}

export interface Conversation {
  conversationId: string | null;
  messages: AssistantMessage[];
}

type Raw = Record<string, unknown>;
const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const strOrNull = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

function mapTask(raw: Raw): AssistantTask {
  return {
    title: str(raw.title),
    description: strOrNull(raw.description),
    date: str(raw.date),
    startTime: str(raw.start_time),
    endTime: strOrNull(raw.end_time),
    anytime: raw.anytime === true,
    priority: (str(raw.priority) || 'medium') as TaskPriority,
    repeatType: (str(raw.repeat_type) || 'none') as RepeatType,
    repeatDays: Array.isArray(raw.repeat_days) ? (raw.repeat_days as number[]) : [],
    untilDate: strOrNull(raw.until_date),
    category: strOrNull(raw.category),
  };
}

function mapMessage(raw: Raw): AssistantMessage {
  return {
    id: str(raw.id),
    role: raw.role === 'assistant' ? 'assistant' : 'user',
    content: str(raw.content),
    createdAt: str(raw.created_at),
    suggestions: Array.isArray(raw.suggestions) ? (raw.suggestions as unknown[]).map(str).filter(Boolean) : [],
    actions: ((raw.actions ?? []) as Raw[]).map((action) => {
      const goal = action.goal as Raw | null;
      return {
        id: str(action.id),
        type: action.type === 'create_goal' ? 'create_goal' : 'create_task',
        status: action.status === 'applied' || action.status === 'dismissed' ? action.status : 'proposed',
        goal: goal ? { title: str(goal.title), description: strOrNull(goal.description), targetDate: strOrNull(goal.target_date), category: strOrNull(goal.category) } : null,
        tasks: ((action.tasks ?? []) as Raw[]).map(mapTask),
      };
    }),
  };
}

export async function loadConversation(conversationId?: string | null): Promise<Conversation> {
  const raw = await apiRequest<Raw>('/dayflow/assistant/conversation', { query: { conversation_id: conversationId } });
  return { conversationId: strOrNull(raw.conversation_id), messages: ((raw.messages ?? []) as Raw[]).map(mapMessage) };
}

export async function sendMessage(message: string, conversationId: string | null, today: string): Promise<Conversation> {
  let timezone: string | undefined;
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    timezone = undefined;
  }
  const raw = await apiRequest<Raw>('/dayflow/assistant/chat', {
    method: 'POST',
    timeoutMs: 150_000,
    body: { message, conversation_id: conversationId, timezone, today },
  });
  return { conversationId: strOrNull(raw.conversation_id), messages: ((raw.messages ?? []) as Raw[]).map(mapMessage) };
}

export async function setActionStatus(messageId: string, actionId: string, status: 'applied' | 'dismissed'): Promise<void> {
  await apiRequest<Raw>('/dayflow/assistant/actions', { method: 'POST', body: { message_id: messageId, action_id: actionId, status } });
}
