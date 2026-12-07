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

**Tối thiểu để có ba câu theo điều kiện cùng họ: thêm 2 loài, 2 ảnh gốc đã duyệt, 0 họ mới.** Chọn một họ đang có loài với ảnh đã duyệt: Scombridae, Gadidae hoặc Mytilidae. Bổ sung hai loài thật cùng họ đó vào cùng release. Mỗi loài mới cần đủ bốn tên và một ảnh nhận diện thật đã duyệt. Ba loài phải có ba tên Việt riêng biệt và ba ảnh gốc khác nhau. Khi đó mỗi loài làm mục tiêu cho một câu, hai loài còn lại làm phương án nhiễu.

Đã đối chiếu logic API trên dữ liệu truy vấn. Cả sáu loài đều đủ bốn tên và không loài nào có danh sách `confusableWith` để bổ sung phương án nhiễu. Release nội bộ cho phép ảnh nhận diện chưa duyệt; lần kiểm này không có ảnh nào thuộc nhóm đó. Không tạo phiên học hay sửa dữ liệu.
