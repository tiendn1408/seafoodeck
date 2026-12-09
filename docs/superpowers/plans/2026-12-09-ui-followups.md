# UI follow-ups (header height, lookalike index) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Close the two items left over from `2026-12-09-mobile-ui-polish-lookalike-ready` (whole-branch review minors 1 and 2).

**Spec:** `docs/superpowers/specs/2026-12-09-mobile-ui-polish-lookalike-ready-design.md` (items 1 and 5); the owner asked for these to be done now.

## Global Constraints
- No behaviour change in which species are lookalike siblings or which questions a session gets; existing tests `lookalike.test.ts`, `lookalike-mode.test.ts` stay green unchanged.
- No change to colours, fonts, copy; desktop unchanged.

### Task 1: Sticky frame follows the real header height

**Files:** `apps/web/src/learner/AppShell.tsx`, `apps/web/src/learner/study/study.css` (`shell.css` unchanged), tests (`AppShell` test file if present, `apps/web/src/learner/layout-css.test.ts`).

- [x] On phone layout, AppShell measures the rendered `.shell-header` height with a `ResizeObserver` (guard when `ResizeObserver` is undefined) and writes it as `--shell-header-live-h` (px, rounded up to an integer) on the `.shell` element and on `document.documentElement` (the `scroll-padding-top` rules sit on `html`, which does not inherit from `.shell`); removed on unmount and when switching to desktop.
- [x] `study.css`: the sticky image-question frame `top` and both `scroll-padding-top` rules use `var(--shell-header-live-h, calc(var(--shell-header-phone-h) + env(safe-area-inset-top, 0px)))` instead of the fixed sum, so a header that wraps (large font) pushes the frame down instead of covering the timer row.
- [x] Tests: component test that the variable is set from a mocked `ResizeObserver` entry (e.g. height 88 → `--shell-header-live-h: 88px`) and removed/not set on desktop; CSS-text test that the frame `top` uses `--shell-header-live-h` with the fallback.
- [x] Commit `fix(web): sticky image-question frame follows the real header height`

### Task 2: Lookalike eligibility without pairwise scans

**Files:** `apps/api/src/lookalike.ts`, `apps/api/src/lookalike.test.ts`.

- [x] Add an index built once per call: by normalised family, by genus (rows with blank family), by externalId, and each row's curated set, so `lookalikeSiblings`/`hasLookalikes`/`lookalikeChoices` cost O(siblings) per target instead of O(pool). Keep the exported signatures; an optional prebuilt index parameter is fine. `lookalikeChoices` builds the index once and stops filtering as soon as it can (it may still need all candidates for `imageQuizChoices`' matching — keep results identical).
- [x] Sibling order must stay as today (curated first in pool order, then family/genus mates in pool order); add a test with a 1,000-row pool (e.g. 200 families × 5) asserting the same output as a straightforward reference implementation for a sample of targets, and that `lookalikeChoices` on that pool returns 3.
- [x] Commit `perf(api): index lookalike siblings by family and curated list`
