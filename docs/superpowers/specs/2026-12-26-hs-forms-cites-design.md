# Đợt 5: mã HS theo dạng hàng, nhãn CITES, tên thương mại

Ngày 26/12/2026. Chủ dự án chọn hướng B (bảng tra kèm game) và giữ cả 5 đề xuất.

## Vì sao

Người mới vào ngành hay tưởng một loài có một mã HS. Thực tế dạng hàng đổi thì mã đổi: cá ngừ vây vàng nguyên con đông lạnh là 0303.42, phi lê đông lạnh là 0304.87. App hiện chỉ có 3 hồ sơ HS nên lượt nào cũng lặp lại. Hồ sơ loài chưa cho biết mã HS, chưa cho biết loài có bị CITES kiểm soát không.

**Đạt khi:** mở hồ sơ một loài thấy mã theo từng dạng hàng kèm nguồn; chơi được một lượt đoán mã 10 câu; thêm dữ liệu cho loài mới trong Studio là có thêm câu, không sửa code.

**Không làm:** mã 8 số, thuế suất, tư vấn khai báo, giá, độ hiếm, tự tra CITES qua mạng, tình huống nhiều bước mới.

**Hỏng nếu:** người học tưởng mã ở đây dùng khai báo được; không thấy nhãn CITES mà hiểu là được buôn bán tự do; nhập mã cho một loài làm mất ảnh của loài đó.

## Các hướng đã cân nhắc

| Hướng                                           | Được                                                | Mất                                        |
| ----------------------------------------------- | --------------------------------------------------- | ------------------------------------------ |
| A. Chỉ tra cứu                                  | Nhanh nhất                                          | Lại toàn phần học                          |
| **B. Tra cứu + game từ cùng dữ liệu (đã chọn)** | Một lần nhập dùng hai chỗ, số câu tăng theo số loài | Dữ liệu sai thì đáp án sai, nên phải duyệt |
| C. Tình huống nhiều bước                        | Sâu nhất                                            | Phải soạn từng bài, khung đã có sẵn        |

Quyết định cũ (18/11) không sinh câu hỏi từ `hsHints` vẫn đúng: dữ liệu đó không có nguồn. Đợt này dùng khóa mới, có nguồn từng dòng, và không đọc `hsHints`.

## Dữ liệu

Nằm trong `Revision.data`, đều tùy chọn. Không migration, không biến môi trường mới.

- `hsForms`: tối đa 12 dòng `{ form, hs6, source }`.
  - `form`: dạng hàng, 1–120 ký tự. Không trùng trong một loài (so sau khi bỏ khoảng trắng thừa, không phân biệt hoa thường).
  - `hs6`: đúng dạng `0304.87`.
  - `source`: bắt buộc, 1–500 ký tự, gồm phiên bản danh mục và lời văn của mã.
- `cites`: `{ status, appendix?, source, checkedAt, note? }`.
  - `status` là `listed` hoặc `not_listed`. `appendix` là `I`, `II` hoặc `III`, bắt buộc khi `listed`, cấm khi `not_listed`.
  - `checkedAt` là ngày `YYYY-MM-DD` có thật, không ở tương lai. `source` bắt buộc. `note` tối đa 300 ký tự.
  - **Không có `cites` nghĩa là chưa kiểm.**
- `jaTrade`: khóa đã có, chỉ thêm chỗ nhập.

`validateItem` kiểm tất cả và báo lỗi 400 tiếng Việt, nêu số dòng sai. `tradeRestriction` và `hsHints` cũ vẫn chỉ hiện trong Studio.

## Duyệt

- Mỗi lần sửa là một revision mới, nên duyệt revision là duyệt đúng các dòng HS và CITES trong đó.
- Khi revision có `hsForms` hoặc `cites`, API duyệt đòi `tradeConfirmed: true`; thiếu thì trả 400. Studio liệt kê các dòng đó và có ô "Tôi đã đối chiếu mã HS và CITES với nguồn" trước nút duyệt.
- Bộ chính thức vốn chỉ nhận revision đã duyệt nên chỉ có dòng đã duyệt. Bộ nội bộ dùng được bản nháp và phải hiện nhãn **Nháp, chưa duyệt**.

## Người học thấy gì

**Hồ sơ loài**

```
Mã HS theo dạng hàng            [Nháp, chưa duyệt]
  Nguyên con đông lạnh    0303.42   ▸ Nguồn
  Phi lê đông lạnh        0304.87   ▸ Nguồn
  Mã 6 số để học, không dùng khai báo hải quan.

CITES
  Không có trong danh mục CITES khi đối chiếu ngày 26/12/2026.  ▸ Nguồn
  Vẫn cần kiểm quy định của từng nước.
```

- Loài có `hsForms` thì bảng này thay danh sách "Dạng hàng tham khảo". Loài không có thì giữ danh sách cũ và ghi "Chưa có mã HS cho loài này."
- `listed`: nhãn "CITES Phụ lục II" cạnh nhóm loài, ở cả hồ sơ và thẻ Thư viện, kèm câu "Buôn bán quốc tế cần giấy phép CITES." Với Phụ lục I: "Thường bị cấm buôn bán thương mại quốc tế." Có `note` thì hiện thêm.
- Chưa kiểm: "Chưa kiểm CITES cho loài này."

**Trang chủ:** thêm ô **"Đoán mã HS"** cạnh "HS theo dạng hàng", ghi "Biết loài và dạng hàng, chọn mã 6 số." và số câu. Chọn được theo nhóm loài như các ô khác. Không đủ dữ liệu thì "Chưa mở" kèm lý do.

**Trong lượt**

```
        [ảnh nếu có]
Cá ngừ vây vàng · Thunnus albacares
Phi lê đông lạnh vào mã nào?
[0303.42]  [0304.87]
[0303.63]  [0304.71]

✓ 0304.87
Cùng loài này: Nguyên con đông lạnh là 0303.42.
Mã để học, không dùng khai báo.            [Tiếp]
```

- **Không tính giờ**, vì đây là câu cần suy luận, không phải phản xạ. Công tắc tính giờ không áp dụng cho lượt này.
- Trả lời xong thì chờ bấm "Tiếp" để kịp đọc. Mỗi mã sai cũng hiện nó thuộc dạng hàng nào, lấy từ dữ liệu trong bộ.
- Có ảnh nhận diện dùng được thì hiện, không có thì bỏ khung ảnh.

## Luật ra câu hỏi (ở máy chủ)

Mode mới `hsform`. Trang chủ và lúc mở lượt dùng chung một bộ hàm thuần, nên số câu hiện ra luôn mở được. Web không giữ ngưỡng nào.

1. Mục tiêu là một cặp **loài + mã**. Nhiều dạng hàng chung một mã thì chỉ là một mục tiêu, chọn ngẫu nhiên một dạng để hỏi.
2. Tối đa 10 câu, tối thiểu 3. Mỗi loài tối đa 2 mã một lượt; hỏi hết loài một vòng rồi mới tới mã thứ hai.
3. Mỗi câu 4 mã khác nhau, tối thiểu 3. Mã sai chỉ lấy từ dữ liệu trong bộ, theo thứ tự: mã khác của chính loài đó, mã cùng dạng hàng của loài cùng nhóm, cùng dạng hàng của loài khác, rồi các mã còn lại.
4. Hai mục cùng tên khoa học được coi là một loài. Nếu cùng loài, cùng dạng hàng mà ghi hai mã khác nhau thì **không hỏi dạng đó**.
5. Chọn theo nhóm thì chỉ hỏi loài trong nhóm, mã sai vẫn lấy từ cả bộ.

## Tiến độ và ôn

- Kỹ năng ghi là `hs` (đã có). Mục tiêu là `<itemId>/hs/<hs6>`, cùng kiểu với `/listening/<kind>`.
- Chọn như vậy để quay lại bản cũ vẫn an toàn: API cũ không dựng được mục này thì bỏ qua, còn một kỹ năng lạ sẽ làm hỏng cả lượt "Thả lưới".
- Mã trong dữ liệu được sửa thì mục cũ tự rời lịch ôn, mã mới tính từ đầu.
- Thanh "HS" đếm cả hồ sơ và cặp loài + mã; tổng cũng vậy, đơn vị đổi thành "mục". Con số trên thanh vì thế có thể giảm tỷ lệ sau khi thêm dữ liệu.
- Danh sách ôn, tổng kết, Studio và báo cáo lớp hiện tên dạng "Cá ngừ vây vàng · 0304.87". Trước khi trả lời, danh sách ôn chỉ hiện "Cá ngừ vây vàng · mã HS" để không lộ đáp án.
- Không đếm vào huy hiệu số loài đã học, vì đoán mã không phải nhớ tên loài.
- "Chơi lại" giữ nhóm đã chọn.

## Studio

- Form sửa loài thêm: bảng dạng hàng + mã + nguồn (thêm, xóa dòng, gợi ý dạng hàng đã dùng ở loài khác), phần CITES và ô tên thương mại Nhật.
- **Sửa lỗi có sẵn:** "Lưu revision nháp mới" đang tạo bản không có ảnh và hồ sơ HS. Studio sẽ gửi kèm `fromRevisionId`, API chép ảnh, audio và hồ sơ HS của bản gốc sang, trong cùng một giao dịch. Bản gốc phải thuộc đúng loài đó. Hồ sơ HS chép sang ở trạng thái nháp, giống nút "Tạo nháp mới". Lưu mà không đổi gì thì trả lại bản cũ như hiện nay. Nhập CSV không đổi.

## Nội dung nháp

File `docs/content/trade-draft.json`, khớp loài theo **tên khoa học** (kể cả tên cũ) vì mã loài trên VPS khác trên máy này:

- Mã HS 6 số cho 21 loài, chỉ Chương 03, các dạng: tươi/ướp lạnh, nguyên con đông lạnh, phi lê đông lạnh, và dạng tương ứng cho tôm, mực, bạch tuộc, nghêu, vẹm. Nguồn: danh mục HS 2022 của WCO, Chương 3. Loài không được nêu tên trong danh mục mà rơi vào "Other" thì ghi rõ điều đó.
- CITES cho 21 loài: không có loài, chi, họ hay bộ nào của chúng trong phụ lục của Quy định (EU) 2026/1383. Ghi đúng nguồn này; chưa đọc được trang của CITES.
- Thêm 2 loài thuộc CITES Phụ lục II, chưa có ảnh: cá chình châu Âu (_Anguilla anguilla_) và cá tầm Siberia (_Acipenser baerii_).
- Tên thương mại Nhật chỉ điền khi ghi chú hiện có đã nêu.

Script `scripts/apply-trade-draft.mjs` nhập file này qua API: có `--dry-run`, chạy lại không trùng, không tự duyệt, không tự xuất bản, từ chối máy chủ không phải máy này trừ khi có `--allow-nonlocal`. Đưa nội dung lên VPS là việc chủ dự án quyết riêng.

## Triển khai

API trước, chờ healthy, rồi web học viên và Studio. Trang đang mở cần tải lại. Quay lại: web trước, API sau, không phục hồi DB; lượt "Đoán mã HS" đang mở dở có thể không chơi tiếp được.

## Kiểm

- Hàm thuần: đủ 5 luật, dữ liệu mâu thuẫn, bộ chỉ có một mã, 1.000 loài, số đếm khớp lúc mở lượt.
- API: 400 cho từng kiểu dữ liệu sai; duyệt thiếu xác nhận; chép ảnh và hồ sơ khi lưu; bộ nội bộ và bộ chính thức; đáp án không có trong câu hỏi trước khi trả lời.
- Web: 320 px, bàn phím, trình đọc màn hình, đủ ba trạng thái CITES.
- Chơi thật trên stack của máy này: cả bộ, theo nhóm, ôn lại, chơi lại sau khi tải trang.
