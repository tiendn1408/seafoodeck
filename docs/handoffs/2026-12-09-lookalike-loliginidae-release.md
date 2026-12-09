# Release nội bộ Loliginidae — 09/12/2026

Studio xuất bản thành công qua API (HTTP `201`). Release đang mở trên VPS là `3e342fc5-3686-4716-9535-a7537faa6921`. Giữ đủ 8 revision của release `fafffdd1-1371-4208-90ef-e2f1bfd083ed` và thêm 3 revision Loliginidae, tổng 11 loài. Chưa mở release công khai.

## Ba loài đã nhập và duyệt

Nhập dữ liệu từ `docs/content/lookalike-loliginidae-draft.json` ở worktree local. API trả HTTP `201` cho từng bước tạo revision, tải ảnh khi revision còn nháp, gửi duyệt, duyệt revision và duyệt ảnh. Bỏ tiền tố “Nháp” trong ghi chú nhận diện khi nhập. Hồ sơ vẫn ghi rõ đây là dữ liệu mẫu và tên Việt, Nhật đang chờ đối chiếu nguồn. Đã đối chiếu họ và tên khoa học với [FAO Cephalopods of the World, tập 2](https://www.fao.org/4/i1920e/i1920e.pdf#page=58).

| Loài | Tên Anh, Nhật và khoa học | Revision ID | Ghi chú nhận diện |
| --- | --- | --- | --- |
| Mực ống châu Âu | European squid · ヨーロッパヤリイカ · *Loligo vulgaris* | `8ee6567a-caee-4adb-9402-6045a69c8ca9` | Thân thon, hai vây nửa sau tạo hình thoi, hai xúc tu dài hơn tám tay. |
| Mực ống Ấn Độ | Indian squid · インドヤリイカ · *Uroteuthis duvaucelii* | `dea4c8b9-f1a6-44a3-a1e1-79481e1b53d4` | Thân thon, chấm sắc tố đỏ tím và vây ở nửa sau thân. Cần đối chiếu nguồn gốc khi phân biệt với mực ống Trung Hoa. |
| Mực ống California | Opalescent inshore squid · カリフォルニアヤリイカ · *Doryteuthis opalescens* | `39940d4f-b52e-45d9-8738-c4f07814a273` | Thân thon, chấm sắc tố nhỏ có ánh óng và vây ở nửa sau thân. |

## Ảnh đã xác minh và link xem trên VPS

Ba ảnh tải đúng URL trong manifest, khớp kích thước, dung lượng và SHA-1. Đã đọc lại từ Studio và xác nhận SHA-256 ảnh lưu khớp file tải xuống, ba `originalImageId` khác nhau. Khi mở link VPS, đăng nhập Studio trước, rồi mở giá trị `url` API trả về. URL ảnh có hiệu lực ngắn hạn.

| Loài | Kích thước và dung lượng file gốc | SHA-1 | Tác giả, giấy phép và nguồn | Link VPS |
| --- | --- | --- | --- | --- |
| Mực ống châu Âu | 2400 × 1800, 741.191 byte | `411aa5800f9ea34e5d6ba5f033a7fc5f0364c89a` | Hans Hillewaert, CC BY-SA 4.0. [Commons](https://commons.wikimedia.org/wiki/File:Loligo_vulgaris.jpg) | [Lấy URL ảnh](https://seafoodeckstudio.tiendn.io.vn/api/v1/media/c88dff26-884d-4f12-a8ca-42638d93765d/url) |
| Mực ống Ấn Độ | 2048 × 1536, 2.234.891 byte | `9f9209880bd9963d78aedc2eb73c5cc597afd5fc` | Karim Haddad, CC BY 4.0. [Commons](https://commons.wikimedia.org/wiki/File:Uroteuthis_duvaucelii_122342233.jpg) | [Lấy URL ảnh](https://seafoodeckstudio.tiendn.io.vn/api/v1/media/7f106f7a-b422-43ba-9593-e997df047700/url) |
| Mực ống California | 1024 × 680, 700.603 byte | `d56e4dbf31eb2ec4481a7386a6914464e0140c01` | Joshua Sera, CC BY-SA 3.0. [Commons](https://commons.wikimedia.org/wiki/File:Opalescent_inshore_squid.jpg) | [Lấy URL ảnh](https://seafoodeckstudio.tiendn.io.vn/api/v1/media/dede32e9-7cbe-44ce-b292-b4fcf7fee0a6/url) |

- SHA-256 Mực ống châu Âu `0d58cf8f15545147ab3e267fef4ccfaf99f5b9793127eabd11a3ba214cb3ebcd`.
- SHA-256 Mực ống Ấn Độ `341eed6910dc459ca0a5633cfe1e8034d8da7b3249ce4596f1bd9ce5259f30b7`.
- SHA-256 Mực ống California `027ca236a689b7115dbb896cb11b2648e69cc856257ed8a4a85af9907a7406d0`.

Cả ba bản hiển thị và ba bản thu nhỏ trả HTTP `200`, JPEG hợp lệ. Metadata ảnh ghi giấy phép và việc ảnh đã được tối ưu kích thước. Ảnh Mực ống Ấn Độ có định danh cộng đồng cùng loài trên iNaturalist, trạng thái quan sát là `casual`. [Quan sát nguồn](https://www.inaturalist.org/observations/74824787)

## Một phiên API Dễ nhầm sau xuất bản

Lúc 10:35:04 giờ Việt Nam, mở đúng một phiên demo qua mã mời nội bộ. `POST /api/v1/learning/sessions` mode `lookalike` trả HTTP `201`, đúng release và **3 câu**. Mỗi câu có ba phương án cùng họ. Ba lượt nộp trả HTTP `201`, đều có `source` và `explanation`.

| Câu | Ba phương án theo thứ tự API | Đáp án đúng và họ | Ảnh | Nguồn ảnh và ghi chú sau nộp |
| --- | --- | --- | --- | --- |
| 1 | Mực ống Ấn Độ, Mực ống Trung Hoa, Mực ống châu Âu | Mực ống châu Âu · Loliginidae | HTTP `200`, JPEG, 176.138 byte | Hans Hillewaert, CC BY-SA 4.0. Ghi chú về thân thon, vây hình thoi và xúc tu. [Nguồn](https://commons.wikimedia.org/wiki/File:Loligo_vulgaris.jpg) |
| 2 | Cá ngừ vằn, Cá ngừ mắt to, Cá ngừ vây vàng | Cá ngừ mắt to · Scombridae | HTTP `200`, JPEG, 211.846 byte | Allen Shimada, NOAA, public domain. Ghi chú về mắt lớn, vây lưng thứ hai và vây hậu môn ngắn. [Nguồn](https://commons.wikimedia.org/wiki/File:Thunnus_obesus_(bigeye_tuna).jpg) |
| 3 | Mực ống Trung Hoa, Mực ống California, Mực ống châu Âu | Mực ống California · Loliginidae | HTTP `200`, JPEG, 248.862 byte | Joshua Sera, CC BY-SA 3.0. Ghi chú về chấm sắc tố, ánh óng và vây nửa sau thân. [Nguồn](https://commons.wikimedia.org/wiki/File:Opalescent_inshore_squid.jpg) |

Mực ống Ấn Độ xuất hiện làm phương án trong phiên này và ảnh đã kiểm riêng trên VPS. Đối chiếu release chỉ đọc bằng logic chọn câu xác nhận cả ba loài mới đủ điều kiện làm đáp án đúng, trong tổng số sáu loài đủ điều kiện. Mực ống Trung Hoa có thể làm phương án cùng họ. Phiên này xác nhận phản hồi API, chưa kiểm giao diện trình duyệt.
