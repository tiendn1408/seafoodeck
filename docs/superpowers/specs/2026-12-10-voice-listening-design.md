# Nghe và chọn tên bằng giọng máy: thiết kế ngắn

Ngày 10/12/2026. Chủ dự án muốn hoàn tất tính năng trước, kiểm và duyệt nội dung một lần sau, để kịp demo. Chế độ **Nghe và chọn tên** đang ẩn vì chưa có bản thu nào được duyệt. Chủ dự án chọn mở chế độ này bằng **giọng máy trên thiết bị** (Web Speech API, đã có ở hồ sơ loài và flashcard), ghi rõ "Giọng máy, tham khảo". Quyết định này thay mục "không dùng giọng máy trong bài Nghe" của thiết kế giọng máy ngày 27/11.

## Hành vi
- **API.** Phiên `listening` vẫn ưu tiên bản thu đã duyệt như hiện nay (đủ 3 bản thu khác nhau). Khi không đủ, phiên dùng giọng máy: chọn các loài có tên theo hướng đang chọn (`en`, `ja`, `scientific`), tên không trùng; loài được chọn trước (focus) đứng đầu; tối đa 5 câu, tối thiểu 3. Mỗi câu có 3 phương án (đáp án + 2 tên khác), không có `assetId`, có `voice: { kind, text }` với `text` là nhãn tên cần đọc. Giải thích: "Giọng máy trên thiết bị, chỉ để tham khảo cách đọc." `targetId` và `skill` giữ như bài Nghe hiện nay, nên ôn tập dựng lại được câu nghe (ôn sẽ đi qua cùng nhánh này). Không tính giờ.
- **Web, trang chủ.** Thêm thẻ thứ sáu **Nghe và chọn tên** trong lưới "Luyện nghiệp vụ", sau HS, cùng kiểu các thẻ khác: biểu tượng `Headphones`, vòng tròn `--group-other` / `--group-other-ink`. Ghi chú "Giọng máy đọc tên, chọn đúng tên." và "3–5 câu". Dùng hướng ở ô "Hướng ghép tên". Thẻ tắt (mờ, "Chưa mở") khi thiết bị không có giọng cho ngôn ngữ đó và bộ học không đủ 3 bản thu đã duyệt; ghi chú khi tắt: "Thiết bị chưa có giọng đọc cho ngôn ngữ này." Bỏ nút phụ "Nghe và chọn tên" hiện có dưới lưới.
- **Web, màn câu hỏi.** Câu có `voice`: hiện trình đọc giọng máy hiện có (nút Nghe, Thường/Chậm, nhãn "Giọng máy, tham khảo"), không hiện chữ của tên cần đọc. Không tự phát. Nếu thiết bị không đọc được, hiện "Thiết bị chưa có giọng đọc cho ngôn ngữ này." và nút bỏ qua câu (không tính sai) như câu nghe hiện có.

## Giới hạn đã biết
- Tên cần đọc nằm trong dữ liệu câu hỏi gửi về trình duyệt (cần để thiết bị đọc). Người xem mã nguồn trang có thể thấy đáp án; chấp nhận cho công cụ học.
- Giọng khác nhau theo máy; chủ dự án nghe thử trên điện thoại sau khi deploy, chung với các việc kiểm khác.

## Không làm
- Không tạo hay lưu file giọng, không gọi dịch vụ ngoài, không migration.
- Không đổi nhánh bản thu đã duyệt.

## Hướng đã cân nhắc
- Studio tạo file giọng máy rồi duyệt: chuẩn hơn nhưng cần key nhà cung cấp và duyệt từng file; để sau.
- Giữ ẩn: chủ dự án muốn demo có chế độ này.
