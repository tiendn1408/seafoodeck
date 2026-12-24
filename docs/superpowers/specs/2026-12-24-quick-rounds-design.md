# Đợt 1: lượt chơi nhanh cho Đoán hình, Dễ nhầm, Nghe

Ngày 24/12/2026. Nhánh `feat/quick-rounds`, dựng trên `feat/voice-listening` (f05b298, chưa vào `main`).

## Vì sao
Chủ dự án thấy các game "cấn cấn, không hay lắm" và muốn có nhịp như seafood-master, tham khảo thêm Duolingo. Hiện mỗi câu cần ba lần chạm (chọn, "Nộp câu trả lời", "Tiếp tục"), lượt tối đa 5 câu và không có điểm. Người dùng là người mới vào ngành và nhân viên xuất nhập khẩu, học nhanh trên điện thoại. Kết quả cần đạt: người xem demo cầm máy lên là thấy đang chơi, không phải làm bài kiểm tra, và vẫn nhớ được loài mình trả lời sai.

## Chủ dự án đã chốt
- Nhịp nhanh cho Đoán hình, Dễ nhầm, Nghe. Flashcard, Ghép tên, HS và Ôn tập giữ nguyên.
- Đồng hồ riêng 10 giây cho từng câu, thay quỹ giờ chung.
- Máy chủ tính giờ và điểm, lưu cùng câu trả lời.
- Không có độ hiếm. Điểm cộng dồn và mục tiêu ngày để Đợt 2.

Chủ dự án cũng đồng ý phạm vi: chạm là nộp; đúng thì tự sang câu, sai thì chờ "Tiếp"; dải xanh/đỏ, tiếng và rung; điểm có thưởng tốc độ; hiệu ứng combo ở 3 và 5; 10 câu, 4 lựa chọn; hỏi lại câu sai cuối lượt; màn tổng kết có điểm, phần trăm đúng, câu sai và "Chơi lại".

Các chi tiết còn lại dưới đây là đề xuất của người thiết kế; những chỗ đáng để ý được gom ở mục "Đề xuất cần chủ dự án xem".

## Không làm
- Điểm cộng dồn, mục tiêu ngày, bảng xếp hạng, mạng (tim), giá thị trường.
- Chọn kiểu đề, lọc nhóm loài, đổi Ghép tên và Flashcard (các đợt sau).
- Nội dung mới. Không migration.

**Coi là hỏng nếu:** đáp án hoặc tên phụ lộ trước khi trả lời; chơi nhanh làm sai lịch ôn; ảnh mất ghi công; người chơi bị tính sai vì ảnh hay giọng đọc chưa tải xong.

## Một lượt chơi
```
Câu 4/10   Combo ×3   52 điểm
▓▓▓▓▓▓▓░░░  7 giây
        [ ảnh loài ]
 Cá hồi đỏ         Cá hồi coho
 Cá hồi chum       Cá hồi hồng
┌──────────────────────────────┐
│ ✓ Chính xác!  +17            │  xanh, tự sang câu
└──────────────────────────────┘
┌──────────────────────────────┐
│ ✗ Đáp án: Cá hồi coho        │  đỏ, chờ chạm
│   ghi chú nhận diện   [Tiếp] │
└──────────────────────────────┘
```

### Độ dài và lựa chọn
- Tối đa 10 câu, tối thiểu 3 như hiện nay. Không đủ 10 thì lượt ngắn hơn, không lặp câu.
- 4 lựa chọn. Thiếu dữ liệu thì 3; dưới 3 thì báo lỗi như hiện nay.
- Dễ nhầm chỉ dùng loài cùng họ hoặc trong danh sách dễ nhầm đã soạn, không độn loài khác. Loài trong danh sách đã soạn được chọn trước; chưa đủ 3 loài gây nhiễu thì bù bằng loài cùng họ. Một lượt có thể lẫn câu 3 và câu 4 lựa chọn.
- Bộ đang mở có 23 loài có ảnh nhận diện đã duyệt, nên chơi vài lượt sẽ gặp lại loài cũ.

### Trả lời
- Chạm một lựa chọn là nộp ngay và khóa các lựa chọn. Bàn phím: Enter hoặc Space trên lựa chọn.
- Lỗi mạng: giữ lựa chọn, báo lỗi và cho gửi lại đúng câu trả lời đó.
- **Đúng:** dải xanh, điểm vừa được, tự sang câu sau 1,2 giây.
- **Sai:** dải đỏ có đáp án đúng, ghi chú nhận diện, nút "Tiếp". Không tự sang.
- **Hết 10 giây:** tính sai, dải đỏ "Hết giờ" kèm đáp án, tự sang sau 2,5 giây. Hết giờ hai câu liên tiếp thì dừng ở câu thứ hai chờ "Tiếp", để bỏ máy xuống không cháy cả lượt.
- "Bỏ qua" vẫn có, nhỏ hơn. Không điểm, không đúng/sai, không tạo lịch ôn, như hiện nay.
- Sau khi tự sang câu, bỏ qua thao tác chạm trong 300 ms đầu để không nộp nhầm.
- Trả lời xong, mỗi lựa chọn hiện thêm tên: Anh và Nhật ở Đoán hình, Dễ nhầm; tên Việt ở Nghe. Tên phụ chỉ có trong kết quả máy chủ trả về, không có trong đề. Câu bỏ qua không hiện.

### Đồng hồ
- 10 giây mỗi câu, bắt đầu khi ảnh đã hiện, hoặc khi giọng đọc/bản thu bắt đầu phát lần đầu. Trả lời ngay khi đang nghe vẫn được thưởng đủ. Nghe lại vẫn được nhưng đồng hồ tiếp tục chạy. Ảnh hay giọng không phát được thì câu đó không tính giờ.
- Máy chủ giữ giờ bằng `shownAt` sẵn có. Vẫn có 2 giây bù mạng; trễ hơn nữa thì thành hết giờ. Trình duyệt báo hết giờ khi máy chủ còn hơn 3 giây thì bị từ chối và đồng bộ lại.
- Câu chưa từng báo đã hiện: chấm bình thường, không thưởng tốc độ; báo hết giờ thì chấp nhận.
- Tải lại trang hoặc rời màn giữa câu không dừng đồng hồ (như hiện nay). Câu chưa mở thì chưa mất giờ.
- Nghe: câu đầu chạm "Nghe" để phát, các câu sau tự phát. Trình duyệt chặn tự phát, hoặc vừa tải lại trang, thì hiện lại nút "Nghe" và đồng hồ chờ. Điểm này thay mục "Không tự phát" của thiết kế ngày 10/12, chỉ trong lượt chơi nhanh.
- Nút "Tính giờ" giữ nguyên và áp dụng cho cả Nghe. Tắt thì lượt sau không có đồng hồ và không thưởng tốc độ.

### Điểm
- Đúng: 10 điểm, cộng 1 điểm cho mỗi giây trọn còn lại theo máy chủ, làm tròn xuống. Thực tế mỗi câu tối đa 19 điểm, lượt 10 câu tối đa 190.
- Sai, hết giờ, bỏ qua: 0. Không trừ điểm. Combo chỉ là hiệu ứng, không cộng điểm.
- Máy chủ lưu điểm trong kết quả câu trả lời, gồm phần đúng và phần tốc độ. Tổng trên màn hình là tổng kết quả đã lưu, nên tải lại vẫn đúng.
- Điểm không ảnh hưởng lịch ôn, mức thành thạo, chuỗi ngày hay huy hiệu.

### Âm thanh, rung, hiệu ứng
- Dùng tiếng đúng/sai sẵn có. Rung ngắn trên Android theo công tắc âm thanh; iPhone không hỗ trợ rung từ web.
- Chip combo giữ như hiện nay (từ ×2), thêm hiệu ứng nổi bật khi đạt 3 và 5.
- Máy bật giảm chuyển động: không trượt, không nảy; thời gian chờ giữ nguyên.

### Hỏi lại câu sai
- Sau câu cuối, câu sai và hết giờ được hỏi lại, lựa chọn xáo lại. Câu bỏ qua không hỏi lại.
- Không đồng hồ, không điểm, không gửi máy chủ, không đổi lịch ôn. Câu sai đã được đặt lịch từ lần trả lời đầu. Câu hết giờ không đặt lịch, đúng quyết định ngày 03/12 về đồng hồ máy chủ.
- Sai lần nữa thì câu quay lại cuối hàng, đến khi đúng hết. Luôn có nút "Xem tổng kết" để thoát.
- Tải lại trang trong phần này hoặc ở tổng kết thì vào thẳng tổng kết, kể cả tài khoản học viên. Hiện tài khoản học viên không mở lại được lượt đã trả lời hết, nên trình duyệt cần nhớ mã lượt trong tab.

### Tổng kết
- Giữ màn "mẻ lưới" hiện có. Thêm tổng điểm nổi bật, phần trăm đúng lần đầu, combo cao nhất.
- Loài chỉ bị hết giờ ghi "Hết giờ · chưa lên lịch ôn", không ghi "ôn lại ngày mai".
- Danh sách từng câu, câu sai trước. Mở ra xem đáp án, ghi chú nhận diện, nguồn và ghi công ảnh. Đây là chỗ xem lại ghi công, vì câu đúng chỉ hiện 1,2 giây.
- Nút chính "Chơi lại" mở lượt mới cùng chế độ và cùng hướng tên. "Ôn lỗi và câu bỏ qua" ẩn ở ba game này vì đã hỏi lại trong lượt.

## Ràng buộc
- Chỉ phiên `image`, `lookalike`, `listening` tạo mới có nhịp nhanh. Câu ảnh và câu nghe nằm trong phiên ôn tập giữ cách trả lời, giờ và điểm hiện nay (có thể có 4 lựa chọn).
- Phiên mở trước khi triển khai (sống tối đa 120 phút) chơi tiếp theo quỹ giờ cũ. Cần dấu trong từng câu để phân biệt; đặt trong JSON riêng của câu, không thêm cột.
- Nhật ký lượt học trong Studio: lượt nhanh trả lời hết câu là "hoàn thành", kể cả khi câu cuối hết giờ. Số câu hết giờ vẫn đếm riêng.
- API và web-learner triển khai cùng lúc. Contract và `openapi.json` cập nhật theo.
- Dùng được ở khung 390 × 844: ảnh, 4 lựa chọn và đồng hồ thấy cùng lúc; dải phản hồi không che đáp án đúng. Trình đọc màn hình đọc được kết quả; màu luôn đi kèm biểu tượng.
- Trang chủ đổi "3–5 câu" thành "Tối đa 10 câu" ở ba thẻ này.

## Hướng đã cân nhắc
1. **Máy chủ tính giờ và điểm (chọn).** Bền khi tải lại, khó gian lận, Đợt 2 chỉ cần cộng dồn. Phải sửa cả API và web.
2. **Trình duyệt tính.** Ít việc hơn, nhưng tải lại là mất điểm và Đợt 2 phải làm lại.

## Đề xuất cần chủ dự án xem
1. Điểm: 10 mỗi câu đúng, cộng tối đa 9 vì nhanh.
2. Hết giờ hai câu liên tiếp thì dừng chờ.
3. Phần hỏi lại không tính điểm và thoát được giữa chừng.
4. Nghe: câu đầu chạm để phát, các câu sau tự phát; đồng hồ chạy từ lúc bắt đầu phát.
5. Câu hết giờ không vào lịch ôn, chỉ được hỏi lại trong lượt.

## Để người làm quyết
Cách chia file, tên trường, kiểu dáng chi tiết của dải phản hồi và hiệu ứng combo trong hệ thiết kế hiện có.

## Kiểm trước khi giao
- Kiểm thử API cho điểm, giờ từng câu, phiên cũ, câu chưa báo hiện, 3/4 lựa chọn, không lộ tên phụ. Kiểm thử web cho luồng đúng, sai, hết giờ, hỏi lại, tổng kết.
- Chơi thật trên trình duyệt ở 390 × 844 cả ba game, gồm tải lại giữa lượt và mạng lỗi. Tiếng và rung trên điện thoại do chủ dự án thử ở đợt kiểm chung.
