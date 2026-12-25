# Đợt 4: Đố nhanh và học theo nhóm loài

Ngày 25/12/2026. Nhánh `feat/quiz-mix`, dựng trên `main` c5a2f09.

## Vì sao

Đoán hình chỉ có một dạng: nhìn hình, chọn tên Việt. Loài thiếu ảnh nhận diện không bao giờ được hỏi (5 trong 21 loài ở bộ trên máy). Chưa bài nào chấm đúng sai chiều "thấy tên nước ngoài, biết là loài nào", là việc nhân viên gặp khi đọc đơn hàng. Người học cũng chưa chọn học được riêng một nhóm loài như seafood-master.

## Chủ dự án đã chốt

- Đoán hình thành **"Đố nhanh"**: app tự trộn dạng câu, người học có thể chọn Trộn, Nhìn hình hoặc Nhìn tên.
- Chọn nhóm nằm trong ô "Học loài nào?", không thêm ô mới.
- **Mọi điều kiện tính từ dữ liệu của bộ đang mở, không ghi cứng.** Loài có ảnh thì có câu nhìn hình; không có thì không đưa lên.

## Các cách đã cân nhắc

- **A.** Ô chọn kiểu đề như seafood-master (hình, Việt, Anh, Nhật, khoa học): linh hoạt nhưng người học phải tự chỉnh, và "Đoán hình" có câu không có hình.
- **B.** Thêm bài thứ 7 "Đố tên": trang chủ dài thêm, gần giống Ghép tên.
- **C. (đã chọn)** Một bài trộn dạng câu, bấm là chơi.

## Không làm

- Nội dung mới, gắn nhóm cho loài (việc trong Studio), chọn nhiều nhóm cùng lúc, độ khó tự chỉnh. Không migration.
- Dễ nhầm, Ghép tên, Flashcard, HS, Nghe giữ luật chơi hiện nay; chỉ thêm lọc nhóm.

**Coi là hỏng nếu:** một câu có hai đáp án đúng; câu nhìn hình xuất hiện mà loài không có ảnh; tên đáp án lộ trước khi trả lời; màn hình cho bấm một bài rồi máy chủ báo thiếu dữ liệu; lịch ôn hoặc điểm sai quy tắc hiện nay.

## Đố nhanh

```
Câu 3/10   Combo ×2   31 điểm          Câu 4/10
▓▓▓▓▓▓▓░░░                             ▓▓▓▓▓▓▓▓▓░
       [ ảnh loài ]                     Tiếng Nhật
 Nhìn hình, chọn tên tiếng Anh            ウシエビ
 Pink salmon     Chum salmon            Đây là loài nào?
 Sockeye salmon  Coho salmon            Tôm sú     Tôm thẻ chân trắng …
```

### Ba dạng câu

| Dạng              | Hỏi                         | Trả lời                     | Điều kiện của loài             | Ghi vào kỹ năng    |
| ----------------- | --------------------------- | --------------------------- | ------------------------------ | ------------------ |
| Hình → Việt       | ảnh                         | tên Việt                    | có ảnh nhận diện dùng được     | `image`            |
| Hình → nước ngoài | ảnh                         | tên Anh, Nhật hoặc khoa học | như trên                       | `match:<ngôn ngữ>` |
| Tên → Việt        | tên Anh, Nhật hoặc khoa học | tên Việt                    | đủ bốn tên (mọi loài học được) | `match:<ngôn ngữ>` |

- Không tạo kỹ năng mới. `match:*` đã có nghĩa là "biết tên Việt và tên nước ngoài là một loài", đã có lịch ôn (bảng ghép) và đã tính vào thanh Tiếng Anh, Tiếng Nhật, Tên khoa học.
- Trả lời sai câu hình → nước ngoài có thể do nhìn nhầm hình chứ không phải quên tên. Khi đó tên ấy vẫn về đầu lịch ôn (mai ôn lại), như mọi câu sai hiện nay.
- "Ảnh dùng được" theo đúng luật hiện nay (đã duyệt hoặc bộ nội bộ, không phải ảnh AI, chưa thu hồi, hai câu không chung ảnh gốc).

### Một lượt

- Tối đa 10 câu, tối thiểu 3, mỗi loài hỏi một lần. Ít loài thì lượt ngắn hơn.
- **Trộn:** chọn loài ngẫu nhiên. Câu nhìn hình chiếm nhiều nhất một nửa lượt, xen kẽ với câu nhìn tên; bộ có ít nhất một ảnh dùng được thì lượt có ít nhất một câu nhìn hình. Thiếu ảnh thì thay bằng câu nhìn tên. Trong các câu nhìn hình, xen kẽ trả lời tiếng Việt và nước ngoài; các ngôn ngữ chia đều.
- Loài có ảnh vẫn được hỏi bằng tên. Nếu không, cứ thấy câu nhìn tên là biết đáp án thuộc loài thiếu ảnh.
- **Nhìn hình:** cả hai dạng có hình. **Nhìn tên:** chỉ dạng tên.
- 10 giây mỗi câu, điểm tốc độ, combo, dải đáp án, hỏi lại câu sai cuối lượt, "Chơi lại" như lượt nhanh hiện nay. Câu nhìn tên bắt đầu tính giờ ngay khi hiện.
- "Chơi lại" giữ kiểu câu và nhóm đang chọn, chọn loài ngẫu nhiên lại. Các bài khác khi chơi lại cũng giữ nhóm. Kiểu câu và nhóm lưu trong câu hỏi, nên tải lại trang vẫn còn.

### Đáp án sai

- 4 lựa chọn, thiếu dữ liệu thì 3; dưới 3 thì loài đó không thành câu hỏi.
- Lấy loài **cùng nhóm** trước, thiếu mới lấy nhóm khác. Loài chưa gắn nhóm lấy ngẫu nhiên.
- Một luật cho cả ba dạng: loại loài nào có tên hoặc tên gọi khác đã lưu, ở ngôn ngữ hỏi hoặc ngôn ngữ trả lời, trùng với tên hay tên gọi khác của loài đang hỏi. Các lựa chọn cũng khác nhau từng đôi. Tên hỏi trùng với chính đáp án thì không dùng dạng đó.
- Trả lời xong hiện tên của loài ở các ngôn ngữ còn lại, gồm cả tên khoa học. Tổng kết luôn gọi loài bằng tên Việt.

### Chỗ khác bị ảnh hưởng

- Lịch sử và Thành tích ghi "Đố nhanh". Phiên Đoán hình cũ vẫn ghi "Đoán hình".
- Nhiệm vụ "Đúng 8 câu trong một lượt" được giao khi Đố nhanh có đủ 8 câu, thay cho đủ 8 loài có ảnh.
- Ôn tập không đổi: mục `image` hỏi bằng hình, mục `match:*` lên bảng ghép.

## Chọn nhóm

```
Học loài nào?
 Để app chọn
 Cả nhóm    Cá (9) · Giáp xác (2) · Nhuyễn thể (4)
 Từng loài  Cá hồi hồng · Tôm sú · …
```

- Chỉ hiện nhóm có loài học được trong bộ đang mở, kèm số loài. Không loài nào gắn nhóm thì không có phần "Cả nhóm". Loài chưa gắn nhóm vẫn học được qua "Để app chọn" và "Từng loài".
- Chọn nhóm thì **mọi bài trong "Luyện nghiệp vụ" chỉ hỏi loài của nhóm đó**. Bài nào nhóm không đủ dữ liệu thì ghi "Chưa mở" kèm lý do, bài khác vẫn chơi được. Ví dụ Giáp xác có 2 loài: Flashcard mở (6 thẻ), Đố nhanh chưa mở.
- Đố nhanh, Dễ nhầm, Ghép tên: đáp án sai và tên thừa được lấy ngoài nhóm khi nhóm thiếu; câu hỏi thì không. Nghe giữ luật hiện nay (lựa chọn lấy từ các loài trong lượt), nên nhóm cần đủ loài của chính nó.
- Flashcard theo nhóm vẫn ưu tiên loài đến hạn, rồi loài mới, trong nhóm.
- Chọn một loài: như hiện nay, chỉ có tác dụng với Ghép tên và Flashcard. Dòng ghi chú chỉ hiện khi đang chọn một loài.
- "Thả lưới" và Ôn tập không theo nhóm.

## Trang chủ

- Ô "Đoán hình nguyên liệu" thành "Đố nhanh". Dòng phụ theo dữ liệu: có ảnh "Nhìn hình hoặc nhìn tên, chọn tên đúng."; không có "Nhìn tên, chọn tên đúng.". Số câu là số câu thật của lượt sẽ mở.
- Hai lựa chọn riêng của bài nằm **ngay dưới bài đó**, không ở đầu mục:
  - Đố nhanh: "Kiểu câu" Trộn, Nhìn hình, Nhìn tên. "Nhìn hình" chỉ hiện khi đủ loài có ảnh cho một lượt. Chỉ còn một kiểu chơi được thì ẩn cả hàng.
  - Nghe: "Đọc tiếng" Anh, Nhật, Khoa học, thay ô "Bài Nghe đọc tiếng gì?".
- Kiểu câu nhớ trong trình duyệt. Kiểu đã nhớ mà bộ hoặc nhóm hiện tại không chơi được thì dùng Trộn, không báo lỗi.

## Điều kiện từ dữ liệu

- **Máy chủ là nơi duy nhất đếm** bài nào mở được và có mấy câu, cho cả bộ và từng nhóm, bằng chính các hàm dựng câu hỏi. Web không đếm lại và không chứa ngưỡng. Riêng Nghe: máy chủ báo số câu và dùng bản thu hay giọng máy, web chỉ xét thêm thiết bị có giọng đó không.
- Đã báo mở được thì bấm phải mở được: lọc nhóm trước rồi mới lấy mẫu, để nhóm nhỏ không lọt khỏi mẫu 100 loài của bộ lớn; nếu cách xáo ngẫu nhiên cho ít câu hơn số đã báo thì dùng thứ tự cố định lúc đếm.
- Chỉ tính khi mở danh mục trang chủ, không tính ở các lệnh khác. Không lưu kết quả theo bộ, vì duyệt hay thu hồi ảnh làm đổi điều kiện mà không cần xuất bản lại.
- Thêm loài, ảnh, bản thu, hồ sơ HS hay gắn nhóm rồi xuất bản thì trang chủ tự đổi, không cần sửa code.
- Dữ liệu đổi giữa lúc xem và lúc bấm: máy chủ trả câu báo rõ, web tải lại danh mục. Máy chủ không tự đổi sang kiểu câu khác.

## Ràng buộc

- Dữ liệu mới nằm trong JSON của câu hỏi, không migration. Bài mới là một chế độ riêng ở máy chủ; chế độ Đoán hình cũ giữ lại cho web cũ, Ôn tập và phiên đang mở.
- API trước, web sau; quay lại thì web trước, API sau. Lượt Đố nhanh đang mở khi quay lại web cũ vẫn trả lời được, vì tên đang hỏi có trong câu lệnh của đề, nhưng không có đồng hồ và có một nút nghe không chạy.
- Học thử bằng mã mời chơi được, không có lịch ôn. Studio không đổi.
- Đáp án không có trong dữ liệu gửi xuống trước khi trả lời. Từ 320 px, vùng chạm 44 px, bàn phím, trình đọc màn hình (tên nước ngoài có gắn ngôn ngữ), tắt chuyển động.

## Đề xuất đã được chủ dự án duyệt ngày 25/12

1. Có câu nhìn hình chọn tên khoa học, không chỉ Anh và Nhật.
2. Câu hỏi bằng tên và câu nhìn hình chọn tên nước ngoài ghi vào lịch ôn của Ghép tên. Nhìn nhầm hình ở dạng sau cũng làm tên đó phải ôn lại từ đầu.
3. Chọn nhóm có tác dụng với cả 6 bài, không chỉ Đố nhanh, Nghe, Ghép tên và Flashcard.
4. Dời lựa chọn tiếng của bài Nghe xuống ngay dưới bài Nghe.
5. Mỗi loài hỏi một lần mỗi lượt, nên nhóm 4 loài chỉ có 4 câu.
