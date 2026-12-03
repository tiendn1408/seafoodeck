# Home streak and small fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Show the day streak and "studied today" on the learner home; ship three small fixes.

**Architecture:** Add `studiedToday` to the existing `achievements.streak` of `GET /me/progress` (pure function `streakDays`); Home reads `/me/progress` via the existing `useMe` store and renders one line with a lucide icon.

**Tech Stack:** NestJS 12, React 19, lucide-react, vitest.

**Spec:** docs/superpowers/specs/2026-12-03-home-streak-and-small-fixes-design.md

## Global Constraints

- No emoji anywhere; icon is `Flame` from `lucide-react`.
- Vietnamese UI copy exactly: `Chuỗi N ngày`, `Hôm nay đã học`, `Hôm nay chưa học`, `Học hôm nay để bắt đầu chuỗi ngày`.
- API change is additive only; `docs/api/openapi.json` regenerated the repo's usual way; no migration.
- "Today" is Vietnam time (`dayKey`, `VN_OFFSET_MS` in `apps/api/src/progress-achievements.ts`).
- Not shown for trial (invite-code) learners; a failed `/me/progress` load hides the line and never blocks Home.
- Colours via existing tokens; works at 320 px and in dark mode.

## Review Focus

- Last activity yesterday (current>0) but nothing today: studiedToday false, chuỗi still N.
- Only skipped rows today: studiedToday false.
- Activity at 23:30 and 00:30 Vietnam time fall on different days regardless of server TZ.
- Trial learner, and slow/failed progress request: Home unchanged.

### Task 1: API `studiedToday`

**Files:** `apps/api/src/progress-achievements.ts`, its test, `apps/api/src/contract.ts` (`StreakResponse`), `docs/api/openapi.json`, role-matrix/contract tests if they snapshot the shape.
**Interfaces:** Produces `streakDays(rows, now): { current: number; longest: number; studiedToday: boolean }`; `StreakResponse.studiedToday: boolean`.

- [ ] Failing tests for streakDays: studiedToday true when a non-skipped row falls on today (VN), false for yesterday-only (current still N), false for skipped-only today, 23:30 vs 00:30 VN boundary with a non-VN `now`.
- [ ] Implement; update contract and openapi; run `npm test -w apps/api` and lint.
- [ ] Commit.

### Task 2: Home streak line

**Files:** `apps/web/src/learner/Home.tsx`, `home.css`, `Home.test.tsx`, `apps/web/src/pilot/api.ts` (type `MeProgress.achievements.streak.studiedToday`).
**Interfaces:** Consumes Task 1 field. Reuse the `useMe<MeProgress>('/me/progress', trial ? undefined : userId)` pattern from `Progress.tsx`.

- [ ] Tests: renders `Chuỗi 3 ngày` + `Hôm nay chưa học`; `Hôm nay đã học` when studiedToday; zero streak shows the invite text; hidden for trial; hidden on load error while the rest of Home renders; the icon has `aria-hidden`.
- [ ] Implement one compact line next to the stats strip (`Flame` size 17, tokens, wraps at 320 px).
- [ ] `npm test -w apps/web`, lint, tsc, `npm run build`, `npm run check:bundle`. Commit.

### Task 3: Small fixes

**Files:** `apps/studio/src/screens/FeedbackInbox.tsx` (+test), `apps/web/src/pilot/speechVoice.ts` (+test), `docs/DEPLOY_RELEASE_20261130.md`.

- [ ] Inbox: the "Đã xem" status on a row gets a visually hidden/aria label that says "Đã xem" (not only a tick/style); test it.
- [ ] `START_WATCHDOG_MS` 3000 -> 6000; update the two tests that assert 3000/2999 ms.
- [ ] Deploy note section 8: delete the bullet saying the Góp ý dialog does not pause the clock (it does: `Study.tsx` `running` includes `!feedbackOpen`).
- [ ] Run studio/web tests, lint, prettier. Commit.
