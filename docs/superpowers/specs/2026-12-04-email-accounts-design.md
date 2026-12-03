# Đăng ký và đăng nhập bằng email: thiết kế ngắn

Trạng thái: chủ dự án duyệt ngày 04/12/2026 ("B nha", rồi "Theo khuyến nghị, Resend + mã 6 số").

## Ý định và lý do

Khách dùng thử tự đăng ký, không cần admin tạo tay từng tài khoản. Email là tên đăng nhập. Xác nhận bằng mã 6 số nhập trong app (link trong thư hay mở sang trình duyệt khác trên điện thoại, mất phiên). Quên mật khẩu cũng qua mã gửi email.

## Mục tiêu

1. **Đăng ký:** email, tên hiển thị, mật khẩu (tối thiểu 8 ký tự như học viên hiện nay) -> API gửi mã 6 số (hiệu lực 15 phút, sai quá 5 lần thì hỏng mã, gửi lại sau 60 giây) -> nhập mã -> tạo tài khoản vai trò `student` và đăng nhập luôn.
2. **Đăng nhập:** ô "Email hoặc tên đăng nhập". Tài khoản email dùng `username = email` (chữ thường, tối đa 80 ký tự) nên đường đăng nhập, khóa chỉ mục không phân biệt hoa thường và mọi màn quản trị hiện có giữ nguyên. Tài khoản cũ đăng nhập như trước.
3. **Quên mật khẩu:** email -> mã 6 số -> mật khẩu mới. Chỉ áp dụng cho tài khoản vai trò `student` có tên đăng nhập dạng email. Đổi mật khẩu thu hồi mọi phiên đăng nhập của tài khoản đó. Tài khoản nhân viên (admin, quản lý, biên tập...) không đặt lại được bằng email.
4. **Không lộ việc email đã có tài khoản hay chưa:** các điểm gọi xin mã luôn trả 202 cùng nội dung; nếu email đã có tài khoản thì thư gửi đi là thư "đã có tài khoản, hãy đăng nhập hoặc đặt lại mật khẩu" (đăng ký) hoặc không gửi gì (quên mật khẩu với email lạ).
5. **Chống lạm dụng:** tối đa 10 lượt xin mã mỗi giờ mỗi IP, 5 thư mỗi giờ mỗi email, 30 lượt nhập mã mỗi giờ mỗi IP, trần đăng ký mới 200 mỗi ngày (`SIGNUP_DAILY_CAP`); công tắc `SELF_SIGNUP` (mặc định tắt); chưa cấu hình gửi thư thì các điểm này trả 503 "Đăng ký chưa mở".
6. **Gửi thư:** Resend qua HTTPS (`POST https://api.resend.com/emails`, khóa `RESEND_API_KEY`, người gửi `MAIL_FROM`, không thêm thư viện). Môi trường local và test dùng `MAIL_TRANSPORT=capture`: thư được in ra nhật ký API thay vì gửi (không có điểm gọi HTTP nào để đọc thư).
7. **Màn hình web:** đăng nhập thêm "Tạo tài khoản" và "Quên mật khẩu?" (chỉ hiện "Tạo tài khoản" khi server báo mở đăng ký); màn đăng ký, màn nhập mã (một ô số, `autocomplete="one-time-code"`, `inputmode="numeric"`), màn quên mật khẩu, màn đặt mật khẩu mới.

## Không làm

Link xác nhận trong thư, đổi email, thêm email cho tài khoản cũ (admin vẫn tạo tài khoản theo cách hiện có), đăng nhập mạng xã hội, đặt lại mật khẩu cho nhân viên bằng email, xác thực hai bước.

## Cách làm đã cân nhắc

- **Chọn:** `username = email` (không đổi bảng `User`); bảng mới `EmailCode` giữ mã băm, mục đích (`signup` hoặc `reset`), số lần thử, hạn, và với đăng ký giữ luôn mật khẩu đã băm và tên hiển thị cho đến khi mã đúng (không tạo tài khoản chưa xác nhận nên không ai chiếm email của người khác).
- **Loại:** thêm cột `email` riêng (cần đồng bộ hai nơi, đổi nhiều màn quản trị); tạo `User` chưa xác nhận rồi xác nhận sau (cho phép chiếm email).
- Mã 6 số được băm (HMAC-SHA256 với bí mật máy chủ và email); kẻ có DB vẫn đoán được 10^6 khả năng, nên phải đi kèm hạn 15 phút và giới hạn số lần thử trực tuyến. Chấp nhận.

## Giới hạn cần biết

- Cần migration cộng thêm `202612050001_email_codes` (một bảng). Quay lại API cũ: bảng thừa, vô hại.
- Phải thêm bản ghi DNS (SPF, DKIM) ở tên miền gửi thì thư mới vào hộp thư chính; chủ dự án làm trên Resend và nhà cung cấp tên miền.
- Email là dữ liệu cá nhân: lưu trong `User.username`, hiện trong Studio như tên đăng nhập; xóa tài khoản xóa email. Cần nêu khi cho khách ngoài dùng.
- Không có xác minh bằng link nên thư bị lạc hoặc vào spam thì khách chỉ có cách "gửi lại mã".

## Việc để người thực hiện quyết

Tên endpoint và DTO ngoài các tên đã ghi trong plan, nội dung thư tiếng Việt, kiểu dáng màn hình theo mẫu màn đăng nhập hiện có.
