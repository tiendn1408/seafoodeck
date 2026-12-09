# Sửa giao diện điện thoại và điều kiện mở Dễ nhầm: thiết kế ngắn

Ngày 09/12/2026. Chủ dự án duyệt trong chat ("Duyệt") sau khi đọc brief `_outbox/2026-12-09-001` (yêu cầu ENG-01) và phần phân tích giao diện trên điện thoại ảo 390×664.

## Vì sao
- Trang chủ dùng `imageQuizAvailable` cho cả Đoán hình và Dễ nhầm. Bộ có đủ ảnh nhưng không có loài cùng họ vẫn bật nút Dễ nhầm, và bấm vào thì gặp lỗi 400.
- Trên điện thoại có nhiều chỗ bị đè hoặc chật: ảnh tròn trong thẻ chế độ bị co thành dải ngang; nút "Đến nội dung" hiện chồng lên nội dung; ở màn Đoán hình và Dễ nhầm, đồng hồ và tiến trình trôi khỏi màn khi cuộn xuống đáp án; dòng ghi công dưới ảnh dài và rối.

## Mục tiêu
1. **ENG-01.** API `GET /catalog/overview` trả thêm `lookalikeAvailable: boolean`. Giá trị này được tính bằng **cùng một hàm** với bước tạo phiên `lookalike`, nên trang chủ báo đúng điều API sẽ làm. Hàm mới `lookalikeChoices(rows, internal)` trong `apps/api/src/lookalike.ts`: lọc loài có ảnh nhận diện dùng được (`usableImage`) và có từ 2 loài họ hàng (`hasLookalikes`), rồi đưa qua `imageQuizChoices`. `learning.ts` dùng lại hàm này thay cho đoạn lọc hiện có. Dễ nhầm mở khi `lookalikeChoices(...).length === 3`.
2. **Trang chủ.** Đoán hình vẫn theo `imageQuizAvailable`. Dễ nhầm tắt khi `lookalikeAvailable === false` hoặc khi Đoán hình tắt, ghi lý do "Cần 3 loài có ảnh nhận diện, mỗi loài có 2 loài cùng họ." Nếu API cũ không gửi trường này thì giữ hành vi cũ.
3. **Ảnh tròn thẻ chế độ:** `object-fit: cover`.
4. **Nút "Đến nội dung":** chỉ hiện khi focus bằng bàn phím (`:focus-visible`); khi không hiện thì ẩn hẳn (không chỉ đẩy ra khỏi màn), để không bao giờ chồng lên nội dung.
5. **Màn câu ảnh (Đoán hình, Dễ nhầm) trên điện thoại** (dưới 900 px): khung tiến trình và đồng hồ dính dưới thanh đầu khi cuộn, có nền để nội dung trượt dưới; trên màn thấp (cao không quá 720 px) dây phao nhỏ lại và nằm chung hàng với các nút như Flashcard đang làm. Ghi chú xử lý ảnh ("Ảnh đã được thu gọn…") ẩn, dòng ghi công gọn tối đa 2 dòng; liên kết "Nguồn ảnh và quyền sử dụng" giữ nguyên.
6. **Không bị thanh tab che khi focus:** `scroll-padding` trên trang (trên theo khung dính, dưới theo thanh tab) để phần tử được focus bằng bàn phím không nằm dưới thanh tab hay khung dính.

## Không làm
- Không đổi màu, font, bố cục tổng thể hay nội dung chữ ngoài các câu nêu trên.
- Không sửa dữ liệu trên VPS, không đổi release. CONTENT-01, QA-01, CONTENT-02 không thuộc đợt này (Nghe và chọn tên giữ ẩn).

## Hướng đã cân nhắc
- Trả lý do chi tiết từ API (thiếu ảnh hay thiếu họ hàng): bỏ, vì một câu hướng dẫn chung đủ cho người học, và API giữ đơn giản.
- Ẩn thanh tab trong lúc học: bỏ, vì mất đường thoát và đổi điều hướng; thay bằng khung dính gọn và `scroll-padding`.
