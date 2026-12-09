# Thẻ trò chơi dùng biểu tượng, lượt chơi dài hơn, bộ học demo lớn hơn: thiết kế ngắn

Ngày 10/12/2026. Chủ dự án nhận xét: ảnh loài trên thẻ trò chơi làm tưởng đó là danh sách loài; mỗi lượt 3 câu và 11 loài quá ít để demo. Chủ dự án chọn tăng cả số câu mỗi lượt lẫn số loài; vị trí mục "Luyện nghiệp vụ" giữ nguyên.

## 1. Thẻ trò chơi dùng biểu tượng
- Bỏ ảnh loài khỏi vòng tròn của 5 thẻ trong "Luyện nghiệp vụ". Mỗi thẻ luôn hiện biểu tượng lucide của trò đó (Flashcard `BookOpen`, Ghép tên `Tags`, Đoán hình `ScanLine`, Dễ nhầm `Split`, HS `PackageCheck` — đang có sẵn trong `modes`), cỡ lớn hơn hiện tại, mỗi trò một màu nền vòng tròn lấy từ biến màu sẵn có (`--deep-accent`, `--group-crustacean`, `--group-mollusc`, `--action`, …). Thẻ tắt vẫn mờ như cũ.
- Vị trí mục, tên mục, hai ô chọn loài và hướng ghép giữ nguyên.

## 2. Lượt chơi dài hơn
- Đoán hình, Dễ nhầm: tối đa **5 câu** (đủ dữ liệu thì 5, thiếu thì ít nhất 3 như hiện nay; dưới 3 vẫn báo lỗi như cũ). Đồng hồ vẫn 15 giây mỗi câu, nên 5 câu là 75 giây.
- Ghép tên: tối đa **5 cặp**, ít nhất 3.
- Nghe và chọn tên (đang ẩn): theo cùng quy tắc tối đa 5, ít nhất 3, cho nhất quán.
- Giữ nguyên: Flashcard (3 thẻ = 3 tên Anh, Nhật, khoa học của một loài); HS (3 hồ sơ được chọn có chủ đích: hai mã cùng loài khác dạng hàng và một hồ sơ thiếu dữ kiện).
- `imageQuizAvailable` và `lookalikeAvailable` vẫn nghĩa là "mở được lượt" (đủ 3). Thẻ trang chủ ghi "3–5 câu", "3–5 cặp".
- Ôn tập (review), làm lại câu sai (retry), tiến độ, thành tích, combo không đổi luật; chỉ số câu trong một phiên thay đổi. Mọi chỗ đang giả định đúng 3 câu cho các chế độ trên phải được tìm và sửa (test, tổng kết, dây phao, `budgetFor`).

## 3. Bộ học demo lớn hơn (nội dung, không phải code)
- Nguồn tên: `docs/sources/prototype-import/species.json` (100 loài, đã đúng định dạng nhập, gắn nhãn "chưa kiểm chứng"). Đợt này lấy khoảng 12 loài thuộc 4 họ có từ 2–6 loài: tôm he **Penaeidae** (tôm sú, tôm thẻ chân trắng), mực bay **Ommastrephidae** (4), cá hồi **Salmonidae** (4), cá khế/cá nục **Carangidae** (chọn 3–4 loài phổ biến). Không trùng loài đã có trên VPS.
- Tôi soạn file dữ liệu nháp `docs/content/` theo mẫu hai lần trước, kèm ảnh Wikimedia Commons có giấy phép rõ, đã xem từng ảnh; loài nào không tìm được ảnh nhận diện tốt thì bỏ khỏi đợt. Mục tiêu: bộ học khoảng 23 loài, Đoán hình và Dễ nhầm đủ 5 câu khác nhau mỗi lượt, Dễ nhầm có 5–6 họ.
- Tên Việt, tên Nhật và ghi chú nhận diện là nháp, chờ người am hiểu đối chiếu (như CONTENT-01). Phiên VPS nhập qua API, dừng ở bước duyệt và bước xuất bản để chủ dự án đồng ý.

## Không làm
- Không đổi điều hướng, không thêm tab, không đổi vị trí mục.
- Không đổi HS và Flashcard.

## Hướng đã cân nhắc
- Giữ ảnh loài nhưng thêm nhãn "trò chơi": vẫn dễ nhầm, bỏ.
- Cho người học chọn số câu (3/5/10): thêm thao tác và nhiều trường hợp; để sau nếu cần.
