# Trạng thái triển khai VPS Seafood Deck

## Bản đang chạy

- Ngày triển khai 04/12/2026, giờ Việt Nam. Mã runtime từ `main` ở commit `8e3d45d04bcb6b4da5a7a14cde41dcf281121580`.
- API, web học viên, web Studio và Caddy cùng dùng tag Docker `main-20261204-8e3d45d`, kiến trúc `linux/amd64`. Các image được build từ cây Git của commit trên, nạp qua SSH và đối chiếu layer trên VPS.
- Trang [học viên](https://seafoodeck.tiendn.io.vn) và [Studio](https://seafoodeckstudio.tiendn.io.vn) chạy trong project Compose `seafoodeck-pilot` tại `/opt/seafoodeck-pilot`. Bản nâng cấp sử dụng Postgres và SeaweedFS hiện có.
- Bộ học đang mở vẫn là bản mẫu sáu loài, sáu ảnh thật, ba ảnh Đoán hình và ba tình huống HS. Tài khoản học viên hiện có và mã mời vẫn dùng được.

## Tài khoản demo An

- Trên [trang học viên](https://seafoodeck.tiendn.io.vn), nhập `an@gmail.com` vào ô **Email hoặc tên đăng nhập**. Đây là tên đăng nhập hiện tại của tài khoản An, trước đây dùng `an1`. Tài khoản giữ cùng ID, mật khẩu và tiến độ học.
- Đã kiểm đăng nhập bằng tên mới trên API VPS và xác nhận vẫn mở được bộ học demo.
- Địa chỉ này đang dùng làm tên đăng nhập, chưa xác minh hộp thư. Đăng ký, gửi mã và đặt lại mật khẩu qua email đang tắt. Khi cần đặt lại mật khẩu cho An, quản trị viên dùng **Studio → Người dùng**.

## Tính năng trong bản này

- Trang học viên có chuỗi ngày học và đồng hồ Đoán hình do máy chủ giữ. Studio có nhật ký phiên và lỗi trình duyệt theo học viên.
- Caddy bổ sung CSP theo từng host, HSTS và giới hạn kích thước request. Studio được phép tải ảnh đã ký từ host học viên.
- API kiểm tra quyền theo bộ học trước khi cấp URL media. Cờ ẩn ảnh nhận diện vẫn điều khiển việc hiển thị ảnh hợp lệ cho học viên. Kiểm thử xác nhận nội dung nháp ngoài bộ học không cấp URL cho học viên.
- Ba migration mới gồm `202612030001_session_clock`, `202612040001_client_events_indexes` và `202612050001_email_codes`.

## Cấu hình và phạm vi

- `SELF_SIGNUP=off`. Đăng ký và đặt lại mật khẩu bằng email chờ cấu hình Resend, tên miền gửi thư và kiểm thử nhận mã. Theo [hướng dẫn vận hành pilot](DEPLOY_PILOT.md#đăng-ký-học-viên-bằng-email-self_signup).
- `PASSWORD_REHASH=off` giữ khả năng quay về API trước đợt nâng cấp. API mới vẫn xác thực được mật khẩu đang dùng.
- **Chưa chạy trên VPS:** chế độ Dễ nhầm và lịch ôn kéo dài đến 60 ngày đã gộp vào `main` (commit `73645f4`, 04/12/2026) nhưng VPS vẫn chạy `8e3d45d`. Bản mới không có migration; khi triển khai, đưa API lên trước web (web mới gọi chế độ mà API cũ từ chối). Ghi chú triển khai và cách quay lại nằm trong [DEPLOY_RELEASE_20261130.md](DEPLOY_RELEASE_20261130.md) (mục thang ôn mới, mục Dễ nhầm). Dễ nhầm cần ảnh nhận diện đã duyệt và dữ liệu họ, nên với bộ mẫu sáu loài hiện tại sẽ báo chưa đủ mục.

## Kết quả kiểm tra

- Chạy 1.648 test tự động trên mã nguồn, smoke trên chính các image và 52 ca Playwright trên desktop và viewport mobile. Sáu ca được bỏ qua theo cấu hình thiết bị.
- Trên VPS, cả sáu dịch vụ healthy; chỉ Caddy mở cổng 80/443. Hai domain trả 200 qua HTTPS với CSP và HSTS. Host học viên trả 404 cho đường quản trị. Host Studio trả 401 khi chưa đăng nhập.
- Xác nhận mã mời mở được bộ 6 loài và 3 bài HS. API tạo được phiên Đoán hình 3 ảnh với 45 giây. Studio đọc được danh sách phiên gần đây, nhật ký lỗi trình duyệt, góp ý và báo cáo.
- Chromium ở viewport mobile trên domain thật đăng nhập được bằng tài khoản demo, tải đủ sáu ảnh và mở được bốn chế độ. Chưa kiểm tiếng trên điện thoại thật.
- Bộ học demo tiếp tục dùng release `c4d063b5-3a5f-4d4c-8a2f-943cb48d59ae`. Số bản ghi trước và sau triển khai khớp. Chưa có release công khai.

## Sao lưu và quay về bản trước

- Bản sao trước triển khai ở `/opt/seafoodeck-pilot/.local/deploy-backups/before-main-20261204-20261204T085619Z`. Có dump PostgreSQL đã kiểm danh mục khôi phục, 300 object media kèm manifest và cấu hình image trước khi đổi.
- Khi quay về bản trước, lấy các giá trị image từ bản sao cấu hình. Tạo lại hai web trước, API sau, rồi `edge`. Các migration đợt này chỉ bổ sung schema và có thể giữ khi quay về image trước. Xem [ghi chú phát hành và thứ tự rollback](DEPLOY_RELEASE_20261130.md#6-quay-lại-nếu-cần).
