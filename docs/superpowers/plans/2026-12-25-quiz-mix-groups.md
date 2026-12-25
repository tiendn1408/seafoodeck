# Mixed Quick Quiz and Learning by Group Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "Đoán hình" becomes "Đố nhanh", a quick round mixing photo and name questions, and a learner can practise one group of species in every game, with every condition computed from the open release.

**Architecture:** Pure builders make the question set of each game from loaded rows and a group; the same builders count what a round would hold. A new session mode `quiz` uses them, `group` filters the candidates of every mode, and `GET /catalog/overview` returns the counts per scope. The web only displays those counts.

**Tech Stack:** NestJS, Prisma, PostgreSQL, node:test; React 19, Vite, plain CSS, vitest, Playwright.

**Spec:** docs/superpowers/specs/2026-12-25-quiz-mix-groups-design.md

## Global Constraints

- No migration. New data lives in the JSON of `Question.private` and `Attempt.result`.
- Nothing about the content is hard-coded: no species, group size, photo count or threshold in the web. Game rules (3 to 10 questions, 4 options, 10 s) stay named constants in the API only.
- A photo question exists only for a species with a usable identification photo (`usableImage`, distinct originals as in `imageQuizChoices`).
- No question has two right options. The rule covers labels and stored aliases in the asked and the answer language, compared after NFKC, trim and lower case.
- What the overview says can be opened, a start opens, with at least that many questions while the data is unchanged.
- The right option, the target's Vietnamese name and other names of options never leave the server before the answer.
- Skills written: photo → Vietnamese `image`; photo → foreign and name → Vietnamese `match:<language>`. No new skill. Points, speed points, daily goal and schedule rules unchanged.
- Opt-in by new requests only: mode `image`, starts without `group`, and open sessions behave exactly as today; reviews are unchanged.
- Copy, exact: "Đố nhanh", "Nhìn hình hoặc nhìn tên, chọn tên đúng.", "Nhìn tên, chọn tên đúng.", "Kiểu câu", "Trộn", "Nhìn hình", "Nhìn tên", "Đọc tiếng", "Anh", "Nhật", "Khoa học", "Học loài nào?", "Để app chọn", "Cả nhóm", "Từng loài", "Chưa mở", "Dùng cho Ghép tên và Flashcard." (only while one species is chosen), prompts "Nhìn hình, chọn đúng loài", "Nhìn hình, chọn tên tiếng Anh" / "tên tiếng Nhật" / "tên khoa học", "“<tên>” là loài nào?".
- Trial learners play everything here; no `/me/*` request for them. The Studio does not change.
- From 320 px without sideways scroll, touch targets at least 44 px, keyboard usable, foreign names carry `lang`, no motion under `prefers-reduced-motion`. Vietnamese copy is plain everyday language.
- Code comments in English, short, about why. Commit trailer: `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

- A release with no photo, one photo, or one group only → rounds still open and never show an empty photo question (Tasks 1, 3, 5).
- Two species sharing a name or alias in one language → never both in one question, in any of the three forms (Task 1).
- A small group inside a release of more than 100 species → all its species are candidates (Task 2).
- Photo → foreign question → summary, rope, log and history still name the species in Vietnamese; the view before the answer does not (Tasks 2, 4).
- A remembered question style or a chosen group that the release no longer supports → the round still opens or the tile says why (Task 5).

---

### Task 1: API — pure builders and counts

**Files:**

- Create: `apps/api/src/quiz.ts`, `apps/api/src/quiz.test.ts`, `apps/api/src/groups.ts`, `apps/api/src/groups.test.ts`
- Modify: `apps/api/src/distinct.ts`, `apps/api/src/lookalike.ts` or `quiz-media.ts` only where a helper must be shared

**Interfaces — produces:**

```ts
// groups.ts
export const GROUPS = ['fish', 'crustacean', 'mollusc', 'other'] as const; // the content schema's list, moved here from catalog.ts
export type Group = (typeof GROUPS)[number];
export function groupOf(data: unknown): Group | null;
export function inGroup<T extends { data: unknown }>(rows: T[], group?: Group): T[];

// quiz.ts
export type Ask = 'mix' | 'photo' | 'name';
export type Lang = 'en' | 'ja' | 'scientific';
export type QuizForm =
  { ask: 'photo'; answer: 'vi' | Lang } | { ask: 'name'; from: Lang; answer: 'vi' };
export interface QuizPick<R, A> {
  target: R;
  asset?: A;
  form: QuizForm;
  options: R[];
} // options include the target, shuffled
export function planQuiz<R, A>(input: {
  candidates: R[];
  pool: R[];
  ask: Ask;
  internal: boolean;
  max: number;
  order: 'random' | 'fixed';
}): QuizPick<R, A>[];
/** Size of the round the fixed order gives; 0 when below `ROUND_MIN`. */
export function quizCount(candidates, pool, ask, internal): number;
export function clash(target: R, other: R, kinds: ('vi' | Lang)[]): boolean;
```

**Rules:**

- `clash` compares all labels and aliases of the given kinds: `NameEntry.aliases` where filled, `data.enAliases` for en, `data.jaTrade` and `data.jaKanji` for ja. Options of one question are also pairwise free of clashes in the answer language.
- Options: 4, else 3, else the species cannot take that form. Distractors of the target's group first, then others; a target without a group takes them at random.
- A form is unusable when the asked name equals the right answer.
- `mix`: species at random; photo questions at most half of the round (rounded down, but at least one when any candidate has a usable photo and can take a photo form), alternating with name questions while both remain; photo questions alternate Vietnamese and foreign answers starting with Vietnamese; languages rotate evenly over the round. A species that cannot take its planned form takes another allowed one, else is left out and the next species is tried.
- `photo`: only species from `imageQuizChoices`, answers alternate as above. `name`: only name forms.
- One question per species; at most `max`.
- `random` never returns fewer questions than `fixed` for the same input: when the shuffled attempt does, the fixed result is used with its questions and options shuffled.

- [ ] **Step 1:** Failing tests for `clash` (label = label, alias = label, alias = alias, width and case variants, Japanese kanji and trade names, unrelated language ignored).
- [ ] **Step 2:** Failing tests for `planQuiz` over a generated deck, each repeated 100 times with random order: 21 species with 16 photos → 10 questions, 5 with a photo, alternating; no photo → 10 name questions; one photo → exactly 1 photo question; 4 species → 4 questions; 2 species → 0; group candidates with 2 mates → distractors from the group first then outside; clash fixtures never share a question; languages used differ by at most one; `random` length ≥ `fixed` length for 200 random decks with clashes.
- [ ] **Step 3:** Implement; expect pass. Typecheck, lint, format:check; commit `feat(api): plan mixed quiz rounds from the deck's own data`.

### Task 2: API — quiz mode and group filter

**Files:**

- Modify: `apps/api/src/learning.ts`, `controllers.ts` (start DTO), `contract.ts`, `catalog.ts` (import `GROUPS`), `progress-achievements.ts`, `daily.ts`, `progress.service.ts`, `docs/api/openapi.json`
- Test: `apps/api/src/quiz-session.test.ts`, `apps/api/src/group-session.test.ts`

**Interfaces:**

- Consumes Task 1.
- Produces: start accepts `mode: 'quiz'`, `ask?: Ask` (quiz only, default `mix`), `group?: Group` (not with `revisionId`, `reviewOf` or `review`; 400). View of every question of such sessions: `setup?: { ask?: Ask; group?: Group; kind?: Lang }`; quiz questions also `asked?: { text: string; lang: Lang }` and `answerLang: 'vi' | Lang`. Name questions have `type: 'name'`; photo questions `type: 'image'`. `optionNames` values gain `scientific`. Score: `targetLabel` is always the Vietnamese name.

**Rules:**

- `quiz` is a quick mode: `quick` marker, 10 s when `timed`, speed points as the others.
- The Vietnamese name of the target is kept in a new private field read only when grading (not `front`, which the view sends).
- `optionNames` after the answer: the species' names in the languages other than the answer language, as today plus scientific.
- `group` filters candidates before any sampling, for quiz, image, lookalike, listening, match (board and classic), flashcard (study order inside the group) and hs (cases whose revision is in the group). Distractors and decoys may come from outside the group except for listening. The random sample of 100 only limits distractors.
- Too little data is a 400 that says so in Vietnamese; `ask` is never switched silently.
- Match and listening starts reach at least the count of a fixed order (same rule as `planQuiz`), with and without a group.
- History label mode `quiz`; `modeOf` uses the logged mode for it. `goodRound` is planned when `quizCount` of the whole deck with `mix` is at least 8.

- [ ] **Step 1:** Failing tests: a quiz round's view has no key, no Vietnamese target name for foreign answers, no `optionNames`; grading logs `image` or `match:<lang>` with the Vietnamese label; `ask: 'photo'` without photos is a 400; clock and speed points as other quick rounds; retry via `reviewOf` is not needed for quick rounds and keeps today's behaviour; reviews of `match:ja` first learned here build a board.
- [ ] **Step 2:** Failing tests for `group` in every mode, with a 300-species deck and a group of 4; group with 2 species: flashcards 6 cards, others 400; `group` with `revisionId` 400; without `group` the existing tests pass unchanged.
- [ ] **Step 3:** Implement, regenerate openapi, full API tests, typecheck, lint, format:check; commit `feat(api): quiz sessions and practice by group`.

### Task 3: API — what can be opened, per scope

**Files:**

- Create: `apps/api/src/availability.ts`, `apps/api/src/availability.test.ts`
- Modify: `apps/api/src/catalog.ts`, `controllers.ts`, `contract.ts`, openapi

**Interfaces — produces:** `GET /catalog/overview` gains

```ts
practice: Scope[]; // first the whole deck, then each group with at least one learnable species, in GROUPS order
interface Scope {
  group: Group | null;
  species: number;
  flashcard: number;            // cards of the round
  match: number;                // species on the board, 0 = cannot open
  quiz: { mix: number; photo: number; name: number };
  lookalike: number;
  hs: number;
  listening: Record<Lang, { count: number; voice: 'recording' | 'device' }>;
}
```

**Rules:** computed only for this endpoint, not in `Catalog.overview()` calls of other services; from rows already loaded; the same builders as a start, in fixed order; the lookalike index is built once; no caching by release. Existing overview fields stay for old web pages.

- [ ] **Step 1:** Failing tests: for 100 random decks (0–30 species, photos, groups, clashes, HS cases, recordings) every number > 0 opens a round with at least that many questions through `Learning.start`, every 0 gives a 400; groups without species are absent; revoking the last photo changes `quiz.photo` without a new release; `/me/home` does not compute it.
- [ ] **Step 2:** Measure 1000 species: log the time in the report; it must stay under 300 ms on this machine.
- [ ] **Step 3:** Implement, full API tests, checks; commit `feat(api): the overview says what each group can play`.

### Task 4: Web — playing Đố nhanh

**Files:**

- Modify: `apps/web/src/learner/study/quick/{QuickQuestion.tsx,QuickReview.tsx,OtherNames.tsx,RetryPhase.tsx,QuickStudy.tsx,useQuestionClock.ts,quick.css}`, `study/Study.tsx`, `study/board/MatchRound.tsx`, `pilot/{api.ts,PilotApp.tsx}`, `learner/Achievements.tsx`, tests
- Create: `study/quick/AskedName.tsx`

**Interfaces:** `start` in PilotApp takes `(mode, options)` with `options: { revisionId?, kind?, reviewOf?, reviewTargets?, limit?, speciesCount?, ask?, group?, replay? }`; `onReplay()` sends the round's own `setup` back (for listening the chosen language), for every game with "Chơi lại".

**Behaviour:** a name question shows its language label and the name large with `lang`, then the question; its clock starts when it is on screen. Options carry `lang` for the answer language, scientific names in italics as elsewhere. After the answer: the existing sheet, other names including scientific. The summary, rope and retry phase name species in Vietnamese. Long names wrap between words; four options and the name fit at 390 × 844 without scrolling. A round title "Đố nhanh".

- [ ] **Step 1:** Failing tests: name question renders text and `lang`, reports `shown` at once, times out, answers; no name of the answer in the document before answering; photo → English summary shows the Vietnamese name; replay bodies for quiz (ask and group), match, listening with group, also after a reload; old `image` sessions unchanged.
- [ ] **Step 2:** Implement; look at 320, 390, 1280 in a browser with a mocked API; full web checks; commit `feat(web): quick quiz with photo and name questions`.

### Task 5: Web — Home by data

**Files:**

- Modify: `apps/web/src/learner/{Home.tsx,home.css,useOverview.ts}`, `pilot/{api.ts,PilotApp.tsx}`, tests
- Create: `apps/web/src/learner/practice.ts` (pure: tile state from `Scope`, voices and choices) and test

**Interfaces:** `tileState(mode, scope, { ask, kind, hasVoice }): { open: boolean; count: string; note: string }`.

**Behaviour:** as in the spec sections "Chọn nhóm" and "Trang chủ". The picker is one select with option groups "Cả nhóm" (label and species count) and "Từng loài". The settings row stands right under its tile, radio buttons in a labelled group. Counts and open states come from `practice` only; the first-50 recording count in Home goes away. Without `practice` (older API) Home behaves as before this plan with the old Đoán hình tile. A 400 from a start refetches the overview. The question style is remembered in the browser; one that cannot be played falls back to "Trộn" for the start and the display.

- [ ] **Step 1:** Failing tests for `tileState` over scopes (zero photos, group of 2, no voice, no HS) and Home: options from data only, a new group in the data appears without code change, `Nhìn hình` hidden at 0, whole row hidden when one style is left, request bodies per tile with group and species, hint only for a single species, refetch after a 400, old API fallback, trial.
- [ ] **Step 2:** Implement; look at 320, 390, 1280; full web checks; commit `feat(web): practise one group, with every tile driven by the data`.

### Task 6: e2e, smoke and docs

**Files:** `apps/web/e2e/*.spec.ts`, `scripts/smoke-pilot.mjs`, `README.md`, `docs/DEPLOY_PILOT.md`

- [ ] **Step 1:** e2e: update what named "Đoán hình"; add a mixed round with both kinds of question, a round by group, a group that opens flashcards only, replay after a reload.
- [ ] **Step 2:** Smoke: every scope with a count opens; a scope with 0 is a 400; no key in the view.
- [ ] **Step 3:** README and DEPLOY_PILOT (no migration, API before web, web back before API, open pages reloaded, what an open quiz round looks like after going back).
- [ ] **Step 4:** Run both on a temporary stack, then lint, typecheck, format; commit `test: cover the quick quiz and practice by group end to end`.
