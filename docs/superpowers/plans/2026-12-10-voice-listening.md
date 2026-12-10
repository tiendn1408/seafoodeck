# Voice listening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "Nghe và chọn tên" works without approved recordings by using the on-device machine voice.

**Spec:** `docs/superpowers/specs/2026-12-10-voice-listening-design.md`

## Global Constraints
- Approved-recording listening path unchanged and preferred when it can build 3 questions.
- Voice path: up to 5 questions, at least 3, 3 options each, distinct names in the chosen kind; untimed; `targetId` `<itemId>/listening/<kind>`, skill `listening` (same as today).
- The spoken name is never rendered as text on the question screen before answering.
- No migration, no external service, no stored audio.

## Review Focus
- Review session containing a listening target when the release has no recordings: must rebuild as a voice question, not fail.
- Device with no voice for the kind (e.g. no ja-JP voice): Home card disabled with the copy; an already-started voice question shows the copy and can be skipped without counting wrong.
- Release with 2 items that have a name in the kind: session start fails with the existing "Chưa đủ…" style error, Home card disabled.
- Scientific names read with the en-US voice (existing `speechVoice` rules).

---

### Task 1: API — voice fallback for listening

**Files:** `apps/api/src/learning.ts` (listening branch ~609, public question mapping ~805), `apps/api/src/contract.ts`, `docs/api/openapi.json`, tests (learning/session tests covering listening).

**Interfaces — Produces:** public question field `voice?: { kind: 'en' | 'ja' | 'scientific'; text: string }` on `type: 'listening'` questions without audio.

- [ ] Tests first: release with 0 recordings and 6 items → listening session has 5 questions, each with `voice.kind === kind`, `voice.text` equal to the correct option's label, 3 options, no audio, no `timeBudgetMs`; focus item first when `revisionId` is given; 2 eligible items → 400 with message `Chưa đủ 3 tên khác nhau để luyện nghe.`; release with ≥3 approved recordings → unchanged recording questions (existing test stays green); a review session whose target is `<item>/listening/en` on a no-recording release builds a voice question.
- [ ] Implement: when the recording path yields fewer than `ROUND_MIN`, build the voice path (`distinctNames` on `label(r, kind)`, `slice(0, ROUND_MAX)`); stored question keeps `voice`; public mapping passes `voice` through; explanation `Giọng máy trên thiết bị, chỉ để tham khảo cách đọc.`; prompt `Nghe giọng máy, chọn đúng tên`.
- [ ] Contract/openapi: add `voice`.
- [ ] `cd apps/api && npm test`, `npx tsc --noEmit -p .`; commit `feat(api): listening falls back to on-device machine voice`.

### Task 2: Web — sixth card and voice question

**Files:** `apps/web/src/learner/Home.tsx`, `home.css`, `Home.test.tsx`, `apps/web/src/pilot/api.ts` (question type), `apps/web/src/learner/study/QuestionView.tsx`, `QuestionView.test.tsx`; reuse `apps/web/src/pilot/MachineVoice.tsx` and `speechVoice.ts` (`speechAvailable`, `pickVoice`, `availableVoices`, `voiceschanged`).

- [ ] Home: add `{ mode: 'listening', label: 'Nghe và chọn tên', note: 'Giọng máy đọc tên, chọn đúng tên.', count: '3–5 câu', Icon: Headphones }` after HS; port `data-mode="listening"` with `--group-other` / `--group-other-ink`; starts `onStart('listening', chosen, kind)`. Unavailable copy `Thiết bị chưa có giọng đọc cho ngôn ngữ này.` when there is no device voice for `kind` and the existing recordings check (`listening` ≥ 3) is false; also unavailable (`Cần ít nhất 3 loài có tên theo hướng đã chọn.`) when fewer than 3 overview items. Remove the old `home-secondary` listening button. Device voice availability must update on `voiceschanged`.
- [ ] QuestionView: listening question with `voice` → render `MachineVoice kind={voice.kind} label={voice.text}` in place of the recording player; when the device cannot speak that kind, show `Thiết bị chưa có giọng đọc cho ngôn ngữ này.`; skip button label for listening stays `Bỏ qua bản thu` for recordings and is `Bỏ qua câu` for voice questions.
- [ ] Tests: Home with mocked `speechSynthesis` voices (en-US present, ja-JP absent): listening card enabled for kind `en`, disabled with copy for `ja`; no old secondary button; CSS-text test for the `listening` data-mode rule. QuestionView: voice question shows "Giọng máy, tham khảo" and a Nghe button, does not contain `voice.text` before answering; no-voice device shows the copy and `Bỏ qua câu`.
- [ ] `cd apps/web && npx vitest run src`, `npx tsc --noEmit -p .`; commit `feat(web): Nghe và chọn tên with machine voice`.
