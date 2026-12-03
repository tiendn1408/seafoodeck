# Đồng hồ theo server, nhật ký phiên và gia cố: thiết kế ngắn

Trạng thái: chủ dự án duyệt ngày 03/12/2026 ("Duyệt. Dời đồng hồ theo server nha. Start end của người đó bài đó khi nào vẫn nắm được để dễ truy vết").

## Ý định và lý do

- Hai lượt rà (bảo mật và lỗi chức năng) cho thấy: đồng hồ Đoán hình chạy ở trình duyệt, khách khóa máy hoặc đổi tab để tra đáp án mà vẫn lách được, và câu hết giờ bị ghi sai làm bẩn lịch ôn và báo cáo lớp.
- Chủ dự án muốn đồng hồ do server giữ, và biết được từng phiên của từng người bắt đầu, hoạt động lần cuối, kết thúc khi nào, để khi khách báo "bị lỗi giữa chừng" thì truy được.

## Mục tiêu

1. **Đồng hồ server (chỉ chế độ Đoán hình có bật "Tính giờ"):** ngân sách 15 giây × số câu. Server ghi lúc từng câu được hiển thị (`shownAt`, do trình duyệt báo khi ảnh đã tải xong và câu hiện ra, giống lúc đồng hồ cũ chạy lại) và lúc nộp. Thời gian đã dùng = tổng (lúc nộp − `shownAt`) của câu đã nộp, cộng (bây giờ − `shownAt`) của câu đang mở. Không tính lúc xem kết quả và lúc tải ảnh. Đồng hồ **không dừng** khi khóa máy hoặc đổi tab.
2. Nộp quá hạn (đã dùng > ngân sách + 2 giây dung sai) thì server tự chấm là hết giờ bất kể nội dung gửi lên. Trình duyệt báo hết giờ khi server còn hơn 3 giây thì bị từ chối 409 kèm thời gian còn lại để đồng bộ lại. Câu hết giờ ghi `timedOut: true` trong kết quả, **không** cập nhật lịch ôn và **không** vào "mục hay sai nhất" (ghi nhật ký như câu bỏ qua), nhưng tổng kết vẫn nói "Hết giờ, tính là chưa chính xác".
3. **Nhật ký phiên (truy vết):** bảng mới `SessionLog` bền vững (không mất khi phiên đăng nhập hết hạn): người dùng, chế độ, lúc bắt đầu, hoạt động lần cuối, lúc kết thúc và lý do (`completed` hoặc `timeout`), số câu đã nộp và tổng số, số câu hết giờ, có tính giờ hay không, ngân sách, trình duyệt (User-Agent cắt 200 ký tự). Trạng thái hiển thị: Hoàn thành, Hết giờ, Đang học (hoạt động trong 30 phút), Bỏ dở (không kết thúc, im quá 30 phút). Studio, màn chi tiết học viên (quản lý và admin): bảng "Phiên gần đây" 20 dòng.
4. **Gia cố:** đăng nhập kéo dài khi đang dùng (hết hạn trượt, tối đa 7 ngày tuyệt đối); `/auth/me` không cookie bị giới hạn theo IP và phiên đã hết hạn được dọn trong tiến trình API mỗi giờ; gỡ kẹt khi nộp bị 409 (đọc lại phiên, hiện kết quả đã lưu); Caddy thêm CSP, HSTS, giới hạn body; sửa dòng cron theo múi giờ Việt Nam; backup chạy hai lần cùng phút không xóa nhầm.

## Không làm

Đường dẫn ảnh theo từng câu, scrypt mạnh hơn, đổi tên admin, báo lỗi trình duyệt tự động (chỉ có nhật ký phía server và Góp ý có kèm trình duyệt), thông báo đẩy, đồng hồ cho các chế độ khác.

## Cách làm đã cân nhắc

- **Chọn:** đồng hồ tính từ `shownAt` ở server (giữ nguyên ý "không tính lúc xem kết quả và tải ảnh"). Bảng `SessionLog` tách riêng, cập nhật trong cùng giao dịch với lần nộp.
- **Loại:** đồng hồ liên tục từ lúc tạo phiên (không công bằng với mạng chậm, xem kết quả bị trừ giờ); lưu nhật ký chỉ trong `GameSession` (xóa theo phiên đăng nhập khi hết hạn, mất dấu vết).
- Tạm dừng khi ẩn trang: loại vì khách khóa máy để tra đáp án.

## Giới hạn cần biết

- Có migration cộng thêm (`Question.shownAt`, `GameSession.timeBudgetMs`, bảng `SessionLog`). Deploy: migrate → api → web. Web cũ với API mới: không gọi `shown` nên server không có `shownAt`; câu không có `shownAt` không bị trừ giờ (không phạt) và đồng hồ của web cũ vẫn chạy như trước.
- Lỗi do trình duyệt sập không tự báo được; truy vết dựa trên "hoạt động lần cuối" và trạng thái Bỏ dở.
- CSP chặt cần kiểm trên trình duyệt thật ở cả hai host; Studio phải cho phép ảnh/âm thanh từ host học viên.

## Việc để người thực hiện quyết

Tên cột/DTO, tên endpoint `shown`, cách vẽ bảng "Phiên gần đây", cách rút gọn User-Agent thành "Safari · iPhone".
