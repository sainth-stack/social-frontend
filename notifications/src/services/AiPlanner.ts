import { apiRequest } from '@/lib/api';
import type { RepeatType, TaskPriority } from '@/types';

export interface AiPlansRequest {
  prompt: string;
  startDate: string;
  /** Length the user picked; null lets the AI use each goal's own timeframe (4 weeks when none is given). */
  planDays: number | null;
  dayStart: string;
  dayEnd: string;
  categories: string[];
  busySlots: { date: string; startTime: string; endTime: string | null }[];
}

export interface AiPlanTask {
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

export interface AiPlan {
  summary: string;
  goal: { title: string; description: string | null; targetDate: string | null; category: string | null };
  tasks: AiPlanTask[];
  warnings: string[];
}

export interface AiPlans {
  summary: string;
  goals: AiPlan[];
  warnings: string[];
}

interface AiPlanResponse {
  warnings?: string[];
  summary: string;
  goal: { title: string; description: string | null; target_date: string | null; category: string | null };
  tasks: {
    title: string;
    description: string | null;
    date: string;
    start_time: string;
    end_time: string | null;
    anytime?: boolean;
    priority: TaskPriority;
    repeat_type: RepeatType;
    repeat_days: number[];
    until_date: string | null;
    category: string | null;
  }[];
}

function deviceTimezone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

function mapPlan(response: AiPlanResponse): AiPlan {
  return {
    summary: response.summary,
    warnings: response.warnings ?? [],
    goal: { title: response.goal.title, description: response.goal.description, targetDate: response.goal.target_date, category: response.goal.category },
    tasks: response.tasks.map((task) => ({
      title: task.title,
      description: task.description,
      date: task.date,
      startTime: task.start_time,
      endTime: task.end_time,
      anytime: task.anytime === true,
      priority: task.priority,
      repeatType: task.repeat_type,
      repeatDays: task.repeat_days,
      untilDate: task.until_date,
      category: task.category,
    })),
  };
}

/** One prompt that may describe several goals; each comes back with its own schedule, none overlapping. */
export async function requestAiPlans(request: AiPlansRequest): Promise<AiPlans> {
  const response = await apiRequest<{ summary: string; goals: AiPlanResponse[]; warnings?: string[] }>('/dayflow/ai/plans', {
    method: 'POST',
    timeoutMs: 150_000,
    body: {
      prompt: request.prompt,
      start_date: request.startDate,
      horizon_days: request.planDays ?? 90,
      plan_days: request.planDays,
      timezone: deviceTimezone(),
      day_start: request.dayStart,
      day_end: request.dayEnd,
      categories: request.categories.slice(0, 40),
      busy_slots: request.busySlots.slice(0, 400).map((slot) => ({ date: slot.date, start_time: slot.startTime, end_time: slot.endTime })),
    },
  });
  return { summary: response.summary, warnings: response.warnings ?? [], goals: response.goals.map(mapPlan) };
}
