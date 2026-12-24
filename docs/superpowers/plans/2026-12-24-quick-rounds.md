# Quick Rounds Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn Đoán hình, Dễ nhầm and Nghe into fast one-tap rounds with a 10 s clock per question and server-side points.

**Architecture:** The API marks questions of new `image`, `lookalike` and `listening` sessions as `quick`, judges each question's own clock from `shownAt`, and stores points in `Attempt.result`. The web renders sessions whose questions are all `quick` with a new component tree in `learner/study/quick/`; every other session keeps the existing `Study` / `QuestionView` untouched.

**Tech Stack:** NestJS + Prisma (node:test), React 19 + Vite (vitest), plain CSS with existing tokens.

**Spec:** docs/superpowers/specs/2026-12-24-quick-rounds-design.md

## Global Constraints

- No database migration, no new dependency, no new content.
- Up to 10 questions, at least 3; no repeated question in a round. 4 options, 3 when data is short; below 3 the existing errors stay.
- 10 000 ms per question; 2 000 ms grace; a client timeout is refused (409 with `remainingMs`) while more than 3 000 ms remain.
- Points: correct = base 10 + speed `floor(remainingMs / 1000)` clamped to 0–9. Wrong, timed out, skipped = 0/0. Points never touch review schedule, mastery, streak or badges.
- Secondary names never appear in the session view before the question has a non-skipped result.
- Timeouts keep creating no review schedule (existing rule).
- Flashcard, match, HS, full and review sessions behave as today. Sessions created before the deploy (no `quick` marker) keep the pooled clock and the old screen.
- UI copy is Vietnamese, exact strings as given in the tasks. Colour is always paired with an icon or text. `prefers-reduced-motion: reduce` removes slide/pop animation but not the waiting times.
- Must fit 390 × 844: photo, 4 options and clock visible together without scrolling; the feedback sheet must not cover the correct option.
- Code comments in English, matching the density of the surrounding file. Do not commit `node_modules`.
- Run commands with `export PATH=~/.nvm/versions/node/v24.24.0/bin:$PATH`.

## Review Focus

1. A double tap, or a tap racing the clock's expiry → exactly one answer is sent, and the screen shows the stored one (Task 4).
2. Reload mid-question, on the retry phase, or on the summary → never a blank "Mở lượt mới" screen, never a lost score (Tasks 3, 5).
3. The network drops while submitting → the chosen option is kept and can be resent with the same key; the round does not advance (Task 4).
4. Photo or voice never becomes ready → the clock never starts and the learner can still answer or skip (Tasks 2, 4).
5. Leaving the screen while an auto-advance timer or autoplay is pending → nothing fires after unmount (Tasks 3, 4).

---

### Task 1: API builds quick rounds

**Files:**
- Modify: `apps/api/src/learning.ts`, `apps/api/src/lookalike.ts`, `apps/api/src/contract.ts`, `docs/api/openapi.json` (via `npm run contract:generate`)
- Test: `apps/api/src/lookalike.test.ts`, `apps/api/src/lookalike-mode.test.ts`, new `apps/api/src/quick-round.test.ts`

**Interfaces:**
- Produces: `QUICK_ROUND_MAX = 10`, `OPTION_COUNT = 4`, `QUICK_LIMIT_MS = 10_000` (exported; the last from `session-clock.ts`).
- Produces on `PrivateQuestion`: `quick?: { limitMs: number | null }` (null = untimed round) and `optionNames?: Record<string /* option id */, { vi?: string; en?: string; ja?: string }>`.
- Produces in the session view per question: `quick?: { limitMs: number | null; remainingMs: number | null }`. `remainingMs` is null when untimed, else `limitMs` until shown, then what the server clock leaves (0 at least).
- Produces: `lookalikeSiblings` tops up with family (or genus) mates when fewer than 3 curated siblings resolve, curated ones first in the returned array.

- [ ] **Step 1: Failing tests.** Cover, with these assertions:
  - `start(..., mode 'image')` on 12 photo species → 10 questions, all distinct `targetId`, 4 options each, every question has `quick`.
  - 3 usable species → 3 questions with 3 options.
  - lookalike: target with 2 curated siblings and 4 family mates → 4 options, both curated siblings among them; a family of 3 → 3 options; a family of 2 → still not a target.
  - `listening` (voice and recording branches) → up to 10 questions, 4 options.
  - timed `image` / `lookalike` / `listening` → `quick.limitMs === 10000`, stored `timeBudgetMs === 10000 * n`, and the view has no top-level `clock`; untimed → `quick.limitMs === null`, `timeBudgetMs` null.
  - `mode: 'review'` (both `reviewTargets`/server-chosen and `reviewOf`) → no question has `quick`, even when copied from a quick session.
  - The serialized session view of an unanswered quick question contains none of its options' English/Japanese names (image, lookalike) or Vietnamese names (listening), and no `optionNames` key.
- [ ] **Step 2: Run** `npm test --workspace @seafoodeck/api`; expect the new tests to fail.
- [ ] **Step 3: Implement.** `build` gets a boolean telling it the session is a learner's own round: true from `start` unless review/reviewOf, false for the throwaway sessions of a review. Throwaway builds keep `ROUND_MAX` but also use 4 options. `optionNames`: en + ja for image/lookalike, vi for listening. `clock()` returns undefined for quick sessions. Lookalike options: target, then curated siblings (shuffled), then the other siblings (shuffled), distinct names, first 4, then shuffled for display.
- [ ] **Step 4: Run** the API tests, `npm run typecheck --workspace @seafoodeck/api`, `lint`, `format:check`; all pass. Existing tests that pinned 5 questions or 3 options for these modes are updated; tests for match (5 pairs), full (3) and HS (3) stay unchanged.
- [ ] **Step 5: Commit** `feat(api): build quick rounds of 10 with 4 options`.

### Task 2: API judges each question's clock and awards points

**Files:**
- Modify: `apps/api/src/session-clock.ts`, `apps/api/src/learning.ts`, `apps/api/src/session-log.ts`, `apps/api/src/contract.ts`, `docs/api/openapi.json`
- Test: `apps/api/src/session-clock.test.ts`, `apps/api/src/session-log.test.ts`, `apps/api/src/quick-round.test.ts`

**Interfaces:**
- Consumes: `quick`, `optionNames`, `QUICK_LIMIT_MS` from Task 1.
- Produces in `session-clock.ts`: `questionClock(limitMs: number, shownAt: Date | null, now: number): Clock` (never shown = nothing used) and `quickPoints(correct: boolean, clock: Clock | undefined, shown: boolean): { base: number; speed: number }`.
- Produces in the attempt result: `points: { base: number; speed: number }` on every quick answer, and `optionNames` on every non-skipped quick answer.
- Produces: `POST .../shown` on a timed quick session returns that question's own `{ budgetMs, usedMs, remainingMs }`; still 400 when untimed.
- Produces: `afterAnswer(log, { timedOut, at, quick? })` → a quick session always ends `completed`.

- [ ] **Step 1: Failing tests** (server time through `learning.now`):
  - shown at T, correct at T+2 400 ms → points `{ base: 10, speed: 7 }`; at T+1 ms → speed 9; at T+11 000 (in grace) → correct, speed 0; at T+12 001 → graded as timeout, `timedOut: true`, points 0/0.
  - wrong and skip → 0/0; skip has no `optionNames`; untimed correct → `{ 10, 0 }`.
  - never shown: correct long after start → normal, `{ 10, 0 }`; `{ timeout: true }` → accepted.
  - timeout at T+5 000 → 409 with `remainingMs` 5000; at T+7 500 → accepted.
  - spending 60 s on feedback between questions does not affect the next question.
  - replaying the same key returns the same points.
  - last answer times out → SessionLog `endReason` 'completed', `timedOutCount` 1; a non-quick timed session still ends 'timeout'.
  - a timed-out quick answer creates no `ReviewProgress`; a wrong one does (existing behaviour, pinned here).
  - a stored session with `timeBudgetMs` 45 000 and no `quick` marker still uses the pooled clock.
- [ ] **Step 2: Run** the API tests; new ones fail.
- [ ] **Step 3: Implement.** Reuse `verdict` with the question's clock. A never-shown question skips both forced and refused timeouts.
- [ ] **Step 4: Run** tests, typecheck, lint, format:check, `npm run contract:generate`; all pass, `openapi.json` committed.
- [ ] **Step 5: Commit** `feat(api): per-question clock and points for quick rounds`.

### Task 3: Web groundwork

**Files:**
- Modify: `apps/web/src/pilot/api.ts`, `pilot/MachineVoice.tsx`, `pilot/Media.tsx` (`Pronunciation`), `pilot/PilotApp.tsx`, `learner/Home.tsx`
- Create: `apps/web/src/learner/sound/haptics.ts`
- Test: the matching `*.test.tsx` files, new `learner/sound/haptics.test.ts`

**Interfaces:**
- Produces in `api.ts`: `ApiQuestion.quick?: { limitMs: number | null; remainingMs: number | null }`; `Score.points?: { base: number; speed: number }`; `Score.optionNames?: Record<string, { vi?: string; en?: string; ja?: string }>`.
- Produces: `MachineVoice` and `Pronunciation` accept `autoPlay?: boolean` and `onStarted?: () => void`. `onStarted` fires when sound really starts (utterance `start`, resolved `audio.play()`), not on press. `autoPlay` tries once per mounted label/clip, waiting for the voice to be available; a refusal leaves the "Nghe" button and no error text.
- Produces: `buzz(kind: 'correct' | 'wrong'): void` in `haptics.ts`: `navigator.vibrate` 20 ms, or `[40, 40, 40]`, only when the sound setting is on and the API exists.

- [ ] **Step 1: Failing tests:**
  - `timed: true` is sent for `listening` as well when "Tính giờ" is on; not for match/flashcard/hs/review.
  - Students' tabs remember the opened session id like trial tabs. On a `#study` reload the remembered id is tried first; if that request fails with 403/404/410 the id is dropped and a student falls back to `/me/home` `activeSessionId`, without an error note. Logout clears it. A finished remembered session reopens.
  - `onStarted` / `autoPlay` behaviour above, including unmount before the voice starts → `onStarted` never fires; existing callers without the props are unchanged.
  - `buzz` off when sound is off or `vibrate` is missing.
  - Home cards: image, lookalike, listening show "Tối đa 10 câu"; notes become "Ảnh khác gốc. Có thể bỏ qua ảnh lỗi." and "Đáp án đều là loài họ hàng."; match is unchanged.
- [ ] **Step 2: Run** `npm test --workspace @seafoodeck/web`; new ones fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** web tests, typecheck, lint, format:check; all pass.
- [ ] **Step 5: Commit** `feat(web): groundwork for quick rounds`.

### Task 4: Quick question screen

**Files:**
- Create in `apps/web/src/learner/study/quick/`: `QuickStudy.tsx` (round flow), `QuickQuestion.tsx` (one question), `FeedbackSheet.tsx`, `useQuestionClock.ts`, `quickRound.ts` (pure helpers), `quick.css`, and tests
- Modify: `apps/web/src/learner/study/Study.tsx` (hand over), `study/ComboChip.tsx` + CSS

**Interfaces:**
- Consumes: Task 3 types, `autoPlay`, `onStarted`, `buzz`; existing `reportShown`, `adoptServerTime`, `useServerClock`, `timeoutKey`, `sessionCombo`, `playSfx`, `useTimerOn`, `useFeedbackOpen`, `setFeedbackContext`, `useSpeciesIndex`, `withResult`, `FloatRope`, `TimerBar`, `draftStorageKey`.
- Produces in `quickRound.ts`: `isQuickGame(game: Game): boolean` (non-empty and every question has `quick`), `totalPoints(questions: ApiQuestion[]): number`, `holdAfterTimeout(questions: ApiQuestion[], index: number): boolean` (this question and the one before both timed out).
- Produces: `QuickStudy` takes the same props as `Study` plus `onReplay: (kind: 'en' | 'ja' | 'scientific') => void`; `Study` renders it when `isQuickGame(game)`. Once every question has a result it renders the existing `Summary` (Task 5 changes that).
- `useQuestionClock(gameId, question, ready: boolean): { remainingMs: number | null; expired: boolean }`. Reports `shown` once when `ready` first becomes true, keeps the server's answer as truth, null while untimed. The server clock is per question, so its store must be keyed per question, not per game.

Constants: `CORRECT_MS = 1200`, `TIMEOUT_MS = 2500`, `TAP_GUARD_MS = 300`.

- [ ] **Step 1: Failing tests** (fake timers, mocked `api`):
  - One tap posts `{ optionId }` once with the question's stored idempotency key; a second tap or another option while busy sends nothing.
  - Correct → sheet "Chính xác!" with "+17"; next question after 1 200 ms, not at 1 199.
  - Wrong → sheet "Đáp án: <tên>", the explanation, a "Tiếp" button that has focus; no auto-advance after 60 s.
  - Expiry → posts `{ timeout: true }` with `timeoutKey`; sheet "Hết giờ" with the answer; auto-advance after 2 500 ms; on the second timeout in a row it waits for "Tiếp".
  - Expiry while an answer is in flight → no timeout is sent. Timeout refused with `remainingMs` → the clock continues from it and options stay open.
  - Failed submit → error note, option still marked, "Gửi lại" resends the same body and key; no advance. A final 409 reads the session back and shows the stored result.
  - Taps in the first 300 ms after an automatic advance are ignored; after a manual "Tiếp" they are too.
  - The clock starts only after the image loads, or after `onStarted` for listening; a broken image or missing voice → no `shown`, answering and "Bỏ qua" still work.
  - Listening: first question does not autoplay; later ones do; a reload mid-round does not autoplay the first one shown.
  - After answering, options show en · ja (`lang` attributes) or vi for listening; nothing after a skip. Skipped → sheet "Đã bỏ qua", advances after 1 200 ms.
  - Auto-advance pauses while "Góp ý" is open and is cancelled on unmount.
  - Header shows "Câu 4 / 10", the total "52 điểm", the clock with whole seconds; untimed shows no clock.
  - Combo: reaching 3 and 5 adds `data-burst` to the chip for that question; ×2 and ×4 do not.
  - Listening never renders the spoken text before the answer.
- [ ] **Step 2: Run** the web tests; new ones fail.
- [ ] **Step 3: Implement.** Layout at 390 × 844: header, clock, photo (cropped to the remaining height, never under 200 px), options in 2 columns (1 column when a name does not fit), "Bỏ qua" as a small text button of at least 44 px height. The sheet is fixed to the bottom above the tab bar with safe-area padding; the page scrolls so the correct option is above it. The sheet is `role="status"`. Reuse the existing tokens and the visual language in DESIGN.md if present; green/red tones as in `.study-feedback`. Play `playSfx` and `buzz` once per question.
- [ ] **Step 4: Run** web tests, typecheck, lint, format:check, `npm run build:web`, `npm run check:bundle`; all pass.
- [ ] **Step 5: Commit** `feat(web): one-tap quick question screen`.

### Task 5: Retry phase, summary, replay

**Files:**
- Create: `quick/RetryPhase.tsx`, `quick/QuickReview.tsx` (question-by-question list), tests
- Modify: `quick/QuickStudy.tsx`, `study/HaulSummary.tsx`, `study/summary.ts`, `pilot/PilotApp.tsx`, `README.md` (section on Đoán hình's clock)

**Interfaces:**
- Consumes: `QuickQuestion`, `FeedbackSheet`, `onReplay`, `totalPoints`.
- Produces in `quickRound.ts`: `missedQuestions(questions: ApiQuestion[]): ApiQuestion[]` (wrong or timed out, not skipped, not unavailable) and `replayKind(game: Game): 'en' | 'ja' | 'scientific'` (listening: suffix of `targetId` after `/listening/` in a result; otherwise 'en').
- `Summary` gets optional `quick?: { points: number; onReplay: () => void; review: ReactNode }`; without it the summary is unchanged.

- [ ] **Step 1: Failing tests:**
  - After the last question with misses: a phase headed "Làm lại câu sai" with "Còn N câu" and a "Xem tổng kết" button, no clock, no points.
  - It grades locally from `result.correctOption`: no request is sent and the game's results do not change. Options are shuffled. Wrong again → the question goes to the end of the queue; right → it leaves; empty queue → summary.
  - Listening questions in this phase still play.
  - No misses → straight to the summary. Mounting with every question already answered → summary, never the retry phase.
  - Summary: "<n> điểm", accuracy, best combo; list titled "Xem lại từng câu", misses first, each row expandable (`details`) with answer, explanation, and image credit with its link; correct answers have it too.
  - A species missed only by timeouts shows "Hết giờ · chưa lên lịch ôn"; the lede never promises "ôn lại vào ngày mai" for it. A wrong one keeps "Sổng lưới · ôn lại ngày mai".
  - Primary button "Chơi lại" starts a new session of the same mode and kind; "Ôn lỗi và câu bỏ qua" is absent for quick rounds and present otherwise.
- [ ] **Step 2: Run** the web tests; new ones fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run build:web`, `npm run check:bundle`; all pass.
- [ ] **Step 5: Commit** `feat(web): retry phase, scored summary and replay`.
