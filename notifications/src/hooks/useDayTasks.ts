import { useMemo } from 'react';

import { TIME_OF_DAY_ORDER } from '@/constants/planner';
import { usePlanner } from '@/contexts/PlannerContext';
import type { TimeOfDay, TaskWithCategory } from '@/types';
import { summarizeDay } from '@/utils/analytics';
import { timeOfDayFor } from '@/utils/date';

export function useDayTasks(dateKey: string) {
  const { tasks, settings } = usePlanner();

  return useMemo(() => {
    const dayTasks = tasks
      .filter((task) => task.scheduledDate === dateKey)
      .sort((a, b) => a.startTime.localeCompare(b.startTime) || a.id - b.id);

    const grouped = TIME_OF_DAY_ORDER.reduce<Record<TimeOfDay, TaskWithCategory[]>>(
      (acc, key) => {
        acc[key] = [];
        return acc;
      },
      { morning: [], afternoon: [], evening: [], night: [] },
    );

    for (const task of dayTasks) {
      grouped[timeOfDayFor(task.startTime, settings.startOfDay)].push(task);
    }

    return {
      tasks: dayTasks,
      grouped,
      stats: summarizeDay(dateKey, dayTasks),
    };
  }, [tasks, dateKey, settings.startOfDay]);
}
