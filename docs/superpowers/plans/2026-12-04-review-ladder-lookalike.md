# Thang ôn dài hơn và chế độ "Dễ nhầm" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Kéo dài thang ôn lên 30 và 60 ngày, và thêm chế độ `lookalike` (câu Đoán hình có đáp án nhiễu là loài họ hàng).

**Architecture:** Thang ôn là một mảng hằng số giữ giống hệt ở web và API (có file vector kiểm tra chéo). `lookalike` là một chế độ API mới dùng lại hoàn toàn câu hỏi `image` (kiểu, kỹ năng, đồng hồ máy chủ, giải thích `identification`), chỉ đổi cách chọn mục mục tiêu và đáp án nhiễu qua một module thuần `lookalike.ts`; web thêm một lựa chọn chế độ và coi `lookalike` như `image` ở các chỗ hẹn giờ.

**Tech Stack:** NestJS 12, Prisma 7, TypeScript, node:test (API), vitest + React (web), Playwright (e2e).

**Spec:** `docs/superpowers/specs/2026-12-04-review-ladder-lookalike-design.md`

## Global Constraints

- Thang ôn: `INTERVAL_DAYS` = `[1, 3, 7, 14, 30, 60]`, bậc tối đa 5, giống hệt ở `apps/web/src/domain/review.ts` và `apps/api/src/progress-review.ts`.
- Luật lên bậc giữ nguyên; trả lời sai về bậc 0. "Đã vững" và thang mức nhớ hiển thị vẫn tính từ bậc 3 (`progress-derive.ts` giữ `Math.min(3, …)`).
- Không migration, không đổi bảng `ReviewProgress`, không đổi OpenAPI ngoài thứ bắt buộc (mode là chuỗi).
- `lookalike`: câu `type: 'image'`, `skill: 'image'`; cùng ảnh gốc đã duyệt (`usableImage`), cùng đồng hồ 15 giây mỗi câu, cùng ghi chú `identification` làm `explanation`, cùng quy tắc `HIDE_IDENTIFICATION_MEDIA` và `internal`.
- Mỗi câu 3 đáp án: đáp án đúng cộng 2 loài họ hàng ngẫu nhiên, tên Việt không trùng nhau (`distinctNames`). Loài không đủ 2 họ hàng thì bị bỏ khỏi phiên; không trộn đáp án ngẫu nhiên.
- Họ hàng theo thứ tự: `data.confusableWith` (danh sách `externalId`, quan hệ đối xứng) nếu không rỗng; nếu không, cùng `data.family`; nếu thiếu họ, cùng chi (từ đầu tiên của tên khoa học, không phân biệt hoa thường).
- Copy tiếng Việt, không emoji; icon từ `lucide-react` (thư viện đang dùng ở `Home.tsx`).
- Ghi chú rollback: sau khi có hàng `ReviewProgress` ở bậc 4-5, API cũ làm hỏng việc ghi câu trả lời (xem Task 1 bước docs).

## Review Focus

1. Hai loài họ hàng trùng tên Việt (hoặc trùng sau chuẩn hóa) không được cùng đứng trong một câu; còn dưới 2 loài khác tên thì mục bị bỏ (Task 2, Task 3).
2. `confusableWith` trỏ tới `externalId` không có trong bộ đã xuất bản, rỗng, hoặc chỉ một chiều (A liệt kê B, B không liệt kê A): chỉ dùng loài có trong bộ học; quan hệ đối xứng (Task 2).
3. `family` rỗng, toàn khoảng trắng, khác hoa thường ("Penaeidae" và "penaeidae"), tên khoa học thiếu hoặc "Penaeus spp." (Task 2).
4. Phiên `lookalike` có `timed` bật: ngân sách 15 giây × số câu, như Đoán hình; không bật `timed` thì không tính giờ (Task 3).
5. Hàng ôn ở bậc 4-5 được tải lại từ server và từ lưu trữ cục bộ của web: không bị coi là hỏng và bị bỏ (Task 1).
6. Chế độ ôn `review` với kỹ năng `image` vẫn dựng câu Đoán hình thường, không bị đổi thành `lookalike` (Task 3).

---

### Task 1: Thang ôn 1, 3, 7, 14, 30, 60

**Files:**
- Modify: `apps/web/src/domain/review.ts`, `apps/api/src/progress-review.ts`, `apps/web/src/domain/storage.ts:50`
- Modify (kiểm tra, sửa nếu cần): `apps/web/src/learner/Review.tsx:15-39` (hiển thị "Mốc N ngày" đã dùng `INTERVAL_DAYS`), `apps/api/src/progress-derive.ts:120` (phải giữ `Math.min(3, …)`), `apps/api/src/progress.service.ts` (chỗ đếm "mốc 7 ngày" dùng `stage >= 2`: giữ nguyên), mọi chỗ khác tìm bằng `grep -rnE "stage|INTERVAL_DAYS" apps`
- Modify: `apps/api/src/progress-review.vectors.json` (sinh lại), `docs/DEPLOY_RELEASE_20261130.md`, `docs/DEPLOY_PILOT.md` (nếu có nêu thang ôn)
- Test: `apps/web/src/domain/domain.test.ts` và `apps/web/src/domain/review-vectors.test.ts`, `apps/api/src/progress-review.test.ts`, `apps/web/src/domain/storage` test hiện có

**Interfaces:**
- Produces: `INTERVAL_DAYS: readonly number[]` = `[1, 3, 7, 14, 30, 60]` ở cả hai module; `scheduleReview` (web) và hàm tương ứng (API) kẹp bậc ở `INTERVAL_DAYS.length - 1`.

- [ ] **Step 1: Viết test lỗi (web và API).** Tên: `'a correct review at stage 3 moves to stage 4 with a 30-day due date'`, `'stage 5 stays at 5 and the due date is 60 days out'`, `'a wrong answer at stage 5 resets to stage 0 and due in 1 day'`, `'stage 4 and 5 rows are accepted by stored-state validation'`. Kiểm tra `dueAt = attempt.at + 30 * DAY` và `+ 60 * DAY`. API và web phải cho kết quả giống nhau trên cùng chuỗi lượt.
- [ ] **Step 2: Chạy, xác nhận lỗi.** `npm test -w apps/api` (lọc `progress-review`) và `cd apps/web && npx vitest run src/domain`.
- [ ] **Step 3: Sửa `INTERVAL_DAYS`, thay `Math.min(previous.stage + 1, 3)` bằng `Math.min(previous.stage + 1, INTERVAL_DAYS.length - 1)` ở cả hai nơi, và `Number(r.stage) <= 3` trong `storage.ts` thành `<= INTERVAL_DAYS.length - 1`** (import hằng số, không chép số). Cập nhật chú thích "(0–3)" thành "(0–5)".
- [ ] **Step 4: Sinh lại file vector.** Từ `apps/web`: `WRITE_REVIEW_VECTORS=1 npx vitest run src/domain/review-vectors.test.ts`, rồi chạy lại không có biến để xác nhận hai test so khớp. Thêm vào danh sách vector viết tay ít nhất một chuỗi đi từ bậc 0 tới bậc 5 và một chuỗi sai ở bậc 5. **Đừng chạy prettier lên file vector** (làm lệch định dạng và làm test so khớp lỗi).
- [ ] **Step 5: Kiểm tra mọi chỗ phụ thuộc bậc.** Chạy `grep -rnE "stage|INTERVAL_DAYS" apps scripts`; xác nhận `Review.tsx` hiển thị đúng "Mốc 30 ngày" và "Mốc 60 ngày" (thêm test render nếu đã có test cho file), mức nhớ (`progress-derive.ts`) vẫn tối đa 4 mức, huy hiệu "mốc 7 ngày" không đổi.
- [ ] **Step 6: Docs.** Trong `docs/DEPLOY_RELEASE_20261130.md`: thêm mục ngắn nêu thang ôn mới và rằng mục đang ở bậc 3 lên mốc 30 ngày ở lần ôn đúng kế tiếp; **cảnh báo rollback**: sau khi học viên có hàng `ReviewProgress` bậc 4-5, API cũ sẽ lỗi khi ghi tiếp (ngày hạn không hợp lệ) và web cũ bỏ qua hàng bậc >3; trước khi quay về bản cũ chạy `UPDATE "ReviewProgress" SET stage = 3 WHERE stage > 3;` (đưa dueAt hợp lý nếu cần: `UPDATE "ReviewProgress" SET stage = 3, "dueAt" = LEAST("dueAt", now()) WHERE stage > 3;`). Thứ tự triển khai: API và web cùng đợt; web mới với API cũ vẫn chạy (chỉ hiển thị).
- [ ] **Step 7: Chạy `npm test`, `npm run lint`, rồi commit.** `git commit -m "feat: review ladder to 60 days (stages 0-5), parity vectors regenerated"`

---

### Task 2: Module `lookalike.ts` (chọn họ hàng)

**Files:**
- Create: `apps/api/src/lookalike.ts`
- Test: `apps/api/src/lookalike.test.ts`

**Interfaces:**
- Produces (xuất ra từ `lookalike.ts`):
  - `interface LookalikeRow { id: string; itemId: string; externalId: string; data: unknown; names: { kind: string; label: string }[] }`
  - `lookalikeSiblings<T extends LookalikeRow>(target: T, pool: readonly T[]): T[]` — họ hàng của `target` trong `pool`, không gồm `target` (và không gồm hàng cùng `itemId`), đã lọc để mỗi tên Việt (chuẩn hóa NFKC, cắt khoảng trắng, hạ chữ thường) xuất hiện một lần và khác tên Việt của `target`; thứ tự giữ như trong `pool`.
  - `hasLookalikes<T extends LookalikeRow>(target: T, pool: readonly T[]): boolean` — `lookalikeSiblings(target, pool).length >= 2`.

- [ ] **Step 1: Viết test lỗi.** Tên và khẳng định:
  - `'curated confusableWith wins over family'`: A có `family: 'X'` cùng B, C; A có `confusableWith: [D.externalId]` → họ hàng của A là `[D]` (một mình D, nên `hasLookalikes` false); thêm E vào `confusableWith` → `[D, E]`.
  - `'curated relation is symmetric'`: A liệt kê B, B không liệt kê A → B thấy A.
  - `'curated ids missing from the pool are ignored'`.
  - `'empty or blank confusableWith falls back to family'` (`[]`, và phần tử rỗng).
  - `'family match ignores case and surrounding spaces'`; `'blank family falls back to genus'` (từ đầu tiên của `names` có `kind: 'scientific'`, ví dụ "Penaeus monodon" và "Penaeus vannamei" cùng chi; "Penaeus spp." cùng chi); `'no family and no scientific name gives no siblings'`.
  - `'siblings with the same Vietnamese name are dropped, and a sibling named like the target is dropped'`.
  - `'target and rows of the same item are never siblings'`.
- [ ] **Step 2: Chạy, xác nhận lỗi** (`npm test -w apps/api`, lọc `lookalike`).
- [ ] **Step 3: Viết `lookalike.ts`.** Đọc `data.family`, `data.confusableWith` bằng kiểm tra kiểu an toàn (`data` là JSON tùy ý; giá trị sai kiểu thì coi như không có). Chuẩn hóa: `normalize('NFKC').trim().toLocaleLowerCase()`.
- [ ] **Step 4: Chạy test, đạt.**
- [ ] **Step 5: Commit.** `git commit -m "feat(api): lookalike sibling selection (curated list, family, genus)"`

---

### Task 3: Chế độ `lookalike` ở API

**Files:**
- Modify: `apps/api/src/learning.ts` (danh sách chế độ hợp lệ ~dòng 425; `include` ~dòng 510 thêm `item: { select: { externalId: true } }`; nhánh `mode === 'image'` ~dòng 625 và nhánh chọn media ~dòng 522), `apps/api/src/session-clock.ts:73-77`
- Test: `apps/api/src/lookalike-mode.test.ts` (mới, theo mẫu `learning-timeout.test.ts` / `learning-steps.test.ts` về cách dựng dữ liệu giả), thêm trường hợp vào test `session-clock` nếu có

**Interfaces:**
- Consumes: `lookalikeSiblings`, `hasLookalikes`, `LookalikeRow` từ Task 2; `imageQuizChoices`, `distinctNames` hiện có.
- Produces: `mode = 'lookalike'` được `build` chấp nhận; câu hỏi sinh ra có `type: 'image'`, `skill: 'image'`, `prompt: 'Nhìn hình, chọn đúng loài'`; `budgetFor('lookalike', true, ['image','image','image'])` = `3 * PER_QUESTION_MS`, và `budgetFor('lookalike', false, …)` = `null`.

- [ ] **Step 1: Viết test lỗi.**
  - `session-clock`: `budgetFor('lookalike', true, ['image','image'])` bằng `2 * PER_QUESTION_MS`; `budgetFor('lookalike', false, ['image'])` là `null`; `budgetFor('flashcard', true, ['image'])` vẫn `null`.
  - Mode: dữ liệu giả gồm 6 loài, 3 trong cùng họ A có ảnh nhận diện hợp lệ và 3 họ hàng cùng họ; xác nhận phiên `lookalike` có 3 câu, mỗi câu 3 đáp án đều thuộc họ A, đáp án đúng nằm trong đó, `skill === 'image'`.
  - Loài có ảnh nhưng chỉ 1 họ hàng bị bỏ; còn dưới 3 câu hợp lệ thì lỗi `BadRequestException` với thông điệp tiếng Việt chứa "Dễ nhầm" và gợi ý học Đoán hình.
  - `confusableWith` ghi đè: loài X cùng họ với Y, Z nhưng `confusableWith: [P, Q]` → đáp án nhiễu của X là P, Q.
  - Chế độ `review` với mục tiêu kỹ năng `image` vẫn tạo câu Đoán hình thường (đáp án nhiễu không bị giới hạn theo họ).
- [ ] **Step 2: Chạy, xác nhận lỗi.**
- [ ] **Step 3: Triển khai.** Thêm `'lookalike'` vào danh sách hợp lệ; trong khối chọn media, `lookalike` dùng cùng bộ lọc `identification` như `image`; tách thân nhánh `image` thành đường dùng chung: với `lookalike`, ứng viên mục tiêu = `rows.filter((r) => hasLookalikes(r, rows))` đưa vào `imageQuizChoices`, và đáp án nhiễu của mỗi mục tiêu = 2 hàng đầu của `shuffled(lookalikeSiblings(r, rows))`; vẫn qua `distinctNames`. `focusTarget` giữ nghĩa như Đoán hình. Thông điệp lỗi khi dưới 3 câu: ví dụ "Chưa đủ 3 loài có ảnh nhận diện và họ hàng để luyện Dễ nhầm. Có thể học Đoán hình." Sửa `budgetFor` thành `(mode === 'image' || mode === 'lookalike')`. Dòng 204 (`q.type !== 'image'`) giữ nguyên.
- [ ] **Step 4: Chạy test, đạt; chạy `npm test -w apps/api` đầy đủ, lint.**
- [ ] **Step 5: Commit.** `git commit -m "feat(api): lookalike mode (image questions with family-mate distractors)"`

---

### Task 4: Web: chế độ "Dễ nhầm"

**Files:**
- Modify: `apps/web/src/learner/Home.tsx` (mảng `modes` ~dòng 31-65, `modePhoto` ~dòng 202, `unavailable` ~dòng 447), `apps/web/src/learner/study/Study.tsx` (nhãn ~dòng 33, hàm tính giờ ~dòng 58-62), `apps/web/src/pilot/PilotApp.tsx:179-181`, `apps/web/src/learner/Achievements.tsx` (`MODES`, nhãn `modeLabel`), `apps/web/src/learner/skillLabel.ts` nếu nhãn phụ thuộc chế độ, `apps/web/src/learner/study/HaulSummary.tsx` nếu có chữ nhắc tên chế độ
- Test: test hiện có của `Home`, `Study`/`PilotApp`, `Achievements` (thêm trường hợp), cộng e2e trong `apps/web/e2e/pilot.spec.ts` nếu mẫu cho phép dựng phiên (nếu không, ghi rõ trong báo cáo)

**Interfaces:**
- Consumes: API chấp nhận `mode: 'lookalike'` (Task 3). Tìm mọi so sánh `=== 'image'` bằng `grep -rn "'image'" apps/web/src | grep -v test` và quyết định từng chỗ (chỗ nói về chế độ có đồng hồ phải thêm `lookalike`; chỗ nói về kiểu câu hỏi `q.type` giữ nguyên).
- Produces: lựa chọn chế độ `lookalike` trên trang chủ.

- [ ] **Step 1: Viết test lỗi.** `'Home lists the "Dễ nhầm" mode next to "Đoán hình"'` (nhãn "Dễ nhầm", ghi chú ngắn bằng tiếng Việt), `'a lookalike session gets the session clock and sends timed only when the toggle is on'` (theo mẫu test Đoán hình hiện có), `'modeLabel("lookalike") is Dễ nhầm'`, và nhãn tiêu đề phiên trong `Study`.
- [ ] **Step 2: Chạy, xác nhận lỗi.**
- [ ] **Step 3: Triển khai.** Thêm mục chế độ với icon từ `lucide-react` (ví dụ `Copy`/`Split`; chọn icon có sẵn trong phiên bản đang cài, không emoji); `unavailable` cho `lookalike` dùng điều kiện của `image` (`imageQuizAvailable === false` → 'Cần thêm ảnh nhận diện để mở lượt.'); `modePhoto` cho `lookalike` như `image`. Hàm có đồng hồ ở `Study.tsx` và `timed` ở `PilotApp.tsx` nhận cả `lookalike`. Không đổi kiểu câu hỏi.
- [ ] **Step 4: Chạy `npm test`, lint, build, `npm run check:bundle`.**
- [ ] **Step 5: Commit.** `git commit -m "feat(web): Dễ nhầm mode tile, session clock and labels"`

---

### Task 5: Tài liệu và kiểm tra cuối

**Files:**
- Modify: `docs/DEPLOY_RELEASE_20261130.md` (mục "Bản này gồm gì", danh sách test điện thoại, mục "Biết trước"), `README.md` nếu liệt kê chế độ học
- Không có code sản phẩm.

- [ ] **Step 1: Docs.** Ghi: chế độ Dễ nhầm (cách chọn họ hàng, khóa `confusableWith` và rằng chưa có giao diện sửa, nhập qua import hoặc API), giới hạn "cần ảnh nhận diện đã duyệt và ít nhất 2 họ hàng", một mục kiểm tra điện thoại ("Dễ nhầm: ba đáp án đều cùng họ; sau khi chọn sai hiện ghi chú nhận diện; hẹn giờ như Đoán hình").
- [ ] **Step 2: Chạy toàn bộ:** `npm test`, `npm run lint`, `npm run build`, `npm run check:bundle`, `npm run contract:generate` (nếu có thay đổi OpenAPI thì commit, nếu không thì xác nhận không đổi). **Đừng chạy prettier lên `progress-review.vectors.json`.**
- [ ] **Step 3: Commit.** `git commit -m "docs: review ladder and lookalike mode in the release note"`
