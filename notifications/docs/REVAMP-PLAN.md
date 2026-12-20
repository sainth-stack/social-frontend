# Dayflow (notifications) – End-to-End Analysis & Revamp Plan

Stack: Expo SDK 58, Expo Router, NativeWind 4, expo-sqlite (local source of truth), Supabase (auth + cloud copy), expo-notifications, custom `usage-stats` native module, victory-native/skia charts.

## 1. Architecture today

```
Auth (Supabase) -> PlannerProvider (SQLite, one big context) -> ScreenTimeProvider
Tabs: Today | Calendar | Analytics | Screen Time | Settings
Modals: task/new, task/[id], review ; Stack: categories, screentime/categories
Services: NotificationManager, CloudSync (push/pull), UsageSync, background task
```

## 2. Findings

### 2.1 Performance / API (highest impact)
| # | Finding | Evidence | Fix |
|---|---------|----------|-----|
| P1 | Every mutation does `refresh()` = 4 full reads (all tasks, categories, settings, permission) then full cloud push | `PlannerContext.saveTask/setStatus/moveTask/...` | Optimistic local patch of one row; scoped queries (date range); debounce cloud sync |
| P2 | `pushPlannerToCloud` uploads **every** category/series/task/review each time, then `pruneMissing` selects all ids per table and deletes extras (4 extra full reads) | `CloudSync.ts` | Add `dirty`/`deleted_at` + `updated_at` columns; push only dirty rows in batches; tombstones instead of prune; one queue |
| P3 | `ensureRemoteIds` loops row-by-row `UPDATE` over all rows on every sync | `CloudSync.ensureRemoteIds` | Generate UUID at insert (migration backfills once) |
| P4 | `pullPlannerFromCloud` wipes all local tables then reinserts in a loop (data-loss risk if interrupted/offline edits) | `CloudSync.pull...` | Delta pull by `updated_at > last_pulled_at`, last-write-wins merge, no wholesale delete |
| P5 | `rescheduleAllNotifications` cancels **everything** then reschedules sequentially (awaits in loop) – on app foreground, on every settings change, every task create (called twice in `saveTask`) | `NotificationManager.ts`, `PlannerContext.saveTask` | Diff-based reschedule per task; `Promise.all` in batches; cap to OS limit (iOS 64 pending) with rolling window |
| P6 | Reconcile interval every 60s triggers `reconcileMissedTasks` + full `refresh()` | `PlannerContext` effect | Only refresh when rows changed; align to next task end time |
| P7 | Context value contains `tasks` for all dates; every screen re-renders on any change; inline lambdas in `useMemo` | `PlannerContext` | Split into TasksStore / SettingsStore / CategoriesStore; selectors (zustand) or TanStack Query keyed by date range |
| P8 | Bootstrap blocks splash on a network cloud sync | `AppBootstrap.bootstrapApp` | Render from SQLite immediately; run sync in background with timeout |
| P9 | `usePlanner().saveReview` closes over `tasks` (stale-state risk) | `PlannerContext` | Query day tasks from DB |
| P10 | Today screen mounts overview + screen-time + progress + summary eagerly in one ScrollView | `TodayScreen` | Virtualized `SectionList`, lazy cards, skeletons |

### 2.2 Correctness / data integrity
- Silent `catch {}` on sync and reconcile: no sync status, no retry, no user feedback.
- `reminderMoments` logic: `notifyAtTime=false` + `notifyBefore=true` + minutes 0 pushes an at-time reminder (surprising). Define explicit matrix + tests.
- Notification tap handling: `data.taskId` is set, but verify a response listener routes to `/task/[id]` (cold start + foreground). Add actions: Done / Snooze 10m / Skip.
- Android 12+ exact alarm permission and iOS 64-notification cap not handled.
- `importance: 6` magic number; use `Notifications.AndroidImportance.HIGH`/MAX.
- `Appearance.setColorScheme` + `nativewind` + `useColorScheme` in tab layout hard-codes colors separately from tailwind tokens.
- Supabase: confirm RLS on all `dayflow_*` tables (schema has 12 policy matches – verify one per table/operation) and indexes on `(user_id, updated_at)`, `(user_id, scheduled_date)`.
- Timezone/DST: `combineDateAndTime` uses local time; store timezone on user and re-materialize on change.
- Only one logic test file (`planner.test.ts` via tsx). No component, DB, sync, or notification tests.

### 2.3 UI / UX
- No shared design system: hard-coded hex in TaskCard (9), charts, layout, Login, Settings, Review; tab bar colors duplicated from tailwind.
- Only 3 UI primitives (`Screen`, `LoadingState`, `ErrorState`) + `EmptyState`. Cards, buttons, inputs, chips, sheets, segmented control, list rows, section headers are re-implemented per screen.
- Section headers copy-pasted (`text-sm font-semibold uppercase tracking-wide`).
- Native `Alert.alert` for destructive flows (delete, reschedule errors): not themed, no undo.
- Today screen is a long stack (overview, screen time, progress, summary, tasks) – the task list, the primary job, is pushed below the fold. Needs a hero "Next up" and timeline.
- Component named `NotificationManager` collides with service `NotificationManager`; it renders permission prompt in the middle of Today.
- No skeletons, no pull-to-refresh, no toasts/undo, no haptics consistency, no swipe gestures on tasks (gesture-handler present, unused for this).
- Accessibility: tap targets, labels, dynamic type, contrast of `ink-muted` on `canvas`, reduce motion – not audited.
- Quick-add: no natural language ("Gym tomorrow 7am"), no templates, no drag-to-reschedule on calendar.
- Screen Time on non-Android falls back poorly (web/iOS) – needs explicit unsupported state.
- Onboarding: none (permission, name, work hours, first task).

## 3. Target design system
Tokens in `src/theme/tokens.ts` (single source for tailwind + JS):
- Color: brand indigo scale 50–900, neutral scale, semantic (success/warning/danger/info), category palette (12), surfaces (canvas, card, elevated, overlay) × light/dark.
- Spacing 4pt grid (4/8/12/16/20/24/32), radii (8/12/16/24/full), type scale (display 32, title 24, heading 18, body 16, caption 13, micro 11), elevation (sm/md/lg), motion (150/250/400ms, spring).

Component library `src/components/ui/` (each with story-like example screen `src/app/__ui.tsx` dev-only):
`Screen`, `Header` (large title collapse), `Section`, `Card`, `Button` (primary/secondary/ghost/danger, loading), `IconButton`, `Fab`, `Chip`, `Badge`, `Avatar`, `SegmentedControl`, `ListRow`, `Switch row`, `TextField`, `TimeField`, `DateStrip`, `Sheet` (bottom sheet), `Dialog`, `Toast/Snackbar (undo)`, `Skeleton`, `EmptyState`, `ErrorState`, `ProgressRing`, `StatTile`, `Swipeable` row, `PermissionBanner`.

Feature components `src/features/<domain>/components`: planner (TaskCard, TaskForm, NextUpCard, Timeline), analytics, screentime, settings, auth.

Target structure:
```
src/
  app/                 routes only (thin)
  theme/               tokens, useTheme
  components/ui/       primitives
  features/{planner,calendar,analytics,screentime,settings,auth,onboarding}/
  data/                db/, repositories/, sync/ (queue, mappers)
  services/            notifications/, usage/
  stores/              tasks, settings, ui
  hooks/ utils/ types/
```

## 4. Screen-by-screen revamp
| Screen | Changes |
|--------|---------|
| Login | Brand header, email/password + social, inline validation, loading buttons, forgot password, error banner |
| Onboarding (new) | 3 steps: name + work hours, notification permission with value explanation, first task / template |
| Today | Large greeting header with date strip; **Next up** hero card (countdown, Done/Snooze); progress ring tile; timeline grouped by time of day with swipe (done/skip/reschedule); collapsed insights row (productivity, screen time) linking to tabs; FAB quick add; pull-to-refresh; skeleton |
| Task editor | Single sheet: title, smart time chips (Now+15, Tonight…), date strip, repeat summary row, category chips, priority segmented, reminder chips, sticky save bar, dirty-guard |
| Calendar | Month/week toggle, dot indicators by status, day agenda below, long-press drag to reschedule, "Today" button |
| Analytics | Range segmented control, streak, completion ring, by-category breakdown, best time of day, trend vs previous period, empty state |
| Screen Time | Permission explainer, daily goal, per-app limits (future), trend chart, categories; unsupported state for iOS/web |
| Settings | Grouped list rows: Account, Notifications (matrix + test notification + exact-alarm status), Day hours, Appearance, Categories, Data (export/wipe), Sync status, About |
| Review | Step-style prompts with day stats header, mood, carry unfinished tasks to tomorrow |
| Categories | Color/icon picker sheet, reorder, usage count, merge on delete |

## 5. Data & API plan
1. Migration v+1: add `updated_at`, `deleted_at`, `dirty`, UUID `remote_id` NOT NULL on all tables; indexes `(scheduled_date)`, `(status, scheduled_date)`, `(series_id)`.
2. Repository layer with range queries: `getTasksByDate`, `getTasksInRange`, `getNextUpcoming`, `getDayStats` (SQL aggregates, not JS reduce).
3. Sync engine: outbox of dirty rows, batch upsert (<=500 rows), exponential backoff, run on foreground/network regain/after mutation (debounced 2–5s), delta pull by `updated_at`, conflict = last-write-wins per row, status exposed (`idle/syncing/offline/error`).
4. Supabase: RLS `user_id = auth.uid()`, `updated_at` trigger, composite indexes, optional RPC `dayflow_sync(since)` returning all deltas in one call.
5. Notifications: scheduler diffing by `(taskId,kind,fireAt)` hash; rolling 14-day/≤60 pending window refilled on foreground + background task; categories with actions (Done, Snooze, Skip); deep-link on tap; badge count; test notification button; handle denied state with "Open settings".
6. Optimistic UI + rollback with toast on failure.

## 6. Phased implementation plan
| Phase | Scope | Exit criteria |
|-------|-------|---------------|
| 0 Baseline (1d) | Run `tsc`, `expo lint`, `expo-doctor`; fix errors; add Jest + RNTL + jest-expo; CI script | Green baseline |
| 1 Design system (3–4d) | tokens, theme hook, ui primitives, replace hex literals, tab bar from tokens | 0 hard-coded hex outside `theme/` (lint rule) |
| 2 Data & stores (3–4d) | migration, repositories, split stores, optimistic mutations | Mutation touches 1 row; no full refresh |
| 3 Sync engine (3d) | outbox, delta pull, status UI | Offline edits survive; sync tests pass |
| 4 Notifications (2–3d) | diff scheduler, actions, deep links, permission UX | Verified on Android 12–15 and iOS |
| 5 Screens (6–8d) | Today → Task editor → Calendar → Settings → Analytics → Screen Time → Login/Onboarding → Review/Categories | Each screen: loading/empty/error, a11y, dark mode, small/large phones, tablets |
| 6 Polish & QA (3d) | animations, haptics, perf profiling, Detox/Maestro smoke flows, store assets | Cold start < 2s, 60fps scroll with 500 tasks |

## 7. Quality gates
- `npm run typecheck`, `npm run lint`, `npm test` (unit + component) on every PR.
- Perf budgets: Today render < 100ms with 200 tasks; mutation → UI < 50ms; sync batches ≤ 1 request per table.
- Accessibility: min 44pt targets, WCAG AA contrast, screen reader labels, dynamic type to 200%.
- Maestro flows: sign-in, onboarding, add task, reminder fires, complete, reschedule, review, offline edit → sync.

## 8. Risks
- Native module `usage-stats` is Android-only; keep behind capability flag.
- Expo SDK 58 APIs differ from memory: always check versioned docs before touching Expo APIs.
- Sync migration is destructive-risk: back up local DB before first migrated pull.
