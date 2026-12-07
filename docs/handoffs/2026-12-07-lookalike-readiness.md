# Dữ liệu Dễ nhầm trong release đang mở — 07/12/2026

Kết quả truy vấn chỉ đọc trên PostgreSQL của VPS theo `current:internal` và `current:public`.

| Chỉ tiêu | Nội bộ | Công khai |
| --- | ---: | --- |
| Release đang mở | Có | Chưa có |
| Số loài | 6 | — |
| Loài có ảnh nhận diện thật, chưa thu hồi | 3 | — |
| Loài có ít nhất một ảnh nhận diện ở trạng thái `approved` | 3 | — |
| Loài có ít nhất một ảnh nhận diện chưa `approved` | 0 | — |
| Loài không có ảnh nhận diện đáp ứng bộ lọc | 3 | — |
| Loài có `family` khác rỗng | 6 | — |
| Số họ | 6 | — |
| Họ có từ 3 loài trở lên | 0 | — |
| Loài có ảnh đã duyệt và ít nhất hai loài cùng họ với tên Việt khác nhau | 0 | — |
| Số câu đủ điều kiện theo logic Dễ nhầm hiện tại | 0/3 | — |

Ảnh nhận diện được tính khi có `role = identification`, không do AI tạo và chưa thu hồi. Mỗi họ dưới đây có đúng một loài. Danh sách loài đủ điều kiện ra câu hiện rỗng.

| Loài | Họ | Ảnh nhận diện đáp ứng bộ lọc |
| --- | --- | --- |
| Bạch tuộc Đông Á (*Octopus sinensis*) | Octopodidae | 0 |
| Cá ngừ vây vàng (*Thunnus albacares*) | Scombridae | 1 đã duyệt |
| Cá tuyết Đại Tây Dương (*Gadus morhua*) | Gadidae | 1 đã duyệt |
| Mực ống Trung Hoa (*Uroteuthis chinensis*) | Loliginidae | 0 |
| Nghêu Bến Tre (*Meretrix lyrata*) | Veneridae | 0 |
| Vẹm xanh (*Perna viridis*) | Mytilidae | 1 đã duyệt |

**Tối thiểu để có ba câu theo điều kiện cùng họ: thêm 2 loài, 2 ảnh gốc đã duyệt, 0 họ mới.**

1. Chọn một họ đang có loài với ảnh đã duyệt (Scombridae, Gadidae hoặc Mytilidae) rồi tạo bản ghi cho hai loài thật cùng họ. Điền đúng chính tả `data.family` cho cả ba loài. API so khớp tên họ không phân biệt hoa thường và bỏ khoảng trắng đầu cuối.
2. Điền đủ bốn tên Việt, Anh, Nhật và khoa học cho mỗi loài mới. Ba tên Việt phải phân biệt được. Viết ghi chú nhận diện vào `data.identification` để người học thấy phần giải thích sau khi trả lời.
3. Gắn cho mỗi loài mới một ảnh nhận diện thật, chưa thu hồi. Metadata của từng ảnh phải có `credit` (tác giả hoặc đơn vị ghi công), `rights` (quyền sử dụng) và `source` (nguồn). Thiếu trường nào, dòng nguồn có thể hiện `undefined`. Nếu metadata là `null`, API có thể lỗi khi tạo phiên. Ba ảnh dùng trong phiên phải có khóa ảnh gốc khác nhau. API dùng `originalImageId`, hoặc `hash` khi không có `originalImageId`. Kiểm hai ảnh mới với nhau và với ảnh đã có của loài thứ ba để tránh dùng trùng ảnh gốc.
4. Duyệt bản ghi của hai loài mới, rồi xuất bản và mở một release nội bộ mới có cả ba loài. Hai loài mới chỉ xuất hiện trong bộ học sau bước này. Nên duyệt cả hai ảnh trước khi xuất bản nội bộ. Trạng thái ảnh `approved` là bắt buộc với release công khai, còn release nội bộ cho phép ảnh chưa duyệt.

Khi hoàn tất, mỗi loài làm mục tiêu cho một câu, hai loài còn lại làm phương án nhiễu.

Đã đối chiếu logic API trên dữ liệu truy vấn. Cả sáu loài đều đủ bốn tên và không loài nào có danh sách `confusableWith` để bổ sung phương án nhiễu. Release nội bộ cho phép ảnh nhận diện chưa duyệt; lần kiểm này không có ảnh nào thuộc nhóm đó. Không tạo phiên học hay sửa dữ liệu.
