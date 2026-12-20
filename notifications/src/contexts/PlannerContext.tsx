import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Appearance, type AppStateStatus } from 'react-native';
import { colorScheme as nativewindScheme } from 'nativewind';

import {
  createCategory,
  deleteCategory,
  listCategories,
  renameCategory,
} from '@/database/categories';
import { getReviewByDate, upsertReview } from '@/database/reviews';
import { getSettings, updateSettings } from '@/database/settings';
import {
  clearAllAppData,
  createTask,
  deleteTask,
  getTaskById,
  listTasks,
  reconcileMissedTasks,
  rescheduleTask,
  updateTask,
  updateTaskStatus,
} from '@/database/tasks';
import { bootstrapApp, reconcileAppState } from '@/services/AppBootstrap';
import { clearCloudPlanner, pushPlannerToCloud } from '@/services/CloudSync';
import {
  cancelAllTaskNotifications,
  cancelTaskNotifications,
  getNotificationPermission,
  requestNotificationPermission,
  rescheduleAllNotifications,
  scheduleTaskNotifications,
  type PermissionState,
} from '@/services/NotificationManager';
import type {
  AppSettings,
  Category,
  DailyReview,
  DailyReviewInput,
  TaskInput,
  TaskStatus,
  TaskWithCategory,
} from '@/types';
import { summarizeDay } from '@/utils/analytics';
import { toDateKey } from '@/utils/date';

interface PlannerContextValue {
  ready: boolean;
  error: string | null;
  tasks: TaskWithCategory[];
  categories: Category[];
  settings: AppSettings;
  permission: PermissionState;
  refresh: () => Promise<void>;
  saveTask: (input: TaskInput, id?: number) => Promise<void>;
  removeTask: (id: number, scope?: 'occurrence' | 'series') => Promise<void>;
  setStatus: (id: number, status: TaskStatus) => Promise<void>;
  moveTask: (id: number, date: string, startTime: string, endTime?: string | null) => Promise<void>;
  getTask: (id: number) => Promise<TaskWithCategory | null>;
  saveSettings: (patch: Partial<AppSettings>) => Promise<void>;
  enableNotifications: () => Promise<PermissionState>;
  addCategory: (name: string, color: string) => Promise<void>;
  editCategory: (id: number, name: string) => Promise<void>;
  removeCategory: (id: number) => Promise<void>;
  loadReview: (date: string) => Promise<DailyReview | null>;
  saveReview: (input: DailyReviewInput) => Promise<void>;
  wipeData: () => Promise<void>;
}

const PlannerContext = createContext<PlannerContextValue | null>(null);

const DEFAULT_SETTINGS: AppSettings = {
  notificationsEnabled: true,
  notifyBefore: true,
  notifyAtTime: true,
  defaultReminderMinutes: 15,
  startOfDay: '06:00',
  endOfDay: '22:00',
  weekStartsOn: 1,
  theme: 'system',
  displayName: '',
};

function applyTheme(theme: AppSettings['theme']): void {
  if (theme === 'system') {
    Appearance.setColorScheme('unspecified');
    nativewindScheme.set('system');
    return;
  }
  Appearance.setColorScheme(theme);
  nativewindScheme.set(theme);
}

export function PlannerProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tasks, setTasks] = useState<TaskWithCategory[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [permission, setPermission] = useState<PermissionState>('undetermined');
  const reconcileTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(async () => {
    const [nextTasks, nextCategories, nextSettings, nextPermission] = await Promise.all([
      listTasks(),
      listCategories(),
      getSettings(),
      getNotificationPermission(),
    ]);
    setTasks(nextTasks);
    setCategories(nextCategories);
    setSettings(nextSettings);
    setPermission(nextPermission);
    applyTheme(nextSettings.theme);
  }, []);

  const syncCloud = useCallback(async () => {
    try {
      await pushPlannerToCloud();
    } catch {
      // Local SQLite remains the offline source of truth if the cloud write fails.
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        await bootstrapApp();
        if (cancelled) return;
        await refresh();
        setReady(true);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to initialize the app.');
        setReady(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [refresh]);

  useEffect(() => {
    const onChange = async (status: AppStateStatus) => {
      if (status !== 'active') return;
      try {
        await reconcileAppState();
        await refresh();
      } catch {
        // Keep the last known local state if reconciliation fails.
      }
    };

    const sub = AppState.addEventListener('change', onChange);
    reconcileTimer.current = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      void (async () => {
        await reconcileMissedTasks();
        await refresh();
      })();
    }, 60_000);

    return () => {
      sub.remove();
      if (reconcileTimer.current) clearInterval(reconcileTimer.current);
    };
  }, [refresh]);

  const saveTask = useCallback(
    async (input: TaskInput, id?: number) => {
      if (id) {
        const previous = await getTaskById(id);
        await updateTask(id, input);
        if (previous) await cancelTaskNotifications(id);
        const next = await getTaskById(id);
        if (next) await scheduleTaskNotifications(next);
      } else {
        const created = await createTask(input);
        await rescheduleAllNotifications();
        await scheduleTaskNotifications(created);
      }
      await refresh();
      await syncCloud();
    },
    [refresh, syncCloud],
  );

  const removeTask = useCallback(
    async (id: number, scope: 'occurrence' | 'series' = 'occurrence') => {
      await cancelTaskNotifications(id);
      await deleteTask(id, scope);
      await rescheduleAllNotifications();
      await refresh();
      await syncCloud();
    },
    [refresh, syncCloud],
  );

  const setStatus = useCallback(
    async (id: number, status: TaskStatus) => {
      await updateTaskStatus(id, status);
      if (status === 'pending') {
        const task = await getTaskById(id);
        if (task) await scheduleTaskNotifications(task);
      } else {
        await cancelTaskNotifications(id);
      }
      await refresh();
      await syncCloud();
    },
    [refresh, syncCloud],
  );

  const moveTask = useCallback(
    async (id: number, date: string, startTime: string, endTime?: string | null) => {
      await rescheduleTask(id, date, startTime, endTime);
      const task = await getTaskById(id);
      if (task) await scheduleTaskNotifications(task);
      await refresh();
      await syncCloud();
    },
    [refresh, syncCloud],
  );

  const saveSettingsHandler = useCallback(
    async (patch: Partial<AppSettings>) => {
      const next = await updateSettings(patch);
      setSettings(next);
      applyTheme(next.theme);
      await rescheduleAllNotifications();
      await refresh();
      await syncCloud();
    },
    [refresh, syncCloud],
  );

  const enableNotifications = useCallback(async () => {
    const next = await requestNotificationPermission();
    setPermission(next);
    if (next === 'granted') {
      await rescheduleAllNotifications();
    }
    return next;
  }, []);

  const value = useMemo<PlannerContextValue>(
    () => ({
      ready,
      error,
      tasks,
      categories,
      settings,
      permission,
      refresh,
      saveTask,
      removeTask,
      setStatus,
      moveTask,
      getTask: getTaskById,
      saveSettings: saveSettingsHandler,
      enableNotifications,
      addCategory: async (name, color) => {
        await createCategory(name, color);
        await refresh();
        await syncCloud();
      },
      editCategory: async (id, name) => {
        await renameCategory(id, name);
        await refresh();
        await syncCloud();
      },
      removeCategory: async (id) => {
        await deleteCategory(id);
        await refresh();
        await syncCloud();
      },
      loadReview: getReviewByDate,
      saveReview: async (input) => {
        const stats = summarizeDay(
          input.reviewDate,
          tasks.filter((task) => task.scheduledDate === input.reviewDate),
        );
        await upsertReview(input, stats);
        await syncCloud();
      },
      wipeData: async () => {
        await cancelAllTaskNotifications();
        await clearAllAppData();
        try {
          await clearCloudPlanner();
        } catch {
          // Local wipe still succeeds if the cloud delete fails.
        }
        await refresh();
        await syncCloud();
      },
    }),
    [
      ready,
      error,
      tasks,
      categories,
      settings,
      permission,
      refresh,
      saveTask,
      removeTask,
      setStatus,
      moveTask,
      saveSettingsHandler,
      enableNotifications,
      syncCloud,
    ],
  );

  return <PlannerContext.Provider value={value}>{children}</PlannerContext.Provider>;
}

export function usePlanner(): PlannerContextValue {
  const context = useContext(PlannerContext);
  if (!context) {
    throw new Error('usePlanner must be used within PlannerProvider');
  }
  return context;
}

export function useTodayKey(): string {
  return toDateKey(new Date());
}
