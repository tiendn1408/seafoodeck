# Thang ôn dài hơn và bài luyện loài dễ nhầm: thiết kế ngắn

Ngày 04/12/2026. Chủ dự án đã chọn hướng A (tự suy ra từ cùng họ) có chừa chỗ cho B (danh sách do admin duyệt).

## Vì sao
- Lịch ôn hiện dừng ở 14 ngày (bậc 0-3: 1, 3, 7, 14), nên kiến thức dài hạn chưa được củng cố.
- Đáp án nhiễu của Đoán hình chọn ngẫu nhiên, nên hai loài giống nhau gần như không bao giờ đứng cạnh nhau. Lỗi nghiệp vụ thật (tôm sú và tôm thẻ, các loài cá cùng họ) không được luyện.

## Mục tiêu, không mục tiêu
- Mục tiêu: (1) thang 1, 3, 7, 14, 30, 60 ngày; (2) chế độ `lookalike` ("Dễ nhầm"): câu Đoán hình mà các đáp án đều là loài họ hàng.
- Không làm: bảng xếp hạng, học máy, màn Studio để sửa danh sách cặp (B chỉ chừa chỗ dữ liệu, chưa có giao diện), phân tích lỗi nhầm của học viên.
- Không được làm hỏng: dữ liệu tiến độ đang có, các phiên đang chạy, mốc "Đã vững" (vẫn từ bậc 3).

## Việc 1: thang ôn
- `INTERVAL_DAYS` = `[1, 3, 7, 14, 30, 60]`, bậc tối đa 5, ở **cả hai nơi** phải giữ giống nhau: `apps/web/src/domain/review.ts` và `apps/api/src/progress-review.ts` (cộng file vector `progress-review.vectors.json` và test sinh lại).
- Luật lên bậc giữ nguyên (câu trả lời đầu tiên, tự chấm tự động, phiên khác, đã đến hạn, cùng phiên bản nội dung). Sai thì về bậc 0.
- Hiển thị "Đã vững" và các thang trong giao diện vẫn tính từ bậc 3; bậc 4-5 chỉ là khoảng ôn dài hơn. Dữ liệu cũ (bậc ≤ 3) không đổi; mục ở bậc 3 sẽ lên mốc 30 ngày ở lần ôn đúng kế tiếp.
- Mọi chỗ khác đang giả định bậc tối đa là 3 (`Math.min(.., 3)`, các thang hiển thị, nhật ký tiến độ, test) phải được tìm và sửa; người xây tìm bằng grep `stage`.

## Việc 2: chế độ `lookalike`
- API: `mode = 'lookalike'` thêm vào danh sách chế độ hợp lệ. Câu hỏi có kiểu `image` và kỹ năng `image` như Đoán hình (cùng ảnh gốc đã duyệt, cùng đồng hồ máy chủ 15 giây mỗi câu, cùng giải thích bằng ghi chú nhận diện `identification` sau khi trả lời, cùng cách ghi tiến độ và nhật ký phiên). Chỉ khác cách chọn đáp án nhiễu.
- Nhóm họ hàng của một mục, theo thứ tự ưu tiên:
  1. **B (chừa chỗ):** nếu dữ liệu bản ghi (`Revision.data`) có `confusableWith: string[]` (danh sách `externalId`) không rỗng thì dùng các mục đó. Khóa này đi qua quy trình duyệt và xuất bản bản ghi sẵn có nên "admin duyệt" đã có sẵn; chưa có giao diện sửa trong Studio. Nếu danh sách do admin duyệt cho ít hơn 2 loài thì bổ sung bằng cùng họ.
  2. **A:** cùng `data.family`; nếu thiếu họ thì cùng chi (từ đầu tiên của tên khoa học).
  3. Không đủ: mục đó bị bỏ khỏi phiên (không trộn đáp án ngẫu nhiên vào).
- Mục mục tiêu chỉ vào phiên khi có ảnh nhận diện hợp lệ như Đoán hình và có ít nhất 2 loài họ hàng với tên Việt phân biệt được trong bộ học đã xuất bản. Mỗi câu 3 đáp án: đáp án đúng cộng 2 loài họ hàng chọn ngẫu nhiên. Tên Việt trùng nhau thì bỏ (như `distinctNames` hiện có).
- Quy tắc ẩn ảnh nhận diện (`HIDE_IDENTIFICATION_MEDIA`) và giới hạn nội dung `internal` áp dụng y như Đoán hình.
- Không đủ mục (ít hơn 3 câu): trả lỗi tiếng Việt rõ ràng, gợi ý học Đoán hình.
- Web: một lựa chọn chế độ mới "Dễ nhầm" cạnh Đoán hình, dùng lại giao diện câu hỏi Đoán hình, bật hẹn giờ như Đoán hình. Không dùng emoji; icon từ thư viện đang dùng.

## Hướng đã cân nhắc
- A tự suy ra (chọn), B chỉ danh sách thủ công (cần người nhập trước khi dùng được), C từ lỗi nhầm của học viên (không chọn vì đáp án nhiễu hiện ngẫu nhiên nên chưa có dữ liệu). Chủ dự án chọn A có chừa chỗ cho B vì thực tế admin sẽ duyệt theo họ hoặc theo cặp.

## Giao cho người xây
- Tên cụ thể của hàm, vị trí chọn họ hàng (đề xuất một file nhỏ `lookalike.ts` có test), nhãn tiếng Việt chính xác của chế độ, và chỉnh test e2e nếu cần.
- Số loài đủ điều kiện thực tế trên bộ học thật chưa biết; kết quả có thể là "chưa đủ mục" cho tới khi nội dung bổ sung.
