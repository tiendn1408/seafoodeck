# Mobile UI polish and Lookalike readiness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The home screen enables "Dễ nhầm" only when the API can really start it, and the phone layout stops overlapping (mode thumbnails, skip link, image-question header, photo credit).

**Architecture:** One shared API function `lookalikeChoices` decides lookalike eligibility for both `GET /catalog/overview` (new field `lookalikeAvailable`) and session start. The web home reads the new field. The UI fixes are CSS plus one small markup-free change, pinned by CSS-text tests in the existing style.

**Tech Stack:** NestJS 12 + Prisma 7 (node:test), React + Vitest (apps/web), plain CSS.

**Spec:** `docs/superpowers/specs/2026-12-09-mobile-ui-polish-lookalike-ready-design.md`

## Global Constraints

- All user-facing copy in Vietnamese; no emoji; icons only from `lucide-react`.
- Lookalike disabled copy, exactly: `Cần 3 loài có ảnh nhận diện, mỗi loài có 2 loài cùng họ.`
- `lookalikeAvailable` is computed by the same function the session start uses; never a second copy of the rules.
- Never run prettier on `apps/api/src/progress-review.vectors.json`.
- `docs/api/openapi.json` must list the new field (hand-edit is fine; keep the file's existing formatting).
- Phone breakpoint is `max-width: 899px`; short phone is `max-height: 720px` (same values as the existing flashcard rules in `study.css`).
- No change to colours, fonts, overall layout or other copy.

## Review Focus

- A release with enough identification photos but no family-mates: home shows Đoán hình enabled and Dễ nhầm disabled with the copy above (Task 2 test).
- A family-mate without a photo still counts as a distractor, so three photographed mates plus one unphotographed one give `lookalikeAvailable: true` (Task 1 test).
- AI images, revoked images and two crops of the same original (`originalImageId`) never count toward the three; a public release counts only `approved` images (Task 1 test).
- An older API that omits `lookalikeAvailable` must not disable Dễ nhầm on its own (Task 2 test).
- The skip link must never be visible without keyboard focus, including mid-page on a scrolled screen (Task 3 CSS test plus browser check by the controller).

---

### Task 1: API `lookalikeChoices` shared by overview and session start

**Files:**
- Modify: `apps/api/src/lookalike.ts` (add `lookalikeChoices`)
- Modify: `apps/api/src/learning.ts:640-660` (use it)
- Modify: `apps/api/src/catalog.ts:360-381` (`overview`: include `item: { select: { externalId: true } }`, return `lookalikeAvailable`)
- Modify: `apps/api/src/contract.ts:60-68` (`CatalogOverviewResponse.lookalikeAvailable`)
- Modify: `docs/api/openapi.json` (`CatalogOverviewResponse`: property and `required`)
- Test: `apps/api/src/lookalike.test.ts`, `apps/api/src/rules.test.ts` (or the file that already tests `catalog.overview`)

**Interfaces:**
- Produces: `export function lookalikeChoices<T extends LookalikeRow & { media: { asset: ImageAsset & { metadata: unknown; hash: string } }[] }>(candidates: T[], pool: readonly T[], internal: boolean): { r: T; asset: T['media'][number]['asset'] }[]` — `imageQuizChoices(candidates.filter(r => r.media.some(m => usableImage(m.asset, internal)) && hasLookalikes(r, pool)), internal)`. Export `ImageAsset` from `quiz-media.ts` if needed.
- Produces: overview response field `lookalikeAvailable: boolean` = `lookalikeChoices(rows, rows, release.internal).length === 3`.

- [ ] **Step 1: Write failing tests in `lookalike.test.ts`**
  - `lookalikeChoices: three photographed family-mates give three choices` → length 3.
  - `lookalikeChoices: photos but no family-mates give none` → three photographed rows in three different families → length 0.
  - `lookalikeChoices: an unphotographed mate still counts as a distractor` → family X with rows A, B, C photographed and D without photo; candidates = all four → length 3; and family X with only A, B photographed plus C, D unphotographed → length 2 (fewer than 3).
  - `lookalikeChoices: AI, revoked and same-original images do not count` → same family of three where one image has `aiGenerated: true` → length 2; one with `revokedAt` set → 2; two sharing `metadata.originalImageId` → 2.
  - `lookalikeChoices: public counts only approved images` → one image `status: 'pending'`: `internal=false` → 2, `internal=true` → 3.
  - `lookalikeChoices: duplicate Vietnamese names and confusableWith keep current sibling rules` → one curated pair across families plus family top-up still yields the expected count (reuse the existing `row()` helper; add `media`).
- [ ] **Step 2: Run** `cd apps/api && npx tsx --test src/lookalike.test.ts` — Expected: FAIL (`lookalikeChoices` not exported).
- [ ] **Step 3: Implement `lookalikeChoices` in `lookalike.ts`; in `learning.ts` replace the lookalike filter (`withPhoto` set + `hasLookalikes` filter) with `lookalikeChoices(ordered, rows, release.internal)`; image mode keeps `imageQuizChoices(ordered, release.internal)`. Behaviour of session start must not change (existing `lookalike-mode.test.ts` stays green).**
- [ ] **Step 4: Overview.** Add `lookalikeAvailable` in `catalog.ts` `overview`, field in `contract.ts`, and in `openapi.json`. Add a test next to the existing overview tests: a release whose three photographed rows are in different families returns `imageQuizAvailable: true, lookalikeAvailable: false`; one with three photographed family-mates returns both `true`.
- [ ] **Step 5: Run** `cd apps/api && npm test` (or the repo's API test command) — Expected: all PASS; `npx tsc --noEmit -p .` clean.
- [ ] **Step 6: Commit** `feat(api): lookalikeAvailable in catalog overview, shared with session start`

### Task 2: Home uses `lookalikeAvailable`

**Files:**
- Modify: `apps/web/src/pilot/api.ts:30-36` (`lookalikeAvailable?: boolean`)
- Modify: `apps/web/src/learner/Home.tsx:465-472`
- Test: `apps/web/src/learner/Home.test.tsx`

**Interfaces:**
- Consumes: overview field `lookalikeAvailable` from Task 1.

- [ ] **Step 1: Write failing tests**
  - `enables Đoán hình but disables Dễ nhầm when no family-mates`: overview `{ imageQuizAvailable: true, lookalikeAvailable: false }` → the "Đoán hình" button is enabled; the "Dễ nhầm" button is disabled and contains `Cần 3 loài có ảnh nhận diện, mỗi loài có 2 loài cùng họ.` and `Chưa mở`.
  - `enables Dễ nhầm when the API says so`: `{ imageQuizAvailable: true, lookalikeAvailable: true }` → enabled; clicking calls `onStart('lookalike', …)`.
  - `older API without lookalikeAvailable keeps Dễ nhầm enabled`: field absent, `imageQuizAvailable: true` → enabled.
  - Existing test `keeps name practice available and disables modes whose content is missing` (`imageQuizAvailable: false`) stays as is: Dễ nhầm disabled with the image message.
- [ ] **Step 2: Run** `cd apps/web && npx vitest run src/learner/Home.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.** In the `unavailable` expression: image-quiz message when `imageQuizAvailable === false` for both modes (unchanged); otherwise for `lookalike` when `lookalikeAvailable === false` use the copy from Global Constraints.
- [ ] **Step 4: Run** the same command plus `npx tsc --noEmit -p .` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): Dễ nhầm disabled on home when the release has no family-mates`

### Task 3: Phone CSS fixes

**Files:**
- Modify: `apps/web/src/learner/shell.css:20-35` (skip link), plus `scroll-padding` on `html` for the phone tab-bar layout
- Modify: `apps/web/src/learner/home.css:592-597` (`.home-mode-port img`)
- Modify: `apps/web/src/learner/study/study.css` (image/lookalike phone rules)
- Test: `apps/web/src/learner/Home.test.tsx` (CSS-text tests, same style as the existing `read('home.css')` tests) and `apps/web/src/learner/study/Study.test.tsx` or a new `apps/web/src/learner/layout-css.test.ts`

**Interfaces:** none (CSS only). Study markup: `.study[data-type='image']`; check how lookalike questions are typed (`q.type` is `image` for both modes, so `data-type='image'` covers Dễ nhầm).

- [ ] **Step 1: Write failing CSS-text tests**
  - `.home-mode-port img` uses `object-fit: cover` (not `contain`).
  - `.shell-skip` is hidden when not focused by keyboard: the base rule hides it without relying only on `transform` (for example `clip-path: inset(50%)` or `visibility: hidden`/`opacity: 0` plus `pointer-events: none`), and the visible state is under `.shell-skip:focus-visible` (no `.shell-skip:focus {` rule left).
  - In `study.css`, inside `@media (max-width: 899px)`, `.study[data-type='image'] .study-frame` has `position: sticky`, a `top` that uses `var(--shell-header-h)`, a non-transparent `background`, and a `z-index`.
  - Inside `@media (max-width: 899px) and (max-height: 720px)`, `.study[data-type='image'] .study-rope` sets `--float-size: 32px` and the frame puts rope and tools on one row (same grid approach as the flashcard rule).
  - `.study[data-type='image'] .pilot-media-credit small` is `display: none` on phones, and `.study[data-type='image'] .pilot-media-credit p` clamps to 2 lines (`-webkit-line-clamp: 2`).
  - `shell.css` sets `scroll-padding-bottom` using `var(--shell-tab-h)` for the phone tab-bar layout.
- [ ] **Step 2: Run** `cd apps/web && npx vitest run src/learner` — Expected: new tests FAIL.
- [ ] **Step 3: Implement the CSS.** Sticky frame: background matches the study page (deep tone; reuse the existing study background variable), small vertical padding, full bleed is not required. Do not change desktop (`min-width: 900px`) rules or flashcard rules.
- [ ] **Step 4: Run** `cd apps/web && npx vitest run && npx tsc --noEmit -p .` — Expected: PASS.
- [ ] **Step 5: Commit** `fix(web): phone layout — mode thumbnails, skip link, sticky image-question header, compact photo credit`

Controller after Task 3: real-browser check on the local acceptance stack (Playwright, 390×664 and 375×812, `http://127.0.0.1:18089`): home thumbnails fill the circle; Đoán hình question scrolled to the answers still shows timer and progress; skip link invisible without Tab and visible after Tab; nothing hidden under the tab bar.
