# Gia cố đợt 2 và truy vết lỗi trình duyệt: thiết kế ngắn

Trạng thái: chủ dự án duyệt ngày 03/12/2026 ("Duyệt. Chưa làm thì làm") cho các mục đã tách ở đợt trước. Các lựa chọn dưới đây do người thiết kế quyết và ghi rõ để chủ dự án kiểm.

## Ý định

Đóng các lỗ còn lại từ hai lượt rà ngày 03/12: lộ đáp án Đoán hình qua thư viện, mật khẩu băm yếu, khóa đăng nhập admin từ xa, lách đồng hồ bằng trình duyệt sửa, không thấy lỗi trình duyệt của khách; cộng vài lỗi nhỏ.

## Làm

1. **Ẩn ảnh nhận diện khỏi thư viện (chống lộ đáp án).** Chi tiết loài trong danh mục (`catalog.ts`, `media`) liệt kê cả tài sản vai trò `identification` (ảnh dùng cho câu Đoán hình), và `GET /media/:id/url` cho học viên lấy ảnh đó theo id: học viên mở loài trong thư viện, thấy ảnh, so với câu hỏi. Học viên và khách thử (mọi vai trò ngoài editor, reviewer, publisher, admin) **không** thấy tài sản `identification` trong danh sách media của loài và `GET /media/:id/url` trả 404 cho chúng, **nhưng chỉ khi bật biến `HIDE_IDENTIFICATION_MEDIA=on|true` (mặc định TẮT = như cũ)**: trong mô hình nội dung thật, ảnh bìa loài chính là tài sản `identification`, nên bật mặc định sẽ làm mất mọi ảnh loài; chủ sở hữu chỉ bật khi mọi loài Đoán hình có ảnh `profile` riêng đã duyệt; ảnh trong câu hỏi vẫn do phiên cấp URL ký như hiện nay. Studio không đổi. Không làm âm thanh (bản thu phát âm là tài liệu học, nằm trong thư viện có chủ đích).
2. **Băm mật khẩu mạnh hơn.** scrypt N=2^15, r=8, p=3 (tương đương khuyến nghị OWASP), định dạng mới có ghi tham số (`scrypt$N$r$p$salt$hash`), vẫn đọc được định dạng cũ `salt:hash`; đăng nhập đúng với băm cũ thì băm lại ngầm; kiểm tra mật khẩu bất đồng bộ (không chặn máy chủ). Băm giả cho tên không tồn tại dùng cùng tham số.
3. **Khóa đăng nhập không khóa người thật.** Hiện 10 lần sai theo tên đăng nhập khóa tên đó 10 phút, nên kẻ lạ khóa được `owner`. Đổi: hạn mức theo cặp (IP, tên đăng nhập) 10 lần/10 phút; hạn mức theo riêng tên đăng nhập nâng lên 100 lần/10 phút; IP đã đăng nhập thành công với tên đó trong 24 giờ qua không bị khóa theo tên. `init-pilot` mặc định tạo tên admin ngẫu nhiên dạng `admin-xxxxxx` cho cài mới (VPS hiện có giữ `owner`; tài liệu chỉ cách tạo admin mới và khóa `owner`).
4. **Nhật ký lỗi trình duyệt.** Bảng mới `ClientEvent` (người dùng, phiên học nếu có, loại `error`/`unhandledrejection`/`api`, thông điệp ≤200 ký tự, trang, trình duyệt, lúc). `POST /client-events` cho học viên (vai trò `student`; giới hạn 20 sự kiện/giờ/phiên đăng nhập, thông điệp cắt, không nhận nội dung câu trả lời); web học viên gửi lỗi chưa bắt (`error`, `unhandledrejection`) và lỗi mạng của các lệnh nộp/bắt đầu phiên (chỉ mã trạng thái và đường dẫn đã bỏ tham số), chống lặp. Studio: bảng "Phiên gần đây" thêm cột "Lỗi" (số sự kiện trong khoảng phiên) và mục "Lỗi trình duyệt gần đây" của học viên (20 dòng: giờ, loại, thông điệp, trang).
5. **Đồng hồ khó lách hơn.** Trong phiên tính giờ, câu đã nộp mà không có `shownAt` bị tính từ lúc nộp câu trước (hoặc lúc tạo phiên) đến lúc nộp. Trình duyệt không gọi `shown` không còn thêm giờ; trình duyệt bị sửa cố tình gọi `shown` ngay trước khi nộp vẫn được ít giờ hơn thực tế (chấp nhận: chống gian lận mức khách thường). Công tắc "Tính giờ" vẫn là lựa chọn của người học (giữ thiết kế đã duyệt).
6. **Lỗi nhỏ:** "7 ngày" ở báo cáo lớp dùng 7 ngày lịch Việt Nam như bảng học viên; `crypto.randomUUID` có phương án thay cho iOS Safari trước 15.4; chỉ mục `GameSession.actorId` và `AuthSession.userId`; `S3_PUBLIC_ENDPOINT` rỗng xử lý giống nhau ở compose và API (rỗng = dùng `PUBLIC_ORIGIN`).

## Không làm

Đường dẫn ảnh theo từng câu (mục 1 đã đóng lỗ gốc), thông báo đẩy, đổi cách hiển thị phiên đã kết thúc khi tải lại màn tổng kết, các quyết định sản phẩm (ôn lại thẻ tự đánh giá hằng ngày, cặp Ghép tên không đến hạn trong phiên ôn), tên admin của VPS hiện có (việc của chủ dự án, có hướng dẫn).

## Giới hạn cần biết

- Có một migration cộng thêm `202612040001_client_events_indexes` (bảng `ClientEvent`, hai chỉ mục). Không có migration nào phụ thuộc vào mật khẩu: băm lại xảy ra khi đăng nhập.
- Quay lại API cũ sau khi băm lại: định dạng mới **không** đọc được bởi API cũ, người đã đăng nhập (và được băm lại) sẽ không đăng nhập được bằng API cũ cho tới khi đặt lại mật khẩu. Ghi rõ trong ghi chú deploy; khuyến nghị không quay lại API cũ sau khi người dùng đã đăng nhập (hoặc tắt băm lại bằng cờ `PASSWORD_REHASH=off`, mặc định bật).
- Lỗi trình duyệt chỉ ghi được khi trình duyệt còn chạy và mạng còn; sập hẳn thì vẫn chỉ suy ra từ "Bỏ dở".

## Việc để người thực hiện quyết

Tên cột/DTO, cách chống lặp sự kiện, cách vẽ cột "Lỗi" và mục lỗi trong Studio.
