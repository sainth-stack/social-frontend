import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Appearance, type AppStateStatus } from 'react-native';
import { colorScheme as nativewindScheme } from 'nativewind';

import {
  createCategory,
  deleteCategory,
  listCategories,
  renameCategory,
} from '@/database/categories';
import { createGoalPlan, deleteGoal, listGoals, setGoalStatus, updateGoalPlan } from '@/database/goals';
import { getReviewByDate, upsertReview } from '@/database/reviews';
import { getSettings, updateSettings } from '@/database/settings';
import {
  clearAllAppData,
  createTask,
  deleteTask,
  getTaskById,
  listTasks,
  listTasksByDate,
  reconcileMissedTasks,
  rescheduleTask,
  updateTask,
  updateTaskStatus,
} from '@/database/tasks';
import { bootstrapApp, reconcileAppState } from '@/services/AppBootstrap';
import { clearCloudPlanner, getLastSyncedAt, syncPlannerWithCloud } from '@/services/CloudSync';
import {
  cancelAllTaskNotifications,
  getNotificationPermission,
  requestNotificationPermission,
  rescheduleAllNotifications,
  type PermissionState,
} from '@/services/NotificationManager';
import type {
  AppSettings,
  Category,
  DailyReview,
  DailyReviewInput,
  Goal,
  GoalPlanInput,
  GoalStatus,
  GoalWithProgress,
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
  goals: GoalWithProgress[];
  settings: AppSettings;
  permission: PermissionState;
  syncStatus: 'idle' | 'pending' | 'syncing' | 'error';
  syncError: string | null;
  lastSyncedAt: string | null;
  reminderError: string | null;
  retrySync: () => Promise<void>;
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
  /** Creates a goal with its schedule; reuse `id` when retrying so nothing is added twice. */
  createGoal: (input: GoalPlanInput, id?: string) => Promise<Goal>;
  updateGoal: (id: string, input: GoalPlanInput) => Promise<void>;
  changeGoalStatus: (id: string, status: GoalStatus) => Promise<void>;
  removeGoal: (id: string, removeOpenTasks: boolean) => Promise<void>;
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
  const [goals, setGoals] = useState<GoalWithProgress[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [permission, setPermission] = useState<PermissionState>('undetermined');
  const [syncStatus, setSyncStatus] = useState<PlannerContextValue['syncStatus']>('idle');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [reminderError, setReminderError] = useState<string | null>(null);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const reconcileTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(async () => {
    const [nextTasks, nextCategories, nextGoals, nextSettings, nextPermission, nextSyncedAt] = await Promise.all([
      listTasks(),
      listCategories(),
      listGoals(),
      getSettings(),
      getNotificationPermission(),
      getLastSyncedAt(),
    ]);
    setTasks(nextTasks);
    setCategories(nextCategories);
    setGoals(nextGoals);
    setLastSyncedAt(nextSyncedAt);
    setSettings(nextSettings);
    setPermission(nextPermission);
    applyTheme(nextSettings.theme);
  }, []);

  const retrySync = useCallback(async () => {
    if (syncTimer.current) { clearTimeout(syncTimer.current); syncTimer.current = null; }
    setSyncStatus('syncing');
    setSyncError(null);
    try {
      const { changed } = await syncPlannerWithCloud();
      if (changed > 0) await reconcileAppState();
      if (mounted.current) {
        await refresh();
        setSyncStatus('idle');
      }
    } catch (error) {
      if (mounted.current) {
        setSyncStatus('error');
        setSyncError(error instanceof Error ? error.message : 'Your changes are saved on this device. Cloud sync could not finish.');
      }
    }
  }, [refresh]);

  const syncCloud = useCallback(async () => {
    if (syncTimer.current) clearTimeout(syncTimer.current);
    setSyncStatus('pending');
    syncTimer.current = setTimeout(() => { void retrySync(); }, 2000);
  }, [retrySync]);

  const patchTask = useCallback(async (id: number) => {
    const next = await getTaskById(id);
    setTasks((current) => current.map((task) => task.id === id && next ? next : task)
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate) || a.startTime.localeCompare(b.startTime) || a.id - b.id));
    setGoals(await listGoals());
  }, []);
  const updateReminders = useCallback(async (action: () => Promise<void>) => {
    try { await action(); setReminderError(null); }
    catch { setReminderError('Your planner is saved, but reminders could not update. Check notification settings and reopen the app to retry.'); }
  }, []);

  useEffect(() => {
    let cancelled = false;
    mounted.current = true;

    (async () => {
      try {
        await bootstrapApp();
        if (cancelled) return;
        await refresh();
        setReady(true);
        setSyncStatus('syncing');
        try {
          await syncPlannerWithCloud();
          if (cancelled) return;
          await reconcileAppState();
          await refresh();
          setSyncStatus('idle');
        } catch (error) {
          if (!cancelled) { setSyncStatus('error'); setSyncError(error instanceof Error ? error.message : 'Cloud sync is unavailable. Your local planner is ready.'); }
        }
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to initialize the app.');
        setReady(true);
      }
    })();

    return () => {
      cancelled = true;
      mounted.current = false;
      if (syncTimer.current) clearTimeout(syncTimer.current);
    };
  }, [refresh]);

  useEffect(() => {
    if (!ready || error) return;
    const onChange = async (status: AppStateStatus) => {
      if (status !== 'active') return;
      try {
        await reconcileAppState();
        await refresh();
        await syncCloud();
      } catch (error) {
        setSyncError(error instanceof Error ? error.message : 'Could not refresh your planner.');
      }
    };

    const sub = AppState.addEventListener('change', onChange);
    reconcileTimer.current = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      void (async () => {
        const changed = await reconcileMissedTasks();
        if (changed > 0) { await refresh(); await syncCloud(); }
      })().catch((error) => {
        setSyncError(error instanceof Error ? error.message : 'Could not refresh your planner.');
      });
    }, 60_000);

    return () => {
      sub.remove();
      if (reconcileTimer.current) clearInterval(reconcileTimer.current);
    };
  }, [ready, error, refresh, syncCloud]);

  const saveTask = useCallback(
    async (input: TaskInput, id?: number) => {
      if (id) {
        await updateTask(id, input);
        await patchTask(id);
      } else {
        await createTask(input);
        setTasks(await listTasks());
      }
      if (input.goalId) setGoals(await listGoals());
      await syncCloud();
      await updateReminders(rescheduleAllNotifications);
    },
    [patchTask, syncCloud, updateReminders],
  );

  const removeTask = useCallback(
    async (id: number, scope: 'occurrence' | 'series' = 'occurrence') => {
      await deleteTask(id, scope);
      setTasks(await listTasks());
      setGoals(await listGoals());
      await syncCloud();
      await updateReminders(rescheduleAllNotifications);
    },
    [syncCloud, updateReminders],
  );

  const setStatus = useCallback(
    async (id: number, status: TaskStatus) => {
      await updateTaskStatus(id, status);
      await patchTask(id);
      await syncCloud();
      await updateReminders(rescheduleAllNotifications);
    },
    [patchTask, syncCloud, updateReminders],
  );

  const moveTask = useCallback(
    async (id: number, date: string, startTime: string, endTime?: string | null) => {
      await rescheduleTask(id, date, startTime, endTime);
      await patchTask(id);
      await syncCloud();
      await updateReminders(rescheduleAllNotifications);
    },
    [patchTask, syncCloud, updateReminders],
  );

  const saveSettingsHandler = useCallback(
    async (patch: Partial<AppSettings>) => {
      const next = await updateSettings(patch);
      setSettings(next);
      applyTheme(next.theme);
      await syncCloud();
      if (['notificationsEnabled', 'notifyBefore', 'notifyAtTime', 'defaultReminderMinutes', 'startOfDay', 'endOfDay'].some((key) => key in patch)) await updateReminders(rescheduleAllNotifications);
    },
    [syncCloud, updateReminders],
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
      goals,
      settings,
      permission,
      syncStatus,
      syncError,
      lastSyncedAt,
      reminderError,
      retrySync,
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
          await listTasksByDate(input.reviewDate),
        );
        await upsertReview(input, stats);
        await syncCloud();
      },
      createGoal: async (input, id) => {
        const goal = await createGoalPlan(input, id);
        await refresh();
        await syncCloud();
        await updateReminders(rescheduleAllNotifications);
        return goal;
      },
      updateGoal: async (id, input) => {
        await updateGoalPlan(id, input);
        await refresh();
        await syncCloud();
        await updateReminders(rescheduleAllNotifications);
      },
      changeGoalStatus: async (id, status) => {
        await setGoalStatus(id, status);
        setGoals(await listGoals());
        await syncCloud();
      },
      removeGoal: async (id, removeOpenTasks) => {
        await deleteGoal(id, removeOpenTasks);
        await refresh();
        await syncCloud();
        await updateReminders(rescheduleAllNotifications);
      },
      wipeData: async () => {
        if (syncTimer.current) { clearTimeout(syncTimer.current); syncTimer.current = null; }
        await cancelAllTaskNotifications();
        await clearAllAppData();
        await refresh();
        try {
          await clearCloudPlanner();
        } catch (error) {
          setSyncStatus('error');
          setSyncError('Local data cleared, but cloud deletion failed. Reconnect and clear application data again.');
          throw error;
        }
        await syncCloud();
      },
    }),
    [
      ready,
      error,
      tasks,
      categories,
      goals,
      settings,
      permission,
      syncStatus,
      syncError,
      lastSyncedAt,
      reminderError,
      retrySync,
      refresh,
      saveTask,
      removeTask,
      setStatus,
      moveTask,
      saveSettingsHandler,
      enableNotifications,
      syncCloud,
      updateReminders,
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
