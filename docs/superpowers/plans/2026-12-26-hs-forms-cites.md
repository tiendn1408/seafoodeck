# HS Codes by Product Form, CITES Label and Code Game Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A species carries sourced 6-digit HS codes per product form and a CITES status; learners read them on the profile and play "Đoán mã HS", a quick round made from the same rows.

**Architecture:** The rows live in `Revision.data` and are validated on save. A pure planner makes the round and counts it for the overview. Progress reuses skill `hs` with target `<itemId>/hs/<hs6>`. Studio edits the rows, and saving keeps the media of the revision being edited.

**Tech Stack:** NestJS, Prisma, PostgreSQL, node:test; React 19, Vite, plain CSS, vitest, Playwright.

**Spec:** docs/superpowers/specs/2026-12-26-hs-forms-cites-design.md

## Global Constraints

- No migration, no new environment variable. New data lives in existing JSON columns.
- Nothing about content is hard-coded: no species, code, form or threshold in the web. Round sizes stay named constants of the API (`QUICK_ROUND_MAX` 10, `ROUND_MIN` 3, `OPTION_COUNT` 4, `OPTION_MIN` 3).
- Only `hsForms` and `cites` are read. The unsourced `hsHints` and `tradeRestriction` never reach learners.
- No question has two right options, and a species whose stored rows contradict each other for a form is not asked that form.
- What the overview counts, a start opens, with at least that many questions while the data is unchanged.
- The right code never leaves the server before the answer: not in the question, the review list, `/me/*` or the "Góp ý" context.
- Missing `cites` means "not checked" and is always shown as such, never as "not listed".
- A draft revision's codes and CITES are always shown with "Nháp, chưa duyệt".
- Existing modes, open sessions, HS cases, CSV import and saves without `fromRevisionId` behave as today.
- Copy, exact: "Đoán mã HS", "Biết loài và dạng hàng, chọn mã 6 số.", "Mã HS theo dạng hàng", "Mã 6 số để học, không dùng khai báo hải quan.", "Mã để học, không dùng khai báo.", "Nháp, chưa duyệt", "Chưa có mã HS cho loài này.", "Chưa kiểm CITES cho loài này.", "Không có trong danh mục CITES khi đối chiếu ngày <d/m/yyyy>.", "Vẫn cần kiểm quy định của từng nước.", "CITES Phụ lục <I|II|III>", "Buôn bán quốc tế cần giấy phép CITES." (II, III), "Thường bị cấm buôn bán thương mại quốc tế." (I), "Tôi đã đối chiếu mã HS và CITES với nguồn".
- From 320 px without sideways scroll, touch targets at least 44 px, keyboard usable, foreign names carry `lang`, no motion under `prefers-reduced-motion`. Vietnamese copy is plain everyday language.
- Code comments in English, short, about why. Commit trailer: `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

- A deck where all rows hold one or two codes → the tile is closed, a start is a 400, nothing loops (Tasks 1, 2).
- Two deck items of one scientific name, with equal or contradicting rows → never one marked wrong for the other's code (Task 1).
- A learner with due code targets after the codes were corrected → "Thả lưới" still opens with the other items (Task 3).
- Editing a species in Studio while someone saved a newer revision, or renaming it → 409, or the now wrong audio is dropped and named (Task 4).
- A revision with malformed `hsForms` already stored (written before validation or by hand) → learner pages and rounds ignore the bad rows instead of failing (Tasks 1, 2).

---

### Task 1: API — trade data rules and the pure code planner

**Files:**

- Create: `apps/api/src/trade.ts`, `apps/api/src/trade.test.ts`, `apps/api/src/codes.ts`, `apps/api/src/codes.test.ts`, `apps/api/src/targets.ts`, `apps/api/src/targets.test.ts`
- Modify: `apps/api/src/catalog.ts` (`ItemData`, `extendedKeys`, `validateExtended`)

**Interfaces — produces:**

```ts
// trade.ts
export interface HsForm {
  form: string;
  hs6: string;
  source: string;
}
export interface Cites {
  status: 'listed' | 'not_listed';
  appendix?: 'I' | 'II' | 'III';
  source: string;
  checkedAt: string; // YYYY-MM-DD
  note?: string;
}
export const HS_FORMS_MAX = 12;
export function validateHsForms(value: unknown): void; // throws BadRequestException
export function validateCites(value: unknown, today?: string): void;
/** Stored rows that are still valid; [] / null for anything else. Never throws. */
export function hsFormsOf(data: unknown): HsForm[];
export function citesOf(data: unknown): Cites | null;
export const hasTrade: (data: unknown) => boolean; // either key present and non-empty

// targets.ts
export const itemOf: (targetId: string) => string; // strips /listening/<kind> and /hs/<hs6>
export const codeTarget: (itemId: string, hs6: string) => string;
export function codeOf(targetId: string): { itemId: string; hs6: string } | null; // null for a case id

// codes.ts
export interface CodeRow {
  id: string;
  itemId: string;
  data: unknown;
  names: { kind: string; label: string }[];
}
export interface CodePick<R> {
  target: R;
  form: string;
  hs6: string;
  /** Includes hs6; shuffled in random order. */
  options: { hs6: string; /** One row of the pool that has this code. */ row: R; form: string }[];
  /** Other forms of the same species with another code. */
  others: { form: string; hs6: string }[];
}
export function planCodes<R extends CodeRow>(input: {
  candidates: R[];
  pool: R[];
  max: number;
  order: 'random' | 'fixed';
  /** Review: only this target. */
  only?: { itemId: string; hs6: string };
}): CodePick<R>[];
export function codeCount<R extends CodeRow>(candidates: R[], pool: R[]): number; // via openSize
export function codeTargets(rows: CodeRow[]): string[]; // askable <itemId>/hs/<hs6>, unique
```

Planner rules are the five numbered rules of the spec's "Luật ra câu hỏi". Pinned details:

- Forms and scientific names compare through `nameKey`. Rows with a blank scientific name are their own species.
- A code is never a wrong option when any row of the same species and form has it. A (species, form) with two different codes in the pool is dropped before anything else, and such a form's codes are not offered as wrong options for that species.
- Two items of one species count as one species for "at most 2 codes per round"; the same (species, code) is asked once.
- First pass: one code of every species; second pass: a second code. In a round of 6 or more the two questions of one species are at least 3 apart when the data allows.
- A pick with fewer than `OPTION_MIN` options is not made. `only` bypasses `ROUND_MIN` (the caller's), not `OPTION_MIN`.
- Cost: 1,000 species with 4 rows each, planned for the deck and 4 groups in fixed order, under 200 ms.

- [ ] **Step 1: Write failing tests** `trade.test.ts`: accepts the spec's shapes; rejects 13 rows, blank form, form of 121 characters, `0304.8`, `030487`, blank source, two forms equal after trim and case (message names the row number), `listed` without appendix, `not_listed` with appendix, `2026-02-30`, a day after `today`, note of 301 characters; `hsFormsOf` keeps the valid rows of a mixed array and returns [] for null, string and object; `validateItem` keeps both keys in its result.
- [ ] **Step 2: Write failing tests** `targets.test.ts`: `itemOf` for a plain id, a listening id and a code id; `codeOf('uuid')` is null.
- [ ] **Step 3: Write failing tests** `codes.test.ts`, one per rule above, plus: same species' other code comes first among wrong options; same form of the group before same form of others; one-code and two-code decks give []; fixed count ≤ size of each of 200 random rounds; 1,000-species timing.
- [ ] **Step 4: Run** `npm run test --workspace @seafoodeck/api` — new tests fail.
- [ ] **Step 5: Implement**; run again — all pass; `npm run typecheck`, `npm run lint`, `npm run format:check`.
- [ ] **Step 6: Commit** `feat(api): rules for HS codes by form and CITES, and the code round planner`

### Task 2: API — mode `hsform`, overview count, catalog fields

**Files:**

- Modify: `apps/api/src/{learning,controllers,round-rows,availability,catalog,contract,session-clock}.ts`
- Test: `apps/api/src/hsform-session.test.ts` (new, style of `quiz-session.test.ts`), `availability.test.ts`, `rules.test.ts`

**Interfaces:**

- Consumes Task 1.
- Produces, on the wire:
  - `POST /learning/sessions` accepts `mode: 'hsform'` with optional `group`. `timed` is ignored: always `quick: { limitMs: null }`, `timeBudgetMs: null`. `setup` carries `group` when given.
  - Question view: `type: 'code'`, `skill` not sent as today, `prompt: '<vi> · <form>'`, `goods: { vi, scientific, form, reviewed }`, options labelled with codes, `assetId`/photo exactly as an image question when the species has a usable identification photo, otherwise absent.
  - Result: `explanation` = `Cùng loài này: <form> là <hs6>; <form> là <hs6>.` (at most 3 others), or `Mã <hs6> dùng cho: <form>.` without others; `source` of the asked row; `targetLabel: '<vi> · <hs6>'`; `optionUses: Record<optionId, string>` = `<vi> · <form>` of the row each code came from, present only once answered and not skipped.
  - `PracticeScopeResponse.codes` (integer, 0 = closed).
  - `CatalogItemResponse.hsForms: HsForm[]`, `cites: Cites | null`, `tradeReviewed: boolean` (revision approved). Outside an internal release an unapproved revision returns [] and null, and its rows make no question.
- Refusal message: `Chưa đủ mã HS theo dạng hàng để mở lượt.` through `tooSmall`.

- [ ] **Step 1: Write failing tests:** a round over a 6-species deck opens with the counted size; every option is a code from the deck; nothing in the serialised view contains the right code outside `options`, nor `correct`, `others` or `optionUses`; group round asks only the group; a species without a photo has no photo field; deck with 2 codes is a 400 with the message above; `ask` with this mode is a 400 as for others; points 10 base and 0 speed (use the values `quickPoints` gives an untimed question); overview `practice[0].codes` equals the size opened; list and detail return the new fields, malformed stored rows are left out; a public release hides unapproved rows.
- [ ] **Step 2: Run** the API tests — new ones fail.
- [ ] **Step 3: Implement.** `hsform` is a quick mode; `roundSelect` loads `data` and identification photos for it.
- [ ] **Step 4: Run** API tests, typecheck, lint, format — pass. `npm run contract:generate` if the contract is committed; commit its output.
- [ ] **Step 5: Commit** `feat(api): a quick round of HS codes by product form`

### Task 3: API — progress, review, quests and reports for code targets

**Files:**

- Modify: `apps/api/src/{learning,progress.service,progress-derive,progress-fingerprint,progress-achievements,daily,manager.controller,feedback,overview}.ts`
- Test: the matching `*.test.ts` files

**Interfaces — produces:**

- `codeFingerprint(scientific: string, hs6: string, forms: string[]): string`; forms sorted and normalised. A target whose code left the item's rows has no version (inactive).
- Review builds `hsform` with `only` for a `hs` target where `codeOf` is not null, and the case path otherwise.
- `MeReviewEntry` for a code target: `itemId` set, `label: '<vi> · mã HS'`, no code anywhere except inside `targetId`.
- `skills` entry `hs`: done and total count cases plus `codeTargets`. Total never below done.
- `modeOf` returns `hsform` for the mode; quest `hs3` counts only rows whose target is a case.
- Class report and "most missed" label for a code target: the stored label `<vi> · <hs6>`.

- [ ] **Step 1: Write failing tests:** an answered code question writes one log row with skill `hs`, the code target and a version; due code target is served in "Thả lưới" as a `code` question about that item and code; after the row's code changes the target is skipped and a session with another due item still opens; HS case review unchanged; `speciesSeen` ignores code rows; `hs3` ignores them; gauge counts; review entry leaks no code in `label`; report label.
- [ ] **Step 2: Run** — new ones fail. **Step 3: Implement**, replacing every `/listening/` split in the API with `itemOf` from `targets.ts`.
- [ ] **Step 4: Run** API tests, typecheck, lint, format — pass.
- [ ] **Step 5: Commit** `feat(api): schedule and report HS codes by form`

### Task 4: API — saving keeps media, approval asks for confirmation

**Files:**

- Modify: `apps/api/src/{controllers,catalog,admin-extra.controller}.ts`
- Test: `apps/api/src/item-save.test.ts` (new)

**Interfaces — produces:**

- `POST /admin/items` body `{ item, fromRevisionId? }`. Without it: today's reply and behaviour. With it: `{ id, unchanged: boolean, dropped: { kind: 'audio' | 'photo'; nameKind: string | null }[] }`.
- `POST /admin/revisions/:id/approve` body `{ tradeConfirmed?: boolean }`; 400 `Cần xác nhận đã đối chiếu mã HS và CITES với nguồn.` when `hasTrade(data)` and it is not true. The audit row records `tradeConfirmed: true`.
- Clone and save share one function that copies media links and scenarios inside a transaction.

Rules: `fromRevisionId` of another `externalId` → 400; not the newest revision → 409 `Loài này đã có bản mới hơn. Mở bản mới nhất rồi sửa tiếp.`; content equal by `canonical()` → `{ id: fromRevisionId, unchanged: true, dropped: [] }`; pronunciation media dropped when the label of its `nameKind` changed; identification media dropped when `scientific` changed (compare trimmed NFC); scenarios copied as drafts with their `tariffId`.

- [ ] **Step 1: Write failing tests**, one per rule, plus: save without `fromRevisionId` creates no media links, as today; approve without trade data needs no body.
- [ ] **Step 2: Run** — fail. **Step 3: Implement.** **Step 4: Run** API tests, typecheck, lint, format — pass.
- [ ] **Step 5: Commit** `fix(api): saving a species keeps its photos, audio and HS cases`

### Task 5: Web — "Đoán mã HS" round

**Files:**

- Modify: `apps/web/src/pilot/{api.ts,PilotApp.tsx}`, `apps/web/src/learner/{practice.ts,PracticeTiles.tsx,home.css,Home.tsx,Progress.tsx,Review.tsx,skillLabel.ts}`, `apps/web/src/learner/study/{summary.ts,HaulSummary.tsx,QuestionView.tsx}`, `apps/web/src/learner/study/quick/*`
- Create: `apps/web/src/learner/study/quick/AskedGoods.tsx`
- Test: the matching test files, `quick/CodeStudy.test.tsx` (new)

**Interfaces:** consumes the wire shapes of Tasks 2 and 3; `Scope.codes?: number` is optional (an older API has none: no tile).

Behaviour:

- Tile "Đoán mã HS" right after "HS theo dạng hàng", unit `câu`, closed reason `chưa đủ mã HS`. "Dùng cho Ghép tên và Flashcard." unchanged.
- Screen: photo when present, then the species with the scientific name in italics and `lang="la"`, heading `<form> vào mã nào?`, "Nháp, chưa duyệt" when `!goods.reviewed`. The heading takes focus like `AskedName`.
- After any answer except a skip the round waits for "Tiếp"; the sheet shows the explanation and "Mã để học, không dùng khai báo.". Under each option its `optionUses`.
- No clock and no timer switch in this round; title "Đoán mã HS".
- Retry phase, reload, resend, "Chơi lại" with the group, and a `code` question inside a review session (`QuestionView`) all work.
- Summary and review rows of code targets name the species and read as HS, one entry per code; `SKILL_COUNT_NOTE` becomes `Mỗi thanh đếm loài (hoặc mục HS) đã lên mốc 3 ngày.` and the unit of the `hs` gauge `mục`.

- [ ] **Step 1: Write failing tests** for each behaviour line. **Step 2: Run** `npm run test --workspace @seafoodeck/web` — fail.
- [ ] **Step 3: Implement.** **Step 4: Run** web tests, typecheck, lint, format, `npm run build:web`, `npm run check:bundle` — pass.
- [ ] **Step 5: Commit** `feat(web): guess the HS code of a species by product form`

### Task 6: Web — codes and CITES on the profile and in the library

**Files:**

- Create: `apps/web/src/learner/TradeFacts.tsx`, `TradeFacts.test.tsx`
- Modify: `apps/web/src/learner/{Profile.tsx,SpeciesCover.tsx,Library.tsx,SpeciesCard.tsx,library.css}` and the profile stylesheet, `apps/web/src/pilot/api.ts`

Behaviour: the spec's "Hồ sơ loài" block. With `hsForms` the table replaces the "Dạng hàng tham khảo" list; without, the list stays, followed by "Chưa có mã HS cho loài này.". Table is a real `<table>` with a caption and row headers; each source in `<details>`. The CITES tag sits beside the group on the cover and the library card, only for `listed`, in words. Dates read `26/12/2026` without a timezone shift. A masked cover (quiz) shows no tag. An older API (fields absent) shows neither block.

- [ ] **Step 1: Write failing tests:** three CITES states, appendix I and II copy, draft label, no fields, date in timezone America/Los_Angeles, masked cover. **Step 2: Run** — fail.
- [ ] **Step 3: Implement.** **Step 4: Run** web tests, typecheck, lint, format — pass.
- [ ] **Step 5: Commit** `feat(web): HS codes by form and CITES on a species`

### Task 7: Studio — edit codes, CITES and trade name

**Files:**

- Create: `apps/studio/src/screens/{TradeFields.tsx,TradeFields.test.tsx}`
- Modify: `apps/studio/src/screens/{Admin.tsx,Admin.test.tsx,itemExtras.ts,itemExtras.test.ts}` and its stylesheet

**Interfaces:** consumes Task 4. `TradeFields({ data, forms, onChange })`: `forms` are the distinct forms of the loaded revisions, offered through a `datalist`.

Behaviour: rows with form, code, source and "Xóa dòng", "Thêm dạng hàng"; CITES select `Chưa kiểm` / `Không có trong danh mục` / `Có trong danh mục`, appendix only when listed, source, date (defaults to today when a status is first chosen), note; "Tên thương mại Nhật". Empty values remove the key instead of saving blanks. Saving sends `fromRevisionId`, selects the returned revision and says what was dropped (`Đã bỏ bản thu tiếng Nhật vì tên đổi. Tải bản thu mới nếu cần.`) or `Không có gì thay đổi.`. Approving a revision with trade data lists its rows and needs the checkbox "Tôi đã đối chiếu mã HS và CITES với nguồn". The session table names mode `hsform` "Đoán mã HS".

- [ ] **Step 1: Write failing tests** per behaviour. **Step 2: Run** `npm run test --workspace @seafoodeck/studio` — fail.
- [ ] **Step 3: Implement.** **Step 4: Run** Studio tests, typecheck, lint, format — pass.
- [ ] **Step 5: Commit** `feat(studio): edit HS codes by form, CITES and the Japanese trade name`

### Task 8: Draft content and the script that applies it

**Files:**

- Create: `docs/content/trade-draft.json`, `docs/content/trade-draft.md` (what is open for the expert), `scripts/apply-trade-draft.mjs`, `scripts/apply-trade-draft.test.mjs`

Content: exactly the spec's table and lists. `source` quotes the subheading text of the WCO HS 2022 Chapter 3 document. Forms, exact: fish `Nguyên con tươi, ướp lạnh`, `Nguyên con đông lạnh`, `Phi lê tươi, ướp lạnh`, `Phi lê đông lạnh`; prawns, squid, octopus, clam, mussel `Tươi, ướp lạnh`, `Đông lạnh`. CITES `checkedAt` `2026-12-26`, source Regulation (EU) 2026/1383.

Script: the spec's "Nội dung nháp" rules; signs in as `scripts/qa-group-deck.mjs` callers do; `planTradeDraft(draft, items)` is pure and exported: returns `{ update, create, skip: { scientific, reason }[] }`. Refuses non-loopback through `refuseNonLocal`.

- [ ] **Step 1: Write failing tests:** draft file passes `validateHsForms`/`validateCites` rules (format, unique forms, known species count 23); existing keys are never overwritten; several items of one scientific name are all updated; unreleased newer revision is skipped with a reason; second run plans nothing; old names in `aliases` match; non-loopback refused.
- [ ] **Step 2: Run** `npm run test:scripts` — fail. **Step 3: Implement.** **Step 4: Run** — pass.
- [ ] **Step 5: Commit** `feat(content): draft HS codes and CITES status with a script to apply them`

### Task 9: End to end, smoke, docs

**Files:**

- Modify: `scripts/qa-group-deck.mjs` (rows on its species), `scripts/smoke-pilot.mjs`, `apps/web/e2e/{study,studio,mobile-layout}.spec.ts`, `README.md`, `docs/DEPLOY_PILOT.md`

- [ ] **Step 1:** Give the QA deck `hsForms` and `cites`; smoke opens one `hsform` round and answers it.
- [ ] **Step 2:** e2e: play a round to the summary; profile shows codes and CITES; a Studio save keeps the photo; 320 px without sideways scroll on the round and profile.
- [ ] **Step 3:** README paragraph; DEPLOY_PILOT section "Bản mã HS theo dạng hàng và CITES (không có migration)" with order, checks and the spec's rollback notes.
- [ ] **Step 4:** Run `npm test`, typecheck, lint, format — pass. The controller runs e2e and smoke on a throwaway stack.
- [ ] **Step 5: Commit** `test: cover HS codes by form end to end`
