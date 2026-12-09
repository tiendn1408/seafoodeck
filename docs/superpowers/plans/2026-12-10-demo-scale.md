# Game icons and longer rounds Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Practice cards show per-game icons instead of species photos; Đoán hình, Dễ nhầm, Ghép tên and Nghe sessions hold up to 5 questions (minimum still 3).

**Spec:** `docs/superpowers/specs/2026-12-10-demo-scale-design.md` (parts 1 and 2; part 3 is content prepared outside this plan).

## Global Constraints
- Up to 5 questions/pairs when data allows, at least 3; below 3 the existing error messages stay unchanged.
- Each image/lookalike question still has exactly 3 options. Timer stays 15 s per image question (`budgetFor` already counts questions).
- Flashcard (3 cards), HS (3 cases) and `full` mode unchanged. Review/retry sessions unchanged.
- `imageQuizAvailable` / `lookalikeAvailable` keep meaning "at least 3" (overview stays on the default limit 3).
- No change to section position, section title, the two pickers, colours of other elements, fonts.

## Review Focus
- Release with exactly 3 or 4 eligible photos: session must start with 3 or 4 questions, not fail.
- Đoán hình with 5 names but only 4 distinct original photos: 4 questions, each photo used once.
- Ghép tên with 5 pairs on a 375 px phone: all 10 tiles reachable, no horizontal overflow.
- Disabled cards (unavailable) still show their icon, dimmed as today.

---

### Task 1: API — rounds of up to 5

**Files:** `apps/api/src/quiz-media.ts`, `apps/api/src/lookalike.ts`, `apps/api/src/learning.ts`, tests next to them (`quiz-media.test.ts` if present, `lookalike.test.ts`, `lookalike-mode.test.ts`, the learning/session test that covers image and match modes).

**Interfaces:**
- `imageQuizChoices(rows, internal, limit = 3)` — stops when `limit` distinct names are matched to distinct originals.
- `lookalikeChoices(candidates, pool, internal, given?, limit = 3)` — passes `limit` through.
- `learning.ts`: `export const ROUND_MAX = 5; export const ROUND_MIN = 3;`

- [ ] Tests first: `imageQuizChoices` with 6 eligible rows and limit 5 returns 5 with distinct `originalImageId`; with 5 names but 4 distinct originals returns 4; default still returns 3. `lookalikeChoices` with limit 5 on a pool of 6 family-mates returns 5.
- [ ] Session tests: image and lookalike sessions on a 6-species fixture give 5 questions each with 3 options and `timeBudgetMs` 75000 when timed; on a 4-photo fixture give 4; on a 2-photo fixture still throw the existing message. `match` mode gives 5 pairs when 5 unambiguous names exist, 3 when only 3. `listening` gives up to 5. `full` mode match keeps 3 pairs.
- [ ] Implement: image/lookalike call with `ROUND_MAX`, fail when `< ROUND_MIN`; match `slice(0, mode === 'match' ? ROUND_MAX : 3)` with the minimum check against `ROUND_MIN`; listening `slice(0, ROUND_MAX)`, minimum `ROUND_MIN`. Options per question stay `slice(0, 3)`.
- [ ] `docs/api/openapi.json` / `contract.ts`: update any text that says a session has exactly 3 questions for these modes (none if absent).
- [ ] `cd apps/api && npm test`, `npx tsc --noEmit -p .`; commit `feat(api): image, lookalike, match and listening rounds of up to 5`.

### Task 2: Web — game icons and counts

**Files:** `apps/web/src/learner/Home.tsx`, `apps/web/src/learner/home.css`, `apps/web/src/learner/Home.test.tsx`; check `apps/web/src/learner/study/QuestionView.tsx` / `study.css` for the match layout.

- [ ] `modes` copy: match note `Ghép 3–5 cặp bằng chạm hoặc bàn phím.`, count `3–5 cặp`; image note `3–5 ảnh khác gốc. Có thể bỏ qua ảnh lỗi.`, count `3–5 câu`; lookalike note `3–5 ảnh, đáp án đều là loài họ hàng.`, count `3–5 câu`. Flashcard and HS unchanged.
- [ ] Card port always renders the mode's lucide `Icon` (size 30), never a species photo; remove `modePhoto`, `otherPhoto` and any now-unused code, the `.home-mode-port img` / `.pilot-media-placeholder` rules and the test that read them.
- [ ] Port colour per mode via a `data-mode` attribute on `.home-mode-port`: flashcard `--deep-accent` bg / `--deep-950` icon; match `--group-mollusc` / `--group-mollusc-ink`; image `--group-crustacean` / `--group-crustacean-ink`; lookalike `--group-fish` / `--group-fish-ink`; hs `--action` / `--action-ink`. Keep the existing ring shadow. Disabled cards keep today's dimming.
- [ ] Tests: no `img` inside any `.home-mode-port` even when overview items have photos; each port has its `data-mode`; the new copy strings; CSS-text test that each `data-mode` rule sets background and color from the tokens above.
- [ ] Match question with 5 pairs: if `QuestionView`/`study.css` assumes 3 rows (fixed grid rows, heights), make it size to the number of pairs; add a render test with 5 pairs.
- [ ] `cd apps/web && npx vitest run src/learner`, `npx tsc --noEmit -p .`; commit `feat(web): game icons on practice cards, 3–5 question copy`.
