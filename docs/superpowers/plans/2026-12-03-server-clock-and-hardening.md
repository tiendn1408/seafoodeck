# Server clock, session log and hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Server-owned timer for the timed image mode, a durable per-session log visible to managers, and the hardening fixes from the 2026-12-03 reviews.

**Architecture:** Additive Prisma migration (`Question.shownAt`, `GameSession.timeBudgetMs`, table `SessionLog`). `Learning` computes used time from `shownAt` and attempt times and forces timeouts server-side; web adopts server remaining time. `SessionLog` is updated in the attempt transaction for students. Studio shows it on the learner detail.

**Tech Stack:** NestJS 12, Prisma 7, PostgreSQL, React 19, Caddy, vitest, Playwright for real-browser checks (controller runs those).

**Spec:** docs/superpowers/specs/2026-12-03-server-clock-and-hardening-design.md

## Global Constraints

- Budget = 15 s x number of questions; dung sai 2000 ms on submit; reject client timeout when server remaining > 3000 ms (HTTP 409 body includes `remainingMs`).
- The clock never pauses for hidden/locked pages. Time spent on feedback screens and image load is not counted (counted only between `shownAt` and submit).
- Timed-out answers: result has `timedOut: true`; learning log rows behave like skipped (no ReviewProgress update, excluded from the class report); summary text stays "Hết giờ, tính là chưa chính xác."
- Questions without `shownAt` are never charged time (old web compatibility); a client timeout is accepted for any question (shown or never shown) once server remaining is <= 3000 ms, so a session can never get stuck on never-shown questions (lost `shown`, client clock ending slightly early).
- `SessionLog` has no foreign key to `GameSession` (must survive session deletion); FK to `User` with cascade delete. `userAgent` max 200 chars. Only students (`actor.role === 'student'`) are logged.
- Status rules: `completed`/`timeout` when `endedAt` set; else `active` if lastActivityAt within 30 min, else `abandoned`.
- All API changes additive; `docs/api/openapi.json` regenerated; one additive migration named `202612030001_session_clock`.
- Vietnamese UI copy; no emoji; icons from `lucide-react`; tokens for colours; works at 320 px.
- Auth cookie/session semantics: sliding expiry extends only when less than half the TTL remains; absolute cap 7 days from creation.
- CSP must not break either app: verify in a real browser on both hosts (controller does this; implementer only edits config and runs the existing tests/lint).

## Review Focus

- Answer arrives 1 s after the deadline (normal) vs 3 s after (forced timeout); client says timeout while 40 s remain (409, no grade).
- Double submit and retry with the same key after a forced timeout return the stored result.
- Session where the learner never calls `shown` (old web) is not penalised; clock for question n never counts feedback time.
- Reload mid-session returns server `remainingMs`; two tabs on one session do not double-charge.
- SessionLog survives deletion of the AuthSession/GameSession and shows Bỏ dở after 30 min idle; trial/staff sessions write no log; student with no sessions shows an empty state.
- `/auth/me` without cookie flood is limited per IP and legitimate first load still works.

### Task 1: Migration and server clock

**Files:** `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/202612030001_session_clock/migration.sql`, `apps/api/src/learning.ts` (+ new `apps/api/src/session-clock.ts` pure helpers), `controllers.ts`/`contract.ts` (routes + DTOs), `docs/api/openapi.json`, tests.
**Interfaces:** Produces `POST /learning/sessions` accepts optional `timed: boolean` (honoured only for `mode === 'image'`; sets `GameSession.timeBudgetMs = 15000 x image question count`); `POST /learning/sessions/:id/questions/:qid/shown` -> `{ budgetMs: number; usedMs: number; remainingMs: number }` (first call sets `Question.shownAt`, later calls are no-ops and return the current clock); session view gains `clock?: { budgetMs; usedMs; remainingMs }` when timed. Pure helpers in `session-clock.ts`: `usedMs(rows, now)`, `verdict(clock, kind: 'answer'|'timeout')` returning `'normal'|'forceTimeout'|'rejectTimeout'`.

- [ ] Tests for the helpers (grace boundaries 2000/3000 ms, never-shown question, unanswered open question) and for `Learning` (forced timeout on late answer, 409 with `remainingMs` on early client timeout, idempotent retry, old-web path with no `shown`).
- [ ] Implement migration + helpers + wiring; timed-out rows are logged as skipped; result carries `timedOut: true`.
- [ ] Update every existing test touching the old timeout path; `npm test -w apps/api`, lint, openapi regenerate. Commit.

### Task 2: SessionLog and manager endpoint

**Files:** `schema.prisma` + same migration file (append table `SessionLog`: `id` = session id, `userId`, `mode`, `startedAt`, `lastActivityAt`, `endedAt?`, `endReason?`, `userAgent`, `timed`, `budgetMs?`, `questionCount`, `answeredCount`, `timedOutCount`; index `(userId, startedAt)`), `learning.ts`, `manager.controller.ts`, `contract.ts`, `openapi.json`, tests.
**Interfaces:** Produces `GET /manager/learners/:id/sessions` (roles manager/admin, same access rules as sibling `learners/:id/*`) -> `{ sessions: { id, mode, startedAt, lastActivityAt, endedAt, endReason, status: 'completed'|'timeout'|'active'|'abandoned', answered, total, timedOut, timed, device }[] }` newest first, max 20. `device` is a short label derived from User-Agent (e.g. `Safari · iPhone`), unknown -> `Không rõ`.

- [ ] Tests: row created at `start` (UA from request header), updated inside the attempt transaction, ended `completed` when all answered and `timeout` when forced; survives deleting the GameSession; non-student writes nothing; status derivation with injected `now`; role matrix (editor/learner forbidden); UA parsing table.
- [ ] Implement; `npm test -w apps/api`, lint, openapi. Commit.

### Task 3: Learner web uses the server clock

**Files:** `apps/web/src/learner/study/sessionTimer.ts`, `Study.tsx`, `QuestionView.tsx`, `apps/web/src/pilot/api.ts`, tests.
**Interfaces:** Consumes Task 1. Client sends `timed` when starting an image session; after each image finishes loading and the question is visible, `POST .../shown` (once per question, retried quietly on failure) and adopts `remainingMs` as the displayed clock (local interpolation between server syncs; resync on reload from session view `clock`); no more local-storage authority for remaining time; hidden/locked page never pauses the displayed clock. On local expiry the client submits as today but handles 409 `remainingMs` by resyncing and continuing.

- [ ] Tests: displays server remaining after reload; 409 resync; no pause on `visibilitychange`; `shown` sent once per question; offline `shown` failure does not block answering.
- [ ] `npm test -w apps/web`, lint, tsc, build, check:bundle. Commit.

### Task 4: Studio "Phiên gần đây"

**Files:** `apps/studio/src/screens/ManagerLearnerDetail.tsx` (+ new `SessionLogTable.tsx`, css), `apps/studio/src/api.ts`, tests.
**Interfaces:** Consumes Task 2. Table columns: Chế độ, Bắt đầu, Hoạt động cuối, Kết thúc, Thời lượng, Trạng thái (Hoàn thành / Hết giờ / Đang học / Bỏ dở), Câu (answered/total, "n hết giờ" when > 0), Thiết bị. Times in Vietnam time. Empty state "Chưa có phiên nào." Error shows a retry note without blocking the page. Scrolls inside its frame at 320 px.

- [ ] Tests for rendering each status, empty and error states; `npm test -w apps/studio`, lint, build, check:bundle. Commit.

### Task 5: API and web hardening

**Files:** `apps/api/src/security.ts`/`auth.controller.ts`, `main.ts`, new `apps/api/src/session-cleanup.ts` (or existing `maintenance.ts`), `apps/web/src/learner/study/QuestionView.tsx` (+tests).

- [ ] Sliding auth expiry per Global Constraints; tests for extend-on-use, no extend when more than half remains, absolute 7-day cap.
- [ ] `GET /auth/me` without a valid cookie: per-IP limit (reuse the existing limiter pattern; 30 requests/min/IP; 429 generic message) and a first load still works; tests.
- [ ] Hourly in-process cleanup of expired `AuthSession`/`GameSession` started from `main.ts` (interval `.unref()`, disabled when `SESSION_CLEANUP=off`); reuse `maintenance.ts` logic; test with fake timers.
- [ ] JSON body limit 100 kB by default, larger only where `/admin/import*` needs it (check what those routes accept); test.
- [ ] Learner manual submit: on 409 "Cùng key nhưng khác payload" re-read the session and show the stored result (same recovery as the timer close-out); test.
- [ ] Run API and web suites, lint. Commit.

### Task 6: Edge headers, cron and backup safety

**Files:** `deploy/Caddyfile` (and `deploy/edge/*` if split), `docs/DEPLOY_PILOT.md`, `docs/DEPLOY_STUDIO_HOST.md`, `docs/DEPLOY_RELEASE_20261130.md`, `scripts/backup-pilot-daily.sh` and test, `scripts/backup-pilot.sh` if needed.

- [ ] Caddy: `Strict-Transport-Security: max-age=31536000` on both hosts (not includeSubDomains/preload); CSP `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: <learner origin>; media-src 'self' blob: <learner origin>; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'` (Studio's img/media must include the learner origin; confirm against the code that signed media URLs point at the learner host; keep anything the apps actually need, e.g. fonts); `request_body max_size 2MB` except the Studio import/upload paths; nothing else changes. Validate with `caddy validate` (docker) and the existing edge tests.
- [ ] Cron line: `CRON_TZ=Asia/Ho_Chi_Minh` before the entry (and a note on checking `date`); same in the release note.
- [ ] `backup-pilot-daily.sh`: a second run in the same minute must not delete the first snapshot (exit early if the target folder exists, or add seconds); add a test.
- [ ] Release note: add the new migration, new deploy order, the new Góp ý/clock behaviour line, test-checklist wording "đồng hồ vẫn chạy khi khóa máy", and new known limits. Commit.
