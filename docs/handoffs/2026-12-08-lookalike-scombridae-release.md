# Release nội bộ Dễ nhầm — 08/12/2026

Lúc 16:00:13 giờ Việt Nam, `current:internal` trên VPS trỏ đến release `ade4b13c-c34b-4015-82a0-5c67bccc7b69`. API Studio trả HTTP 201 khi xuất bản. Release giữ sáu revision của bản trước `c4d063b5-3a5f-4d4c-8a2f-943cb48d59ae` và thêm hai revision Scombridae. Chưa có release công khai.

## Revision trong release

| Loài | Revision ID | Trạng thái bàn giao |
| --- | --- | --- |
| Bạch tuộc Đông Á | `670b7f3a-1ed9-4061-90a5-749fc6389e17` | Giữ từ bản trước |
| Cá ngừ vây vàng | `dfa2682c-240e-443a-9985-434a58fd5cc6` | Giữ từ bản trước |
| Cá tuyết Đại Tây Dương | `6abc5f51-27e6-447e-8a4f-2819644b463e` | Giữ từ bản trước |
| Mực ống Trung Hoa | `8152d0d9-d027-45ca-afe9-d92d071661f3` | Giữ từ bản trước |
| Nghêu Bến Tre | `f0820ce4-d2d2-4224-a7c2-1a77321d1959` | Giữ từ bản trước |
| Vẹm xanh | `fd6a82d3-9fac-4f4a-8efe-9c2a4aff1999` | Giữ từ bản trước |
| Cá ngừ mắt to | `3c0502ee-a3e7-427f-b4a4-29d0d48cc286` | Duyệt cho demo nội bộ |
| Cá ngừ vằn | `d7483755-3a77-44e5-9c40-20e2b2c61868` | Duyệt cho demo nội bộ |

## Nhập và duyệt hai loài mới

Đã xác nhận cờ `ALLOW_INTERNAL_DEMO` là true. Dùng dữ liệu đã điền trong `docs/content/lookalike-scombridae-draft.json` ở worktree local. Tạo revision và gắn ảnh khi còn `draft` qua API Studio. Đọc lại hai revision và đối chiếu bốn tên, họ, ghi chú nhận diện, metadata và SHA-256 ảnh với file tải xuống. API trả HTTP 201 cho từng lượt tạo, tải ảnh, gửi duyệt, duyệt revision và duyệt ảnh. Hai revision và hai ảnh mới đều ở trạng thái `approved`. Các lưu ý chuyên môn trong bản nháp, gồm nguồn đối chiếu tên Nhật, được giữ trong hồ sơ nội dung demo.

| Loài | Tên Anh, Nhật, khoa học | Tóm tắt ghi chú nhận diện trong bản nháp |
| --- | --- | --- |
| Cá ngừ mắt to | Bigeye tuna, メバチ, *Thunnus obesus* | Thân tròn, mắt lớn, vây lưng thứ hai và vây hậu môn ngắn hơn so với cá ngừ vây vàng. [NOAA Fisheries](https://www.fisheries.noaa.gov/species/pacific-bigeye-tuna) |
| Cá ngừ vằn | Skipjack tuna, カツオ, *Katsuwonus pelamis* | Thân hình thoi, có sọc dọc sẫm ở nửa dưới thân và bụng. [NOAA Fisheries](https://www.fisheries.noaa.gov/species/atlantic-skipjack-tuna) |

| Ảnh | Media ID | Kích thước | SHA-1 khớp manifest | Nguồn |
| --- | --- | --- | --- | --- |
| Cá ngừ mắt to | `2a78ca00-3078-494d-9361-04293348d1e8` | 2592 × 1224, 2.064.373 byte | `e8d3a2928e532a3afad2343c0ebaaa8b51f2f9ba` | [Commons, Allen Shimada / NOAA](https://commons.wikimedia.org/wiki/File:Thunnus_obesus_(bigeye_tuna).jpg) |
| Cá ngừ vằn | `4082c1c8-95cc-421b-abf7-50dab7ea6256` | 6016 × 2490, 1.626.546 byte | `244a6f96a5c99e110bb5ac37f3fb3f83752eb651` | [Commons, Jeffrey Williams / Smithsonian qua FDA](https://commons.wikimedia.org/wiki/File:Katsuwonus_pelamis_(USNM-443178).jpg) |

SHA-256 đã đối chiếu với hash Studio lưu:

- Cá ngừ mắt to `68092679fe222cb0546e4d2d3a1e4543e33f91aff99ccec3ae504b8c37ea3ded`.
- Cá ngừ vằn `aaa133a0ead958bc2110888bbcaed02c26d374f0dc557796123cb9f1dff055d1`.

## Kiểm Dễ nhầm sau xuất bản

Đọc dữ liệu release trên VPS trong giao dịch chỉ đọc, rồi chạy logic `lookalike.ts` và `quiz-media.ts` trên kết quả. Đủ **3/3 câu**. Cá ngừ mắt to, Cá ngừ vằn và Cá ngừ vây vàng đều thuộc Scombridae. Mỗi loài có một ảnh nhận diện thật đã duyệt, khác nhau theo `originalImageId`, có `credit`, `rights`, `source` và ghi chú nhận diện. Với từng loài làm đáp án đúng, hai loài còn lại là phương án cùng họ.

Đã thực hiện thao tác ghi qua API Studio từ VPS host. Chưa gọi API tạo phiên học. Số câu thực trả, cách hiển thị ảnh trong phiên, nguồn ảnh và ghi chú nhận diện sau khi nộp đáp án vẫn cần kiểm bằng tài khoản demo.

## Kiểm tải hai ảnh mới qua VPS

Đã lấy URL ảnh qua API bằng phiên Studio, rồi gửi yêu cầu tải bản hiển thị và bản thu nhỏ. Cả bốn tải về đều trả HTTP `200`, MIME `image/jpeg` và có chữ ký định dạng JPEG hợp lệ.

| Ảnh | Bản hiển thị | Bản thu nhỏ | Link lấy URL sau khi đăng nhập Studio |
| --- | ---: | ---: | --- |
| Cá ngừ mắt to | 211.846 byte | 23.575 byte | [API media của VPS](https://seafoodeckstudio.tiendn.io.vn/api/v1/media/2a78ca00-3078-494d-9361-04293348d1e8/url) |
| Cá ngừ vằn | 69.272 byte | 11.351 byte | [API media của VPS](https://seafoodeckstudio.tiendn.io.vn/api/v1/media/4082c1c8-95cc-421b-abf7-50dab7ea6256/url) |

Để xem ảnh, mở giá trị `url` API trả về trong tab mới. URL ảnh có hiệu lực 120 giây. Mở lại link API để lấy URL mới.
