import { apiRequest } from '@/lib/api';
import type { RepeatType, TaskPriority } from '@/types';

export interface AiPlanRequest {
  prompt: string;
  startDate: string;
  horizonDays: number;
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
    priority: TaskPriority;
    repeat_type: RepeatType;
    repeat_days: number[];
    until_date: string | null;
    category: string | null;
  }[];
}

export async function requestAiPlan(request: AiPlanRequest): Promise<AiPlan> {
  let timezone: string | undefined;
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    timezone = undefined;
  }
  const response = await apiRequest<AiPlanResponse>('/dayflow/ai/plan', {
    method: 'POST',
    timeoutMs: 120_000,
    body: {
      prompt: request.prompt,
      start_date: request.startDate,
      horizon_days: request.horizonDays,
      timezone,
      day_start: request.dayStart,
      day_end: request.dayEnd,
      categories: request.categories.slice(0, 40),
      busy_slots: request.busySlots.slice(0, 400).map((slot) => ({
        date: slot.date,
        start_time: slot.startTime,
        end_time: slot.endTime,
      })),
    },
  });
  return {
    summary: response.summary,
    warnings: response.warnings ?? [],
    goal: {
      title: response.goal.title,
      description: response.goal.description,
      targetDate: response.goal.target_date,
      category: response.goal.category,
    },
    tasks: response.tasks.map((task) => ({
      title: task.title,
      description: task.description,
      date: task.date,
      startTime: task.start_time,
      endTime: task.end_time,
      priority: task.priority,
      repeatType: task.repeat_type,
      repeatDays: task.repeat_days,
      untilDate: task.until_date,
      category: task.category,
    })),
  };
}
