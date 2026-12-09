# Kiểm tra điều kiện chạy phiên demo Dễ nhầm — 07/12/2026

Kiểm tra PostgreSQL trên VPS bằng giao dịch chỉ đọc lúc 17:18:05 giờ Việt Nam. Release nội bộ đang mở vẫn là release đã ghi trong biên bản ngày 04/12. Có 6 loài thuộc 6 họ. Mỗi họ có một loài, nên hiện có **0/3 câu đủ điều kiện**. Cả 6 loài đều có trường họ và đủ bốn tên.

| Loài | Họ | Ảnh nhận diện thật, chưa thu hồi | Còn thiếu để đủ điều kiện |
| --- | --- | --- | --- |
| Bạch tuộc Đông Á | Octopodidae | Chưa có | Ảnh nhận diện và hai loài cùng họ có tên Việt phân biệt |
| Cá tuyết Đại Tây Dương | Gadidae | 1 đã duyệt | Hai loài cùng họ có tên Việt phân biệt |
| Mực ống Trung Hoa | Loliginidae | Chưa có | Ảnh nhận diện và hai loài cùng họ có tên Việt phân biệt |
| Cá ngừ vây vàng | Scombridae | 1 đã duyệt | Hai loài cùng họ có tên Việt phân biệt |
| Nghêu Bến Tre | Veneridae | Chưa có | Ảnh nhận diện và hai loài cùng họ có tên Việt phân biệt |
| Vẹm xanh | Mytilidae | 1 đã duyệt | Hai loài cùng họ có tên Việt phân biệt |

Chưa đủ điều kiện chạy thử qua tài khoản demo. Chưa gọi API tạo phiên, nên không có HTTP status hay số câu trả về để báo. Các bước đối chiếu ba đáp án, tải ảnh, xem nguồn ảnh và ghi chú nhận diện sau khi trả lời đều chưa thực hiện. Không tạo phiên học hay sửa dữ liệu.

Điều kiện để chạy lượt kiểm tiếp theo là mở release nội bộ mới có ba loài cùng họ và ba ảnh gốc riêng. Xem [hướng dẫn bổ sung](2026-12-07-lookalike-readiness.md).
