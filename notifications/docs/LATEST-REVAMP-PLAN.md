# Dayflow — latest end-to-end audit and implementation plan

Audit date: 2026-12-20. Scope: `notifications` and `social-backend/app/dayflow`, shared authentication, MongoDB indexes, native notification and local usage integration. This is a plan, not an implementation or a claim of device acceptance.

## Implementation progress (increment 1, 2026-12-20)

Done and verified (typecheck, lint, 4 frontend suites, 45 backend tests, web export):
- Backend: task/series/review/AI input validation (required dates, whitespace titles, end>start, weekdays, custom repeat), compare-and-set writes, settings reset published, stale settings reported.
- AI plan: every expanded occurrence checked against day hours, past times, busy slots and other drafts; invalid items returned as `warnings`, shown in the preview; malformed model arrays handled.
- Local: AI plan saved in one SQLite transaction with idempotent draft ID; queued deletions kept when the server rejects them and not revived by incoming records; goals refresh after any task edit.
- Navigation: footer reduced to Today · Calendar · Goals · Insights; Settings and Screen time reachable from headers/Insights.

Still open: P0 items 3 (full pending-delete integration tests) and 6 client-side settings-reset application, all P1 items, shared filter sheet, screen simplification (Today/Calendar/Insights), AI insights endpoint, rollback/duplicate-save SQLite tests, device QA.

## 1. Current architecture — supersedes the Supabase plan

- Expo SDK 58 / React Native / Expo Router / NativeWind, local SQLite first.
- `src/lib/session.ts`: SecureStore session on native; AsyncStorage on web.
- `src/lib/api.ts`: bearer-token FastAPI client, request timeouts, 401 session invalidation guarded against replacing a newer token.
- `src/services/AuthService.ts`: backend email login/register/reset initiation; Google PKCE one-time exchange.
- Account-selected SQLite databases; `PlannerContext` owns tasks, categories, goals, settings, reconciliation and sync state.
- `CloudSync.ts`: dirty-row batches of 400; timestamp-conditional acknowledgement; incremental pull with two-minute overlap; resource tombstones; recurrence exceptions; stale-record refetch.
- FastAPI `/dayflow`: sync, records, goals/progress, settings/profile and data wipe. MongoDB has user/id uniqueness and user/server_updated_at indexes.
- `/dayflow/ai/plan`: AWS Bedrock preview, rate limiting, metering, output sanitization. Preview is saved locally only after confirmation.
- Analytics and screen-time insights are deterministic local calculations, not AI analytics. No dedicated AI analytics endpoint was found.
- Android screen-time aggregates remain local. Do not send them to AI implicitly.
- Six bottom tabs currently: Today, Calendar, Goals, Analytics, Screen, Settings.
- README and Settings account copy still mention Supabase; original REVAMP-PLAN and IMPLEMENTATION-STATUS are historical and must not drive implementation unchanged.

## 2. Verification performed

| Check | Result |
|---|---|
| `npm run typecheck` | Passed |
| `npm run lint` | Passed |
| `npm test` | Planner, reliability and insights suites passed |
| Expo doctor | 18/18 passed |
| Web production export | Passed, 22 static routes |
| Backend `.venv` pytest: dayflow, auth, google_auth | 31 passed; 9 deprecation warnings |
| Synthetic AI schedule validation | Confirmed invalid-hours and overlapping tasks are accepted |
| Synthetic TaskIn validation | Confirmed whitespace title/empty date, reversed end time and repeat_days=[99] are accepted |

The global Python lacks backend dependencies; the existing backend `.venv` works. No real AWS/MongoDB/Google requests, authenticated browser/device acceptance, native APK/iOS build, accessibility audit or FPS/latency benchmarks were performed. Node SQLite reports an experimental warning in tests.

## 3. Correctness and reliability priorities

### P0 — before promoting AI planning or multi-device reliability

1. **AI constraints are prompt-only.** `app/dayflow/ai.py:127–180` checks date/time formatting but not day hours, busy slots or collisions between draft tasks. Synthetic input accepted 03:00 outside 09:00–17:00 and two conflicting 10:15/10:20 tasks. Add deterministic validation for every expanded recurring occurrence, durations, working days, existing reservations and current-day past times. Return explicit warnings/unplaced tasks rather than silently claiming a valid plan.
2. **AI plan persistence is not atomic.** `database/goals.ts:164` creates the goal then sequentially calls createTask; failure can leave a partial plan and a retry can duplicate it. Prevalidate all drafts, introduce transaction-aware repository functions (avoid nested existing task transactions), atomically save goal/series/occurrences, and add an idempotent local draft ID. Schedule/sync only after commit.
3. **Pending deletes can resurrect during pull.** Pull application checks local rows/timestamps, not durable `cloud_deletions` intent. When a user deletes during a sync after its deletion snapshot, a remote live row can be reinserted before the queued delete is sent. Define deletion-vs-update ordering and check intents inside the application transaction. Verify stale deletion acknowledgements instead of dropping every intent indiscriminately (`CloudSync.ts:484`).
4. **Backend LWW is read-then-replace, not atomic.** `service.py:103–119` and settings perform a timestamp check separately from replacement. Concurrent writers can overwrite a newer record. Use compare-and-set/upsert predicates with unique-key retry, or an explicit server revision protocol. Test concurrent requests against real MongoDB, not only mongomock.
5. **Server schema validation is incomplete.** TaskIn accepts empty scheduled_date normalized to None, whitespace-only titles, reversed end times and invalid weekdays. Series/custom repetition and AI payload day bounds need cross-field validators. Reject invalid required dates, normalize titles, validate weekdays for tasks too, and define overnight-task policy explicitly.
6. **Settings wipe does not propagate reset.** `service.py:313` deletes the settings document; pull sends null, and client `applySettings` ignores null. Other devices keep old settings. Publish a timestamped default/reset record or a reset generation and apply it deterministically.

### P1 — robustness, API efficiency and state correctness

- API timeout currently ends when fetch returns headers, before body read; JSON success payloads are cast without runtime validation. Keep the abort deadline through body parsing and validate sync/AI contracts.
- `refetchStale` considers only 200 records; tombstoned records return 404 from normal get_record and cannot be recovered through that endpoint. Add bounded conflict-resolution batches with a tombstone-aware endpoint or include authoritative records in sync responses. Settings stale rejections are not included in SyncPushOut.stale.
- Pull is unpaginated; list endpoints cap at 5000 without cursor/has_more and apply sorting after the cap. Goal progress can become incomplete beyond that cap. Add stable server-side sorting/keyset pagination and aggregate progress in MongoDB.
- Push handles many rows one-by-one on backend, including reads and replacements. Profile before optimizing; use ordered bulk operations only after preserving conflict semantics and per-record acknowledgements.
- Parent-reference validation/unlink policy is inconsistent for categories/series versus goals. Prevent unknown references or consistently resolve them; update timestamps when relational fields change so client conflict handling cannot restore stale links.
- Account/session switches need integration tests: in-flight requests may use a different token from the captured user and database. Bind token/user/DB together per operation and cancel obsolete operations. Session load/set persistence races also need tests.
- The database-owner key changed from the previous implementation; legacy assignment cannot infer ownership. Plan an explicit migration/confirmation instead of silently giving existing data to a new account.
- PlannerContext still reloads all tasks and goals, full refresh after every successful sync, and mounts all visible task cards in ScrollViews. Use date-range repositories, memoized selectors and virtualized lists; keep lightweight minute ticks for date/next-up updates even when reconciliation changes zero rows.
- Goal link edits must refresh both old and new goal progress; patchTask only reloads goals when the new row has a goal. Add unlink/move-between-goals regression tests.
- Notification window refill, account switching, permissions and DST require native acceptance. Do not promise exact delivery on every device.

## 4. Product and visual direction

**Simple first, customizable second.** One primary action per screen. Warm neutral canvas, restrained indigo accent, semantic colors for status only, 4-point spacing, aligned card headers, consistent 16/24 padding and radius hierarchy. Do not add decorative cards that repeat the same numbers.

### Minimal footer / navigation

- Recommended phone navigation: **Today · Calendar · Goals · Insights** (four destinations).
- Settings: header gear/profile action. Screen time: an Insights subview with its Android capability/privacy gate, not a sixth top-level tab.
- AI planner: contextual action on Today/Goals, not another tab or footer button.
- Bottom bar contains icons and short labels only; no stats, slogans, sync banners, floating secondary toolbar or extra footer links.
- Tab bar respects safe-area insets and keyboard; adaptive side navigation on tablets/web if useful. Preserve old routes/deep links when moving destinations.
- On task/AI editing screens use a single contextual bottom action area (Save/Continue), not the tab bar. Avoid overlap with keyboard/FAB.

### Shared components and organization

Split Controls.tsx into focused files while keeping re-exports for existing consumers. Add CardHeader, StatTile, FilterButton, FilterSheet, FilterSummary, SegmentedControl, SelectRow (searchable), DateRangeControl, TaskRow, PlanTaskRow, InsightCard, Skeleton, EmptyState, ErrorState, BottomActionBar and Toast/Undo. Extend Sheet with keyboard handling, busy/dismiss guards and focus behavior. Use common header/card variants rather than forcing every card to the same height.

Keep route files thin; add feature folders incrementally for planner/goals/insights/ai/auth. Do not perform a mass move before behavior tests. Use shared pure date/filter/schedule utilities and transaction-aware repositories.

## 5. Screen-by-screen plan

| Screen | Default experience | Optional/customizable controls |
|---|---|---|
| Today | Short greeting/date, one compact day progress row, Next up, agenda immediately, Add task | One Filter button: status/category/goal/priority; sort; compact/comfortable density; hide insight summary |
| Calendar | Month/week switch, selected day agenda, one add action | One filter sheet replaces two long chip strips; status/category/goal; clear all; date jump; editable quick-add defaults |
| Goals | Active goals, compact cards: title, deadline, progress; New goal / Plan with AI | Active/completed visible; archived/all in filters; searchable category/sort; avoid repeated empty-state + bottom New goal actions |
| Goal detail | Progress and upcoming tasks; edit via menu, one Add task | History disclosure, task filters, series-aware rescheduling, warning before completing an unfinished goal |
| Insights | Week default; 3–4 stats, one trend, up to 3 recommendations | Month/custom under date control; category/goal/priority filter sheet; breakdowns collapsed; metric and card visibility persisted |
| Screen time | Private on-device summary and apps with simple sorting | Shared date control, app/category filter, drilldown, permission gates; opt-in aggregated AI context only if implemented |
| Task editor | Title, date/time, reminder, Save; optional details collapsed | Searchable category/goal picker, priority, repeat/end date, duration, unassigned category, explicit edit occurrence/series scope |
| AI planner | Describe goal → Preview → Save | Advanced: custom start, target date, days/week, minutes/session, preferred hours, intensity, reminders, categories |
| AI preview | Goal summary and compact tasks grouped by week; counts include materialized occurrences | Tap to edit title/date/start/end/category/priority/repeat/until; include/exclude; regenerate selected tasks; conflict indicators |
| Review | Short reflection, today's progress, Save | Carry unfinished tasks to tomorrow with preview; never silently discard unsaved text |
| Settings | Profile, day preferences, reminders, appearance, sync/privacy | Persist customization toggles; test notification; reset defaults; clear data with accurate cloud scope |
| Login | One sign-in path, optional create account/Google, clear errors | Password reset initiation and complete reset route verification; no backend jargon |

### Specific simplification of current screens

- Today currently inserts DashboardSummary date selectors, task metrics, goal metrics and DailySummary before the agenda. Keep Today strictly today; move historical range analysis to Insights.
- Calendar exposes all category and active-goal chips, month/week controls, quick add, Full form and FAB simultaneously. Use one visible add action and progressive filter disclosure.
- Analytics currently stacks many mini cards and category/priority/time/weekday breakdowns. Group into Overview / Details instead of a long KPI wall.
- Date controls must show validation errors. customRange currently silently reverses dates and truncates over 366 days; do not silently change the user's requested window. Preserve current range context when changing preset instead of always jumping to today.
- On report range change, don't label the previous report with the new range while async work runs. Key report state by range and show loading/stale indication plus retry.
- Current segmented controls are often 36px high and labels are small; increase interaction areas without making the footer taller than necessary. Validate 360/390dp and 200% font scaling.

## 6. AI analytics — accurate and useful, not decorative

1. Keep all numeric analytics deterministic. Specify completion denominator (skipped excluded), due-to-date versus future planned work, average across comparable active days, completion-date versus scheduled-date streak policy, and comparison of partial periods against equal elapsed periods.
2. Add opt-in **Explain my progress** on Insights. Proposed authenticated `/dayflow/ai/insights` accepts a validated date/filter request; backend derives account-scoped metrics or validates client summaries. Avoid uploading raw reflection text/task descriptions by default.
3. Return a structured bounded response: headline, up to three observations, evidence metric IDs/counts, caveats/confidence, suggested action IDs and generation time. No unsupported numeric claims or causal statements.
4. AI may explain metrics and suggest reducing workload or rescheduling; applying any change always opens an editable preview. No autonomous task/goal writes.
5. Cache by user, range, filters, metric version and data revision; no model call on every render/filter tap. Rate-limit and meter independently; preserve metrics when AI is offline.
6. Minimum sample thresholds and insufficient-data state. Label existing local tips as "Patterns" and new model output as "AI suggestions".
7. Screen time remains local unless user explicitly opts to share selected aggregate categories/durations; explain exactly what leaves the device and allow revoke.

## 7. AI plan creation contract

- Constraints are first-class fields; request includes custom date, workload budget, preferred weekdays/time, timezone and existing busy slots with a default duration for tasks without an end.
- Model generates proposals; deterministic scheduler expands recurrence, checks availability and either places valid work or returns warnings/unplaced tasks. Never depend only on prompt adherence.
- Validate types before iterating model arrays; malformed output must become controlled errors, not a 500. Bound provider retries/total deadline; allow client cancel with stale-response suppression.
- Preview supports complete editing and unsaved-changes guard. Count templates separately from actual occurrences so "Save 5 tasks" is not misleading when recurrence creates 100.
- Save transaction is idempotent and local-first; return created IDs, then refresh scoped views, reconcile notifications once and queue one sync.

## 8. Delivery phases and acceptance gates

| Phase | Work | Gate |
|---|---|---|
| 0 — Baseline and contracts | Update stale docs/copy; add failing tests for verified P0 issues, API/session/sync harness | Existing suites green; new regression cases reproduce gaps |
| 1 — Data safety | Atomic plan save, deletion/conflict policy, server CAS, required-date/cross-field validation, reset propagation | Fault-injection, two-device, concurrent-write and migration tests pass |
| 2 — Design/navigation/filter foundation | Shared primitives, four-tab footer, consistent filter model and searchable sheets | Small/large phone, keyboard, a11y, deep-link/navigation acceptance |
| 3 — Core screens | Today → Calendar → task editor → Goals/detail → Settings/Review | Main tasks accessible without scrolling past KPI cards; all empty/loading/error states |
| 4 — AI planner | First-class constraints, deterministic collision checks, compact editable preview and safe commit | Every occurrence in bounds/nonoverlapping; cancel/retry does not duplicate data |
| 5 — Insights | Clear metric semantics, compact customizable dashboard, evidence-based optional AI explanations | Values match fixtures; AI failure doesn't block metrics; no silent privacy changes |
| 6 — Performance/release QA | Virtualization/selectors, paginated sync/list API, profiling, device journeys, CI | Measured performance budgets and native/authenticated acceptance evidence |

No arbitrary performance claim: establish before/after timings on a reference Android device. Proposed targets: no network-dependent local save, fluid 500-item agenda, bounded sync payloads, explicit AI deadline, and no API calls triggered by purely local filter changes.

## 9. Required test matrix

- Unit: filter composition/reset/persistence; invalid dates/ranges/DST; recurrence boundaries; due-to-date metrics; equal-period comparisons; zero/insufficient data; future-completion streaks.
- Component: shared cards/buttons/sheets, footer active state, tab keyboard behavior, filter counts, long labels, task form, AI preview edits and stale-report loading.
- SQLite integration: fresh/v4/v5 migration, goal+series transaction rollback, duplicate Save, old/new goal progress, queued deletion vs pull, conflict acknowledgement, exceptions.
- API/backend: ownership, input validation, resource references, pagination beyond 5000, stale settings, reset generation, concurrent CAS and tombstones.
- AI provider-mocked tests: malformed shape, conflicts with existing/generated/recurring work, hours/day limits, today-past scheduling, workload budget, timeout/cancel/retry, rate limits and metering.
- Session/security: restore vs new login race, storage failure, expired JWT, in-flight request account switch, exact Google redirect allowlist and one-time PKCE code.
- Device/Maestro: login → goal → AI preview edit → save → reminders → complete → analytics → offline edits/reconnect → second-device deletion; usage denied/granted; close/reopen; font scaling; dark/light.
- Visual: screenshots at 360/390/430dp and tablet, no card/label overflow or footer obstruction; reduced motion and screen-reader focus. Native screen-time/notification behavior cannot be validated by web export alone.

## Decision summary

Preserve the new FastAPI architecture and richer features. First make planning/sync safe; then simplify navigation and filters; then redesign dense screens; finally add genuinely evidence-based AI analytics. Do not recreate Supabase, add more footer items, or replace working metrics with model-generated numbers.