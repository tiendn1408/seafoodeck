# Nút "Góp ý" và báo cáo gộp cho quản lý: thiết kế ngắn

Trạng thái: đã duyệt bởi chủ dự án ngày 30/11/2026 (trong hội thoại). Mục đích: cho khách dùng thử một tuần và có dữ liệu để cải thiện nội dung. Chủ dự án deploy một lần sau khi xong hai phần này.

## Ý định và lý do

Khách dùng thử cần chỗ báo lỗi ngay trong app (mất ngữ cảnh nếu nhắn riêng), và người quản lý cần thấy cả nhóm cùng nhầm ở đâu (hiện chỉ xem được từng học viên). Không thêm tính năng học mới, không đổi cách chấm.

## Mục tiêu

- **Góp ý:** nút "Góp ý" trong vỏ app học viên (học viên có tài khoản và khách thử bằng mã mời). Form: loại (`Lỗi`, `Nội dung sai`, `Ý kiến`), nội dung 1 đến 1000 ký tự. Tự đính kèm trang đang xem, loại thiết bị, cỡ màn hình và, khi đang làm bài, phiên, câu hỏi và nhãn mục. Giới hạn 10 góp ý mỗi giờ mỗi phiên đăng nhập.
- **Hộp thư Studio:** màn "Góp ý" cho quản lý và admin: mới nhất trước, lọc Mới/Đã xem/Tất cả, người gửi (tên học viên hoặc "Khách thử"), nội dung, ngữ cảnh, nút "Đã xem" bật/tắt.
- **Báo cáo gộp:** màn "Báo cáo" cho quản lý và admin: dải số (học viên có học trong 7 ngày, số phiên, độ chính xác theo kỹ năng) và bảng "Các mục hay sai nhất" (mục, kỹ năng, số học viên, số lượt, số sai, tỉ lệ sai), chọn 7 ngày, 30 ngày hoặc tất cả, có xuất CSV. Chỉ hiện mục có ít nhất 3 lượt và 2 học viên khác nhau.
- Số gộp, không lộ từng học viên (từng người vẫn xem ở màn hiện có).

## Không làm

- Không thông báo đẩy, không nhắc học, không trả lời góp ý trong app, không đính ảnh chụp màn hình.
- Không đổi nhật ký làm bài, lịch ôn, chấm điểm, hay hợp đồng của các API hiện có.
- Nhân viên nội dung (`editor`, `reviewer`, `publisher`) không thấy hộp thư và báo cáo.

## Cách làm (đã cân nhắc)

- **Chọn:** bảng mới `Feedback` (thêm bảng và một migration cộng thêm, không đổi bảng cũ), API `POST /feedback`, `GET /manager/feedback`, `POST /manager/feedback/:id/seen`, `GET /manager/report`, `GET /manager/report.csv`; hai màn mới ở Studio; một hộp thoại ở web học viên. Báo cáo tính từ bảng `LearningAttempt` có sẵn: chỉ lượt làm lần đầu (`attemptNumber = 1`), loại câu bỏ qua và tự chấm, loại học viên đã bị khóa.
- Loại: đường dẫn ra Google Form hoặc Zalo (mất ngữ cảnh trang và câu hỏi); lưu góp ý vào bảng `Audit` (trộn nhật ký quản trị với nội dung khách, khó lọc).

## Giới hạn cần biết

- Có migration (cộng thêm). Khi deploy API lên trước web; migration chạy tự động như các lần trước.
- Báo cáo tính trong bộ nhớ trên số dòng nhật ký (quy mô pilot); nếu số lượt tăng rất lớn cần chuyển sang SQL gộp.
- Khách thử bằng mã mời không có nhật ký làm bài nên không vào báo cáo; góp ý của họ vẫn nhận.
- Chưa kiểm trên điện thoại thật; kiểm bằng Chromium và WebKit trên máy Mac.

## Việc để người thực hiện quyết

Tên cột và kiểu DTO, kiểu dáng hộp thoại và hai màn Studio (theo token và kiểu hiện có), cách đưa ngữ cảnh bài đang làm từ màn học vào hộp thoại, chữ trên nút và thông báo.
