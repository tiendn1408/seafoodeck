# Kiểm thử API Dễ nhầm trên VPS — 08/12/2026

Lúc 16:20:06 giờ Việt Nam, đã xác nhận release từ [báo cáo bàn giao](2026-12-08-lookalike-scombridae-release.md) đang mở và tạo đúng một phiên qua API học viên với `mode: "lookalike"`. Sử dụng phiên demo nội bộ qua mã mời, không gắn với tài khoản học viên. API trả **HTTP 201**, đúng release `ade4b13c-c34b-4015-82a0-5c67bccc7b69` và **3 câu**.

| Câu | Ba phương án theo thứ tự API trả về | Đáp án đúng | Cả ba cùng họ Scombridae | Ảnh trong phiên | Nộp đáp án | Nguồn ảnh và ghi chú sau khi nộp |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Cá ngừ vằn, Cá ngừ mắt to, Cá ngừ vây vàng | Cá ngừ vây vàng | Có | HTTP 200, JPEG, 160.135 byte | HTTP 201 | Có cả hai |
| 2 | Cá ngừ mắt to, Cá ngừ vây vàng, Cá ngừ vằn | Cá ngừ vằn | Có | HTTP 200, JPEG, 69.272 byte | HTTP 201 | Có cả hai |
| 3 | Cá ngừ mắt to, Cá ngừ vằn, Cá ngừ vây vàng | Cá ngừ mắt to | Có | HTTP 200, JPEG, 211.846 byte | HTTP 201 | Có cả hai |

Đáp án đúng lấy từ `correctOption` trong phản hồi nộp đáp án, rồi đối chiếu họ của từng loài trong release. Cả ba phản hồi đều có `source` và `explanation` với nội dung:

| Đáp án | Nguồn ảnh trả về | Ghi chú nhận diện trả về, tóm tắt |
| --- | --- | --- |
| Cá ngừ vây vàng | OAR/National Undersea Research Program (NURP), public domain. [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Yellowfin_tuna_nurp.jpg) | Quan sát thân thuôn, vây lưng thứ hai, vây hậu môn, vây phụ. Màu vàng có thể khó thấy dưới nước. |
| Cá ngừ vằn | Jeffrey Williams, Smithsonian NMNH qua FDA, public domain. [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Katsuwonus_pelamis_(USNM-443178).jpg) | Thân hình thoi, sọc dọc sẫm ở nửa dưới thân và bụng. Phản hồi còn mở đầu bằng “Nháp”. |
| Cá ngừ mắt to | Allen Shimada, NOAA NMFS OST, public domain. [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Thunnus_obesus_(bigeye_tuna).jpg) | Thân tròn, mắt lớn, vây lưng thứ hai và vây hậu môn ngắn hơn so với Cá ngừ vây vàng. Phản hồi còn mở đầu bằng “Nháp”. |

Kết quả xác nhận dữ liệu sau nộp có trong phản hồi API. Chưa kiểm hiển thị bằng trình duyệt. Release và nội dung loài giữ nguyên.
