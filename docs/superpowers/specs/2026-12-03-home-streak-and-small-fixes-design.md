# Chuỗi ngày trên trang chủ và gói sửa nhỏ: thiết kế ngắn

Trạng thái: chủ dự án duyệt ngày 03/12/2026 ("Duyệt, không dùng emoji, kiếm icon có thư viện càng tốt").

## Ý định

Khách dùng thử một tuần cần lý do quay lại mỗi ngày. Chuỗi ngày đã có ở màn Tiến độ nhưng trang chủ không nhắc. Thêm một dòng gọn ở trang chủ. Kèm vài sửa nhỏ còn nợ.

## Làm

1. **Trang chủ:** một dòng cạnh dải thống kê, icon `Flame` của `lucide-react` (đã dùng trong app, không emoji): "Chuỗi N ngày" và "Hôm nay đã học" hoặc "Hôm nay chưa học". Chuỗi 0 thì "Học hôm nay để bắt đầu chuỗi ngày". Không hiện cho khách thử bằng mã mời (không có nhật ký). Lỗi tải thì dòng này ẩn, không chặn trang chủ.
2. **API (cộng thêm):** `achievements.streak` của `GET /me/progress` thêm trường `studiedToday: boolean` (có hàng không bỏ qua trong ngày hôm nay, giờ Việt Nam). Không migration. Web trang chủ đọc `/me/progress` qua kho `useMe` đã có.
3. **Sửa nhỏ:** hàng "Đã xem" ở hộp thư Góp ý có nhãn riêng cho trình đọc màn hình; chờ giọng máy 6 giây (thay 3 giây) trước khi báo lỗi; sửa dòng lỗi thời trong `docs/DEPLOY_RELEASE_20261130.md` (hộp Góp ý đã tạm dừng đồng hồ).

## Không làm

Thông báo đẩy, email nhắc, đổi cách tính chuỗi, đổi dấu thập phân CSV (không biết Excel của khách theo kiểu nào; giữ dấu chấm).

## Cách làm đã cân nhắc

Chọn: thêm trường vào API tiến độ có sẵn (múi giờ tính ở server, một nơi). Loại: tính "hôm nay" ở trình duyệt từ danh sách phiên (lệch múi giờ, chỉ 5 phiên gần nhất); thêm vào `/me/home` (thêm một truy vấn nhật ký cho mọi lần mở trang chủ).

## Việc để người thực hiện quyết

Chữ và bố cục dòng chuỗi theo token hiện có; tên test.
