# Daily Goal, Cumulative Points and Bonus Quests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Account students keep a lifetime score with five sea-trade levels, a daily goal of answered questions, and up to three optional bonus quests a day.

**Architecture:** Points are derived from the permanent `LearningAttempt` log (plus a new `speedPoints` column) and a new per-day `DailyMark` table holding the day's quests and the first time the goal was reached. Marks are evaluated inside the existing answer transaction. One read endpoint, `GET /me/daily`, feeds Home, the summary and Progress. The web only displays what it returns.

**Tech Stack:** NestJS + Prisma/Postgres (node:test), React 19 + Vite (vitest), plain CSS with existing tokens.

**Spec:** docs/superpowers/specs/2026-12-25-daily-goal-points-design.md

## Global Constraints

- Migration is additive only: the previous API version must run unchanged on the migrated database. No new dependency.
- Points per logged row: skipped 0; self-rated 5 (whatever the rating); correct 10 + `speedPoints`; wrong 0. A timed-out row is already logged as skipped. Quest = 30. Reaching the goal = 0.
- `speedPoints` is the `points.speed` (0–9) of quick rounds, 0 everywhere else. Old rows count by the same rules with `speedPoints` 0.
- Levels: `Tập sự` 0, `Thuyền viên` 500, `Thủy thủ trưởng` 2 000, `Thuyền phó` 6 000, `Thuyền trưởng` 15 000.
- Goal counts non-skipped log rows of the day (each match pair is a row). Allowed goals 10 (default), 20, 30.
- A day is a Vietnam day: reuse `dayKey` of `progress-achievements.ts`. Each answer belongs to the day it was answered.
- Streak, badges, review schedule, mastery and class report must not change. The streak still needs one answer.
- Account students only, own data only. Invite-code trial learners see none of this and make no `/me/*` request. Points, level and goal never appear in the Studio, including the shared Progress screen in `readOnly`.
- Nothing scolds: no "bỏ lỡ", "thất bại", no red state for an unmet goal or quest.
- UI copy is Vietnamese, exact strings as given. Icons from `lucide-react`, no emoji. Numbers formatted `vi-VN` (1.240). Colour always paired with text or icon. `prefers-reduced-motion: reduce` removes the level-up effect.
- Code comments in English, matching the density of the surrounding file. Do not commit `node_modules`.
- Run commands with `export PATH=~/.nvm/versions/node/v24.24.0/bin:$PATH`.

## Review Focus

1. The same answer sent twice, or two tabs answering at once → a quest or the goal is awarded once, and the total equals log + marks (Task 2).
2. A round played across midnight, or a summary reopened the next day → each answer in its own day, the achievement still shown, the bar labelled by date instead of "Hôm nay" (Tasks 1, 3, 5).
3. Goal changed mid-day in either direction → no second announcement, no lost one, no points change (Tasks 1, 3).
4. `/me/daily` slow or failing → Home and the summary work as today, without the block, and "Chơi lại" is never delayed (Tasks 4, 5).
5. Another student signs in on the same device → never sees the first one's points (Task 4; `useMe` keys by user id).

---

### Task 1: Pure rules

**Files:** Create `apps/api/src/daily.ts`, `apps/api/src/daily.test.ts`. Modify `apps/api/src/progress-achievements.ts` only to export what is needed (e.g. a day-start helper).

**Interfaces — produces (no database access in this file):**
```ts
export const GOALS = [10, 20, 30] as const;
export const DEFAULT_GOAL = 10;
export const QUEST_POINTS = 30;
export type QuestCode = 'review5' | 'correct15' | 'twoGames' | 'goodRound' | 'hs3';
export interface DailyRow { sessionId: string; questionId: string; mode: string; isReview: boolean;
  attemptNumber: number; correct: boolean; skipped: boolean; selfRated: boolean; speedPoints: number; at: string }
export interface MarkRow { day: string; code: string; doneAt: string | null; sessionId: string | null; points: number }
export function rowPoints(r: Pick<DailyRow, 'correct' | 'skipped' | 'selfRated' | 'speedPoints'>): number;
export interface LevelView { name: string; from: number; next: { name: string; from: number } | null }
export function levelOf(points: number): LevelView;
export function planQuests(day: string, has: { due: number; hsCases: number; imageSpecies: number }): QuestCode[];
export function questProgress(code: QuestCode, today: DailyRow[]): { done: number; target: number }; // done capped at target
export function roundView(sessionId: string, rows: DailyRow[], marks: MarkRow[]): {
  points: number; goalReached: boolean; quests: { code: QuestCode; points: number }[];
  levelUp: string | null; day: string } | null; // null when the session has no rows
export function lastDays(rows: DailyRow[], now: number, n?: number): { day: string; answered: number }[]; // oldest first, 7
```

Quest rules (all over the rows of one day, skipped rows never count):

| Code | Label | Target | Counts |
|---|---|---|---|
| `review5` | Ôn tập 5 câu | 5 | distinct `questionId` with `isReview && attemptNumber === 1` |
| `correct15` | Trả lời đúng 15 câu | 15 | correct, not self-rated |
| `twoGames` | Chơi 2 kiểu bài khác nhau | 2 | modes with ≥ 3 rows, `isReview` rows excluded |
| `goodRound` | Đúng 8 câu trong một lượt | 8 | best session's correct, not self-rated |
| `hs3` | Làm 3 hồ sơ HS | 3 | distinct `questionId` of HS questions, in HS rounds and reviews (add `skill` to `DailyRow` if needed) |

`planQuests`: slot 1 is `review5` when `due >= 5`, else `correct15`. Slots 2–3 are two consecutive entries (cyclic, starting at the day number modulo length) of `['twoGames', 'goodRound', 'hs3']` after dropping `hs3` when `hsCases < 3` and `goodRound` when `imageSpecies < 8`; a list of one gives one; empty gives none. No duplicates.

`roundView`: `after` = points of all rows and done marks up to the session's last row (inclusive); `before` = `after` minus what this session's rows and marks gave; `levelUp` is the new level's name when it differs. `goalReached` = a done `goal` mark with this `sessionId`, on any day. `day` = day of the session's last non-skipped row (last row when all are skipped).

- [ ] **Step 1: Write failing tests** in `daily.test.ts`: `rowPoints` for each kind (skipped 0, self-rated wrong 5, correct with speed 7 → 17, wrong 0); `levelOf` at 0, 499, 500, 1999, 2000, 15000 (next null) and above; `planQuests` for due 4/5, consecutive days differ in slots 2–3, `hsCases` 2 drops `hs3`, both dropped leaves one entry, never a duplicate over 30 days; each quest at target−1 and target, `review5` ignoring a retry (`attemptNumber 2`) and counting a 5-pair match once, `twoGames` not counting a review as a game; `roundView` with before 1 880, round 139, quest 30 → points 139, levelUp `Thủy thủ trưởng`; two interleaved sessions credit only their own; a round across midnight whose goal mark is on the first day → `goalReached` true, `day` the second; `lastDays` at 23:59 and 00:01 Vietnam time.
- [ ] **Step 2:** Run `npm run test --workspace @seafoodeck/api` → the new tests FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Tests, `npm run typecheck`, `npm run lint` pass.
- [ ] **Step 5:** Commit `feat(api): rules for points, levels, daily goal and quests`.

### Task 2: Store speed points and award marks

**Files:** Modify `apps/api/prisma/schema.prisma`, create `apps/api/prisma/migrations/202612250001_daily_goal/migration.sql`; modify `progress-record.ts`, `learning.ts`, `progress.service.ts`, `learning-harness.ts`; tests in `progress-record.test.ts` and a new `daily-record.test.ts`.

**Interfaces:**
- Consumes Task 1.
- Produces: `LearningAttempt.speedPoints Int @default(0)`; `User.dailyGoal Int @default(10)`; model `DailyMark { userId, day String, code String, doneAt DateTime?, sessionId String?, points Int @default(0) }`, `@@id([userId, day, code])`, cascade on user delete. Codes: the quest codes and `goal`. Quest rows are created with `points 0`, `doneAt null`; `points` becomes 30 when done.
- `ProgressService.questPlan(actor, now): Promise<QuestCode[]>`: the plan for the actor's current release (due count, HS cases, species usable in Đoán hình: use the same eligibility as the image round builder, not a new rule).
- `updateDailyMarks(tx, { userId, sessionId, at, plan }): Promise<void>` in `progress-record.ts`, called in the answer transaction right after `recordAttempt`.

Rules: `buildLogRows` copies `result.points?.speed` to `speedPoints` for correct rows. Before the transaction, read whether the day has quest marks; only when it has none compute `questPlan` (it is expensive and must see the due items before this answer). In the transaction: if the day still has no quest marks and this answer logged a row, insert the plan with `skipDuplicates`; then load the day's rows, set `doneAt`, `sessionId`, `points 30` on each open quest whose progress reached its target, and create the `goal` mark (points 0) when the day's answered count is at least the user's `dailyGoal` and no goal mark exists. Skipped answers never fix the plan. The day is that of the answer (`ctx.at`). `rebuildProgress` leaves `speedPoints` and `DailyMark` alone.

- [ ] **Step 1: Write failing tests:** speed stored for a quick correct answer and 0 for wrong, timeout, match, HS; the plan is stored at the first non-skipped answer and kept when due items change later; a skip stores no plan; quest done once and with the session that did it; the same key sent twice, and a P2002 retry, award once; goal mark at the 10th answered row, not repeated after the goal is raised to 20, and created by the next answer after it is lowered below the count; a trial learner writes nothing; review schedule rows identical with and without marks.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Write schema and migration SQL (`npx prisma generate` as the repo does it), implement, extend the harness with `dailyMark`, `user`, and a readable `learningAttempt`.
- [ ] **Step 4:** Verify the migration against a real Postgres: a throwaway `postgres:17-alpine` container of your own on a free port, apply all migrations with `prisma migrate deploy`, then `prisma migrate diff --exit-code` between the database and the schema shows no difference (the hand-written `User_username_lower_key` index is a known exception); stop and remove your container. Never touch the running `seafoodeck-*` containers.
- [ ] **Step 5:** API tests, typecheck, lint pass. Commit `feat(api): store speed points and award the daily goal and quests`.

### Task 3: Endpoints

**Files:** Modify `me.controller.ts`, `progress.service.ts`, `contract.ts`, `docs/api/openapi.json` (`npm run contract:generate`), role/access tests (`me-access.test.ts`, `role-matrix.test.ts`), `progress-service.test.ts` or a new `daily-endpoint.test.ts`.

**Interfaces — produces:** `GET /me/daily?session=<uuid>` (session optional), student accounts only, read-only (writes nothing):
```ts
interface MeDaily {
  goal: 10 | 20 | 30;
  answeredToday: number;
  points: number;                       // lifetime total, quests included
  level: { name: string; from: number; next: { name: string; from: number } | null };
  days: { day: string; answered: number }[];   // 7, oldest first, last is today
  quests: { code: string; label: string; done: number; target: number; points: number; completed: boolean }[];
  round?: null | {                      // only when `session` was asked; null when unknown or not the caller's
    points: number; goalReached: boolean; quests: { code: string; label: string; points: number }[];
    levelUp: string | null; day: string; isToday: boolean; answered: number; goal: number };
}
```
`quests` are the stored marks of today, or the provisional `questPlan` when none are stored. A completed quest stays completed. `round.answered` counts the whole day `round.day`. `PATCH /me` accepts optional `dailyGoal` (10, 20 or 30, else 400) independently of `displayName`; `GET /me` and `PATCH /me` return `dailyGoal`. A non-student sending `dailyGoal` gets 400.

- [ ] **Step 1: Write failing tests:** shape for a brand-new student (0, `Tập sự`, 7 zero days, provisional quests); totals equal rows + marks; another student's session id → `round: null`; trial, manager and admin refused as on the other `/me` progress routes; the GET performs no write; goal validation (10/20/30 ok; 15, "20", null refused; `displayName` untouched when only `dailyGoal` is sent, and the reverse); a round finished yesterday → `isToday` false.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** tests, typecheck, lint, contract in sync. **Step 5:** Commit `feat(api): GET /me/daily and a settable daily goal`.

### Task 4: Home block and goal setting

**Files:** Create `apps/web/src/learner/daily/{Today.tsx,QuestList.tsx,GoalBar.tsx,daily.css,Today.test.tsx}`; modify `Home.tsx`, `home.css`, `Account.tsx`, `account.css`, `pilot/api.ts` (types `MeDaily`, `MeAccount.dailyGoal`), `pilot/PilotApp.tsx` (`refreshProgress` also refreshes `/me/daily`), their tests.

**Interfaces — produces:** `GoalBar({ answered, goal, label }: { answered: number; goal: number; label: string })`, used again by Task 5. `useMe<MeDaily>('/me/daily', userId)`.

`Today` replaces the `home-streak` line for students:
- Line 1: the streak exactly as today (`Flame`, "Chuỗi N ngày", "Hôm nay đã học" / "Hôm nay chưa học", "Học hôm nay để bắt đầu chuỗi ngày"), and `{level} · {points} điểm`.
- Goal bar labelled `Hôm nay`, text `7/10 câu`; over the goal `14/10 câu` with a full bar. Below it: nothing answered `Học 10 câu hôm nay`; in progress `Còn 3 câu là đạt mục tiêu`; reached `Đã đạt mục tiêu hôm nay` with a check icon.
- A closed `<details>`: `Thưởng thêm hôm nay` and `1/3`; each row: label, `3/5` and `+30`, or a check icon with `Xong` and `+30`. Hidden when there are no quests.
- Streak and daily data load separately; either one missing hides only its part.

Account (students only): radio group `Mục tiêu mỗi ngày` with `10 câu`, `20 câu`, `30 câu`, saved on change through `PATCH /me`; status `Đã lưu mục tiêu.`; on failure the previous choice comes back with the existing error note. After saving, `/me/daily` is refreshed.

- [ ] **Step 1: Write failing tests** for each text state above, details closed by default, hidden parts on error, no `/me/daily` request for a trial learner, no data of the previous user after switching, goal saving and its failure, Account without the goal for a manager.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** Screenshots with a mocked API at 390×844 and 1280×800 (block closed and open, 0/10, 7/10, 14/10); the main "Thả lưới" button stays visible without scrolling at 390×844 as before. Web tests, Studio tests, typecheck, lint, format:check, build:web, check:bundle. **Step 5:** Commit `feat(web): today block with goal, level and bonus quests`.

### Task 5: Summary block, Progress, labels, docs

**Files:** Create `apps/web/src/learner/daily/{RoundGain.tsx,LevelCard.tsx,WeekBars.tsx}` with tests; modify `HaulSummary.tsx`, `Study.tsx`, `quick/QuickStudy.tsx`, `Progress.tsx`, CSS; label changes in `HaulSummary.tsx`, `Progress.tsx`, their tests, `apps/studio/src/screens/ManagerLearnerDetail.test.tsx`, `apps/web/e2e/pilot.spec.ts`; `README.md`, `docs/DEPLOY_PILOT.md`.

`RoundGain` (students, every mode, after `saving` is over; fetches `/me/daily?session=<game.id>` once, and does not block or delay anything):
- `+139 điểm · tổng 2.049`; when the round earned 0: `Tổng 2.049 điểm`.
- `GoalBar` labelled `Hôm nay`, or `Ngày 25/12` when `isToday` is false.
- Only when true: `Đạt mục tiêu hôm nay` (`Đạt mục tiêu ngày 25/12` when not today); one line per quest `{label}` `+30`; `Lên cấp {name}` with a short effect. Each with an icon.
- It sits directly under the session figures, above the actions; "Chơi lại" must stay reachable at 390×844 without scrolling further than one short swipe. No layout jump that moves a button under the finger: reserve the space while loading, and collapse it only on failure. Announced politely to screen readers once.
- The large quick-round score stays the round's own points.

Progress (not `readOnly`): `LevelCard` (level name, total, bar to the next level, `còn 760 điểm`; at the top level only the total) and `WeekBars` titled `7 ngày gần nhất` (bars with day label, count as text; accessible as a list `T5 25/12: 12 câu`). Neither is rendered nor requested in `readOnly`.

Labels: `Câu đã trả lời` → `Câu được chấm` in the summary figures and Progress figures.

- [ ] **Step 1: Write failing tests** for every line above, reload of a summary, failure hides the block and keeps "Chơi lại", no request for a trial learner, `readOnly` renders and requests neither part, reduced motion.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** Extend `pilot.spec.ts`: a student finishes a round, sees the gain, Home shows the same total and count after returning; a trial learner sees none. README: points, levels, goal, quests, what counts. DEPLOY_PILOT: this release needs `migrate` before the API, rollback of images only. Screenshots at 390×844 and 1280×800 of the summary (quick with everything achieved, flashcard round, 0-point round) and Progress. **Step 5:** Full `npm test`, typecheck, lint, format:check, build:web, build:studio, check:bundle. Commit `feat(web): show what a round earned, level and last seven days`.
