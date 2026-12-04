# Trạng thái triển khai VPS Seafood Deck

## Bản đang chạy

- Hoàn tất triển khai lúc **16:16:26 ngày 04/12/2026**, giờ Việt Nam (UTC+7). VPS chạy mã build từ `main` tại commit `e48ca3eecd4b852f7f2d120982b015bc49ebdc07`.
- Khi kiểm tra trước khi cập nhật biên bản, `git rev-parse origin/main` ở máy làm việc trả `d64312989dc782553316ceb3b6b16c4fa293be53`. Sau commit đã deploy, thay đổi trên `main` chỉ thuộc README và tài liệu. Checkout VPS và API health khớp với các image dưới đây.

| Dịch vụ      | Image thực tế trên VPS                         | Kiến trúc     |
| ------------ | ---------------------------------------------- | ------------- |
| API          | `seafoodeck-api:main-20261204-e48ca3e`         | `linux/amd64` |
| Web học viên | `seafoodeck-web-learner:main-20261204-e48ca3e` | `linux/amd64` |
| Web Studio   | `seafoodeck-web-studio:main-20261204-e48ca3e`  | `linux/amd64` |
| Edge (Caddy) | `seafoodeck-edge:main-20261204-8e3d45d`        | `linux/amd64` |

[Trang học viên](https://seafoodeck.tiendn.io.vn) và [Studio](https://seafoodeckstudio.tiendn.io.vn) chạy trong project Compose `seafoodeck-pilot` tại `/opt/seafoodeck-pilot`.

## Tài khoản demo An

- Trên [trang học viên](https://seafoodeck.tiendn.io.vn), nhập `an@gmail.com` vào ô **Email hoặc tên đăng nhập**. Đây là tên đăng nhập hiện tại của tài khoản An, trước đây dùng `an1`. Tài khoản giữ cùng ID, mật khẩu và tiến độ học.
- Đã kiểm đăng nhập bằng tên mới trên API VPS và xác nhận vẫn mở được bộ học demo.
- Địa chỉ này đang dùng làm tên đăng nhập, chưa xác minh hộp thư. Đăng ký, gửi mã và đặt lại mật khẩu qua email đang tắt. Khi cần đặt lại mật khẩu cho An, quản trị viên dùng **Studio → Người dùng**.

## Tính năng trong bản này

- **Dễ nhầm** dùng các loài họ hàng làm đáp án. Lịch ôn có các mốc 1, 3, 7, 14, 30 và 60 ngày. API và hai web mới đã chạy trên VPS.
- Đợt triển khai này không có migration mới.

## Kết quả kiểm tra

- Sáu dịch vụ `api`, `web-learner`, `web-studio`, `edge`, `db` và `storage` đều healthy.
- Cả hai domain trả HTTP 200. Đường `/api/v1/admin/users` từ host học viên trả HTTP 404.
- API nhận chế độ `lookalike`. Với bộ mẫu sáu loài, API trả HTTP 400 đúng như mong đợi: “Chưa đủ 3 loài có ảnh nhận diện và họ hàng để luyện Dễ nhầm. Có thể học Đoán hình.”
- API Đoán hình tạo được phiên 3 ảnh với 45 giây khi bật tính giờ.
- Trên giao diện học viên, nút **Dễ nhầm** nằm ngay sau **Đoán hình nguyên liệu** trong cùng nhóm chế độ. Bấm nút hiển thị thông báo thiếu dữ liệu nêu trên.
- Bản đối chiếu trước và sau triển khai khớp ở cả ID release nội bộ `c4d063b5-3a5f-4d4c-8a2f-943cb48d59ae` và số bản ghi gắn với release, gồm 6 mục học. Phép đối chiếu này chỉ đếm bản ghi trong release.

## Sao lưu và quay về bản trước

Bản sao trước triển khai ở `/opt/seafoodeck-pilot/.local/deploy-backups/before-lookalike-20261204T091607Z`. Thư mục chứa dump PostgreSQL, danh mục khôi phục đã kiểm đọc, tham chiếu image cũ và kết quả đối chiếu release.

Nếu cần quay về bản trước:

1. Hạ các bậc ôn 4 và 5 trước khi chạy bản cũ, theo [mục Thang ôn mới](DEPLOY_RELEASE_20261130.md#thang-ôn-mới-1-3-7-14-30-60-ngày).

   ```sql
   UPDATE "ReviewProgress" SET stage = 3 WHERE stage > 3;
   ```

2. Khôi phục tham chiếu image của hai web và API từ bản sao. Tạo lại web học viên và Studio trước, rồi tạo lại API. Kiểm tra dịch vụ healthy và hai domain trả 200 theo [hướng dẫn quay lại](DEPLOY_RELEASE_20261130.md#6-quay-lại-nếu-cần).
