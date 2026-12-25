# Match Board and Fast Flashcards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ghép tên becomes a three-leg board graded pair by pair that builds the four names of five species; flashcards flip anywhere, move on after the rating, offer three fronts and cover three species.

**Architecture:** A match question gains a `board` part in its private JSON holding the learner's picks. A new endpoint grades one pair at a time and keeps the first pick per species, like the HS guide steps; the normal attempt then closes the leg and writes the log. The flashcard front is chosen in the browser; the server only adds more species.

**Tech Stack:** NestJS, Prisma, PostgreSQL, node:test; React 19, Vite, plain CSS, vitest, Playwright.

**Spec:** docs/superpowers/specs/2026-12-25-match-flashcard-design.md

## Global Constraints

- No migration. New data lives in the JSON of `Question.private` and `Attempt.result`.
- New behaviour is opt-in per session start: `board: true` (match, review) and `speciesCount` (flashcard). A start without them, and sessions opened before the deploy, behave exactly as today; the old match screen stays for them.
- The key (`pairs`, which right option is the decoy, the right name of a wrong pick) never leaves the server before the pair is solved or the leg has its result.
- The first pick per left option is final: resends, two tabs and concurrent requests cannot change it.
- Points stay 10 per pair right at the first pick, 5 per flashcard; combo never adds points. Skills stay `match:en|ja|scientific`, `name:en|ja|scientific`.
- Legs in order en, ja, scientific. 5 species (4 or 3 when the deck is smaller, below 3 the current error). One decoy on the right.
- Copy, exact: "Chặng 2/3 · Tiếng Nhật", "Xong chặng Anh · 5/5" (Anh, Nhật, Khoa học), "Tiếp", "Chơi lại", "Ôn lỗi", "Cặp được chấm", "Học loài nào?", "Để app chọn", "Bài Nghe đọc tiếng gì?", "Tiếng Anh", "Tiếng Nhật", "Tên khoa học", "Tên Việt và ảnh", "Chỉ ảnh", "Tên nước ngoài".
- Trial learners play both; they get no log rows and no `/me/*` request. The Studio does not change.
- From 320 px without sideways scroll, touch targets at least 44 px, keyboard usable, results announced once, correct/wrong always with an icon, no motion under `prefers-reduced-motion`.
- Vietnamese UI copy is plain, short and never scolds. Code comments in English, short, about why.
- Commit trailer: `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

- Fast taps: a second pair completed while the first is on its way → both graded, in order, none lost (Task 3).
- Reload after the last pair of a leg is solved but before the leg was closed → the leg closes by itself, nothing is graded twice (Task 3).
- Two species sharing a name in one language → never on the same board, also as decoy or in review (Tasks 1, 2).
- Front "Chỉ ảnh" or "Tên nước ngoài": the Vietnamese name must not leak through alt text, headings, aria labels, the page title or the feedback context (Task 5).
- A tap that lands just after the card changed must not flip the new card (Task 5).

---

### Task 1: API — board sessions and pair grading

**Files:**

- Create: `apps/api/src/match-board.ts`, `apps/api/src/match-board.test.ts`, `apps/api/src/match-session.test.ts`
- Modify: `apps/api/src/learning.ts`, the learning controller and its start DTO, `apps/api/src/contract.ts`, `docs/api/openapi.json` (regenerated)

**Interfaces — produces:**

```ts
// match-board.ts (pure)
export type MatchKind = 'en' | 'ja' | 'scientific';
export const LEGS: readonly MatchKind[]; // ['en','ja','scientific']
export const BOARD_SPECIES = 5;
export interface BoardSpecies {
  itemId: string;
  leftId: string;
  vi: string;
  names: Record<MatchKind, string>;
}
export interface Pick {
  left: string;
  right: string;
  correct: boolean;
}
export interface PrivateBoard {
  picks: Pick[];
}
export interface BoardView {
  solved: Record<string, string>;
  picks: { left: string; correct: boolean }[];
}
export function boardQuestion(
  kind: MatchKind,
  species: BoardSpecies[],
  decoys: string[],
): PrivateQuestion;
export function applyPick(
  pairs: Record<string, string>,
  picks: Pick[],
  left: string,
  right: string,
): { status: 'recorded' | 'repeat'; picks: Pick[]; correct: boolean } | { status: 'conflict' };
export function firstPicks(picks: Pick[]): Map<string, boolean>;
export function boardView(picks: Pick[]): BoardView;
export function allSolved(pairs: Record<string, string>, picks: Pick[]): boolean;
```

- `POST /learning/sessions` accepts `board?: boolean` (match and review only; other modes 400).
- `POST /learning/sessions/:id/questions/:qid/pairs` body `{ left, right }` → `{ left, right, correct, board: BoardView, allSolved }`.
- Session view: a board question carries `board: BoardView`; `left`, `right` as today.
- Closing a leg: the existing attempts endpoint with answer `{ board: true }`.

**Rules:**

- A match start with `board` creates 3 questions, one per leg, `skill: match:<kind>`, same species, same left ids and left order in all legs; right ids are new per leg; right order shuffled per leg. Species differ from each other in all four names (`distinctNames` over vi, en, ja, scientific). `revisionId` given → that species is in; otherwise all random. Decoys come from the remaining distinct species, a different one per leg when possible, none when there is none.
- `applyPick`: unknown left or right is a 400 before it is called. Left already solved with the same right → `repeat`, correct. Left already solved with another right, or right already used by a solved pair → `conflict` (409). The same wrong pair again → `repeat`, wrong, not stored twice. Anything else is appended.
- The endpoint runs in a Serializable transaction with `withSerializableRetry`, like `commitStep`; 400 on a question without a board, 409 once the question has an attempt; touches the session log.
- Grading `{ board: true }`: 400 unless every left is solved. `correct` = every first pick right. `items` hold the first pick per left in left order; `correctPairs` as today. `{ pairs }` on a board question is a 400; `{ board: true }` on any other question is a 400.
- `board` is the only thing that changes: without it `match` and `full` build and grade as today.

- [ ] **Step 1:** Write failing pure tests in `match-board.test.ts`: first pick wrong then right → `firstPicks` false; repeat wrong pair leaves `picks.length` unchanged; solved left with another right → `conflict`; solved right with another left → `conflict`; `boardQuestion` has n lefts and n+decoys rights, `pairs` covers exactly the lefts; `boardView` never contains the right id of a wrong pick.
- [ ] **Step 2:** Run them, expect failure on the missing module. Implement `match-board.ts`. Run, expect pass.
- [ ] **Step 3:** Write failing session tests in `match-session.test.ts` with the existing learning harness: 3 questions with the same left ids and order; no two species share any name, decoy included; start without `board` still gives one question graded with `{ pairs }`; pair endpoint right, wrong, then right gives `items[].correct === false` for that species and logged rows `match:en` false; two concurrent first picks for one left keep one; the view before closing contains neither `pairs` nor any hint of the decoy; closing early is 400; closing logs 5 rows per leg and 10 points for each first-try pair in `/me/daily`; another login's session is 404; trial session works and logs nothing.
- [ ] **Step 4:** Implement in `learning.ts`, controller, DTO, contract; regenerate openapi. Run the API tests, expect pass.
- [ ] **Step 5:** `npm run typecheck`, `npm run lint`, `npm run format:check`; commit `feat(api): match board graded pair by pair over three legs`.

### Task 2: API — review boards, retry of misses, flashcard rounds

**Files:**

- Modify: `apps/api/src/learning.ts`, `apps/api/src/match-board.ts` (+ test), `apps/api/src/progress.service.ts`, `apps/api/src/daily.ts` (+ test), start DTO, contract, openapi
- Test: `apps/api/src/match-review.test.ts`, `apps/api/src/flashcard-round.test.ts`

**Interfaces:**

- Consumes: `boardQuestion`, `firstPicks`, `PrivateBoard` from Task 1.
- Produces: `POST /learning/sessions` accepts `speciesCount?: 1 | 2 | 3` (flashcard only, otherwise 400). `ProgressService.studyOrder(actor): Promise<string[]>` item ids, due first (earliest due first), then not yet learned.

**Rules — review with `board: true`:**

- Due match targets of one language share a board of at most 5. Its lefts are only due species; rights are their names plus decoys up to at least 4 options (3 when the deck has no more). Decoys and lefts never share a name with each other in vi or that language; a due species that clashes goes to another board.
- The board sits where its earliest due target would have been. `limit` and the 30-target cap count targets, not questions. Targets that can no longer be built are skipped for students and a 400 for trial-sent targets, as today. Other skills are built as today.
- Without `board`, review is unchanged.

**Rules — retry (`reviewOf`) of board questions:** only species whose first pick was wrong, `picks` empty, rights = their names plus other rights of the original question up to at least one more than the lefts and at least 4 when available. Works on a retry of a retry. Every other question type is copied as today.

**Rules — quest:** `review5` counts log rows with `isReview && attemptNumber === 1` and not skipped, instead of distinct questions.

**Rules — flashcards with `speciesCount: n`:** first species = `revisionId` when given, else the first of `studyOrder` for students, else random; the others follow `studyOrder`, then random playable species; fewer when the deck is small. Cards: round r (0–2), species s: language `LEGS[(s + r) % 3]`, ordered by r then s. Without `speciesCount` one species, en, ja, scientific, as today.

- [ ] **Step 1:** Failing tests: 7 due `match:ja` targets and limit 8 → boards of 5 and 2, lefts exactly the due species, 2-row board with 4 rights; one due target → 1 left, 4 rights; mixed due skills keep order; two due species with the same Japanese name → separate boards; answering logs rows only for due species; retry after one miss in en and two in ja → 2 questions with 1 and 2 lefts; `review5` reaches 5 with one 5-row board.
- [ ] **Step 2:** Failing flashcard tests: 9 cards, each round has 3 species and 3 different languages; order follows due then new for a student; `revisionId` first; 2-species deck → 6 cards; `speciesCount` on match → 400; absent → the 3 cards of today.
- [ ] **Step 3:** Implement; run the API suite, expect pass.
- [ ] **Step 4:** Same checks as Task 1; commit `feat(api): group due pairs on review boards and widen flashcard rounds`.

### Task 3: Web — playing the board

**Files:**

- Create: `apps/web/src/learner/study/board/{MatchBoard.tsx,LegEnd.tsx,useBoard.ts,board.ts,board.css}` and tests
- Modify: `apps/web/src/learner/study/{Study.tsx,QuestionView.tsx}`, `apps/web/src/pilot/{api.ts,PilotApp.tsx}` (send `board: true` for match and review, retry included)

**Interfaces:**

- Consumes: the session view, pairs endpoint and `{ board: true }` attempt of Task 1.
- Produces: `isMatchRound(game): boolean` (mode `match`, every question a board); `boardCombo(picks): { current: number; best: number }` (wrong → 0; right at the first pick → +1; right after a miss → unchanged); `roundPicks(game)` picks of all legs in order; `boardPoints(game)` 10 × first-try pairs.

**Behaviour:** as in the spec sections "Chọn và chấm", "Hết chặng", "Trong Ôn tập". In a match round the header shows the leg line, combo and points, with a three-step leg indicator instead of the float rope; in review the normal header stays and the board is one question. Names solved in earlier legs stand under the Vietnamese name. On wide screens (≥ 900 px) the left side shows the four-column table filling up. One request at a time; a pair completed meanwhile waits its turn. A 409 refetches the session and continues from the server state. A network failure keeps the pair and offers "Gửi lại". When every left is solved the leg closes by itself, also after a reload; a failed close shows the error with a retry. After a clean leg the next opens by itself after 1.2 s; after a leg with misses "Tiếp" waits. Sounds: existing correct and wrong effects. Combo bursts at 3, 5, 10, 15.

- [ ] **Step 1:** Failing unit tests for `boardCombo` (`[right, right, wrong a, right a, right]` → current 1, best 2) and `boardPoints`.
- [ ] **Step 2:** Failing component tests: right side first, then left; tapping the chosen cell again clears it; wrong keeps the left chosen and shows an icon; second pair queued while the first is pending, sent after it; 409 refetch; network error then "Gửi lại" sends the same pair; reload mid-leg restores locks, combo and points; all solved without a result closes the leg once (StrictMode); clean leg advances after 1.2 s, missed leg lists right names and waits; review board advances like other questions; old match questions still use the old screen; the live region announces each result once.
- [ ] **Step 3:** Implement, run, expect pass. Look at it in a real browser with a mocked API at 320, 390 × 844 and 1280.
- [ ] **Step 4:** `npm test`, typecheck, lint, format:check, build:web, build:studio, check:bundle; commit `feat(web): match names on a board over three legs`.

### Task 4: Web — four-name summary and Home

**Files:**

- Create: `apps/web/src/learner/study/board/BoardTable.tsx` and test
- Modify: `apps/web/src/learner/study/{HaulSummary.tsx,summary.ts,Study.tsx}`, `apps/web/src/learner/Home.tsx`, `apps/web/src/pilot/PilotApp.tsx`, tests

**Interfaces:** consumes `isMatchRound`, `roundPicks`, `boardCombo`, `boardPoints` from Task 3; `speciesCount` from Task 2.

**Behaviour:** as in the spec sections "Tổng kết" and "Trang chủ". Figures count pairs wherever a session has boards; in a match round the labels are "Cặp được chấm" and "Đúng lần đầu", without "Câu bỏ qua". "Chơi lại" starts a match round without a species; "Ôn lỗi" is the existing retry. Review and retry keep the species list. Home: tile texts "Nối đủ 4 tên của 5 loài." / "3 chặng" and "3 loài, 9 thẻ"; the species picker is "Học loài nào?" with "Để app chọn" first and default, which sends no `revisionId`; the language picker is "Bài Nghe đọc tiếng gì?". Flashcard starts from Home and "Thả lưới" send `speciesCount: 3`; the species page does not. The four-name table is a real table on wide screens and one block per species below 900 px, each name with its mark and text for screen readers.

- [ ] **Step 1:** Failing tests: table marks follow first picks; a species is "vào lưới" only when all legs were right first time; 13 of 15 → "87%"; "Chơi lại" sends `{ mode: 'match', board: true }` without `revisionId`; retry summary has no table and no "Chơi lại"; Home sends no `revisionId` by default for match, flashcard, image, listening; "Thả lưới" sends the planned species and `speciesCount: 3`; Profile start unchanged.
- [ ] **Step 2:** Implement, run, expect pass; look at 320, 390, 1280 in a browser.
- [ ] **Step 3:** Same checks as Task 3; commit `feat(web): four-name table at the end and clearer Home choices`.

### Task 5: Web — fast flashcards with a chosen front

**Files:**

- Create: `apps/web/src/learner/study/flash/{Flashcard.tsx,FrontPicker.tsx,frontSetting.ts,useReveal.ts,flash.css}` and tests
- Modify: `apps/web/src/learner/study/{QuestionView.tsx,Study.tsx}`

**Interfaces:** `type Front = 'vi' | 'photo' | 'foreign'`; `useFront(): Front`, `setFront(f)` stored like `timerSetting.ts`; `useReveal(gameId, questionId)` cached per question with prefetch and retry.

**Behaviour:** as in the spec section "Flashcard". A click anywhere on the card flips it, except links, buttons and media controls; the "Chạm để lật thẻ" button stays for keyboard and screen readers. Taps in the first 300 ms of a card are ignored. A rating sends in the background as today and opens the next card, or the summary, at once; focus moves to the new card and audio stops. Changing the front applies to the current card only while it is not flipped. A card without a cover photo falls back to `vi` under "Chỉ ảnh". Flashcards inside review sessions behave the same.

- [ ] **Step 1:** Failing tests: click on the photo flips, click on the credit link does not; tap at 200 ms ignored, at 350 ms flips; rating goes to the next card without "Tiếp tục" and sends the same job as before; save failure still offers the resend; fronts show and hide the right names, and with `photo` and `foreign` the Vietnamese name is nowhere in the document before the flip; `foreign` shows loading, error with retry; no photo → `vi`; setting persists.
- [ ] **Step 2:** Implement, run, expect pass; look at 320, 390, 1280 in a browser, all three fronts, both sides.
- [ ] **Step 3:** Same checks as Task 3; commit `feat(web): flashcards flip anywhere and offer three fronts`.

### Task 6: e2e, smoke and docs

**Files:** `apps/web/e2e/pilot.spec.ts`, `scripts/smoke-pilot.mjs`, `README.md`, `docs/DEPLOY_PILOT.md`

- [ ] **Step 1:** e2e: update the match and flashcard parts of the existing flows; add "a match round: a miss, a reload mid-leg, three legs, the table and the points agree with Home" and "three flashcard fronts".
- [ ] **Step 2:** Smoke: add a board round (first pick kept, early close refused, key absent) next to the existing old-style match check, which stays.
- [ ] **Step 3:** README feature text; DEPLOY_PILOT: no migration, API before web, roll back web before API.
- [ ] **Step 4:** Lint, typecheck, format; commit `test: cover match boards and flashcard fronts end to end`.
