# Đợt 3: Ghép tên dựng bảng 4 tên và Flashcard nhanh

Ngày 25/12/2026. Nhánh `feat/match-flash`, dựng trên `main` 66d2792.

## Vì sao

Đợt 1 đã làm Đoán hình, Dễ nhầm và Nghe có nhịp như trò chơi. Ghép tên và Flashcard vẫn chậm: Ghép tên phải ghép hết rồi nộp mới biết đúng sai, Flashcard mất 3 chạm mỗi thẻ và mỗi lượt chỉ có 1 loài. Người học là nhân viên xuất nhập khẩu và người mới vào nghề, học nhanh trên điện thoại, cần nối được bốn tên của cùng một loài. Kết quả cần đạt: hai bài này nhanh ngang ba trò của Đợt 1, và chơi xong một lượt Ghép tên thì thấy trọn bảng Việt, Anh, Nhật, khoa học của 5 loài.

## Chủ dự án đã chốt

- Ghép tên theo cách B: cùng 5 loài qua 3 chặng, bảng 4 tên dựng dần, chạm là chấm, có combo.
- Lần chọn đầu mới tính điểm và lịch ôn. Combo chỉ để vui, không cộng điểm.

Phần Flashcard đã trình cùng lúc và chủ dự án không chỉnh gì: chạm đâu cũng lật, chấm xong sang thẻ kế, chọn mặt trước, 3 loài mỗi lượt, giữ 2 mức tự chấm. Các chi tiết khác là đề xuất của người thiết kế, gom ở mục "Đề xuất cần chủ dự án xem".

## Không làm

- Đồng hồ hay điểm tốc độ cho hai bài này. Mức tự chấm thứ ba ("Khó"). Hỏi lại thẻ "Chưa nhớ" ở cuối lượt.
- Lọc theo nhóm loài và chọn kiểu đề (Đợt 4). Nội dung mới. Không migration.

**Coi là hỏng nếu:** đáp án lộ trước khi chọn; chọn lại sau khi sai mà vẫn được tính đúng; tải lại trang mất các cặp đã ghép; lịch ôn, chuỗi ngày hoặc điểm tính khác quy tắc hiện nay; tên khoa học dài bị ngắt giữa chữ ở 390 px.

## Ghép tên

```
Chặng 2/3 · Tiếng Nhật         Combo ×4   80 điểm
┌ Tôm sú ───────────────┐   ┌ ウシエビ    ┐
│ Black tiger shrimp    │   │ サケ        │
│ Mực ống               │   │ ヤリイカ    │
│ Squid                 │   │ マダコ      │
└───────────────────────┘   └ …           ┘
```

### Một lượt

- Cùng 5 loài, 3 chặng theo thứ tự: tiếng Anh, tiếng Nhật, khoa học. Bộ học không đủ 5 loài thì 4 hoặc 3; dưới 3 báo lỗi như hiện nay.
- Các loài trong lượt phải khác nhau ở cả bốn tên. Nếu người học tự chọn loài ở trang chủ thì loài đó có mặt, còn lại ngẫu nhiên.
- Cột trái là tên Việt, bên dưới có các tên đã ghép ở chặng trước. Cột phải là tên của chặng này, xáo trộn, **thêm 1 tên thừa** của một loài ngoài lượt để cặp cuối không tự đúng. Tên thừa cũng phải khác mọi tên trong cột. Không có loài nào phù hợp thì bỏ tên thừa.
- Thứ tự cột trái giữ nguyên qua ba chặng.

### Chọn và chấm

- Chọn ô bên nào trước cũng được; chọn đủ một trái, một phải là gửi chấm. Chạm lại ô đang chọn để bỏ chọn.
- **Đúng:** hai ô khoá, tên hiện dưới tên Việt, có tiếng và hiệu ứng ngắn, combo tăng 1, "+10" nếu là lần chọn đầu của loài đó.
- **Sai:** hai ô rung đỏ kèm biểu tượng, combo về 0. Ô bên trái vẫn được chọn để chọn tiếp ô phải. Không hiện đáp án.
- Lần chọn đầu tính cho loài ở cột trái. Loài đã chọn sai một lần thì ghép đúng sau đó không có điểm và không tăng combo.
- Trong lúc chờ máy chủ vẫn chọn ô khác được; các cặp được gửi lần lượt. Mất mạng thì giữ cặp đang chọn, báo lỗi và cho gửi lại.
- Combo chạy xuyên ba chặng. Chip hiện từ ×2, hiệu ứng nổi ở 3, 5, 10 và 15.
- Không có nút bỏ qua trong lượt.

### Hết chặng

- Đúng hết ngay lần đầu: dải xanh "Xong chặng Anh · 5/5", tự sang sau 1,2 giây.
- Có cặp từng sai: dải liệt kê các cặp đó với tên đúng, chờ chạm "Tiếp".
- Tạm dừng, tải lại hoặc mở lại bằng "Tiếp tục phiên học" thì vào đúng chặng, giữ các cặp đã khoá, combo và điểm. Máy chủ lưu thứ tự các lần chọn để dựng lại combo.

### Tổng kết

- Giữ khung tổng kết hiện có, tiêu đề "N / 5 loài vào lưới". Loài vào lưới khi cả ba chặng đều đúng lần đầu.
- Thay danh sách loài bằng **bảng 4 tên**: từ 900 px là bảng 4 cột; hẹp hơn thì mỗi loài một khối gồm tên Việt và ba tên bên dưới. Mỗi tên có dấu đúng hoặc sai (biểu tượng, không chỉ màu) theo lần chọn đầu, kèm ghi chú lịch ôn của loài.
- Số liệu tính theo cặp: "Cặp được chấm 15", "Đúng lần đầu 87%", điểm, combo cao nhất. Ẩn "Câu bỏ qua".
- Nút chính "Chơi lại" mở lượt mới với loài ngẫu nhiên. Có cặp sai thì thêm nút phụ "Ôn lỗi".
- Bảng 4 tên và "Chơi lại" chỉ có ở lượt Ghép tên đủ ba chặng. Lượt Ôn tập và "Ôn lỗi" giữ danh sách loài như hiện nay, không có "Chơi lại"; số liệu ở đó đếm mỗi cặp ghép là một câu, gộp với các câu khác.
- Phần điểm, mục tiêu ngày và nhiệm vụ của Đợt 2 giữ nguyên.

### Trong Ôn tập

Hiện mỗi mục ghép tên đến hạn mở một bảng 5 cặp riêng, độn thêm loài khác. Một lượt mới tạo tới 15 mục đến hạn vào hôm sau, nên cách đó sẽ thành hàng chục cặp trùng nhau. Đổi lại:

- Các mục ghép tên đến hạn cùng ngôn ngữ gom vào một bảng, tối đa 5 mục mỗi bảng. Cột trái **chỉ có loài đến hạn**, không độn loài khác, nên không loài nào bị ghi nhật ký oan.
- Cột phải là tên của các loài đó cộng tên thừa, ít nhất 4 ô (3 nếu bộ học không đủ). Một mục đến hạn vẫn chơi được: 1 hàng bên trái, 4 ô bên phải.
- "Ôn N mục" và giới hạn mỗi lượt vẫn đếm theo mục, không theo bảng. Bảng nằm ở vị trí của mục đến hạn sớm nhất trong bảng.
- Nhiệm vụ "Ôn tập 5 câu" đếm mỗi mục trên bảng là một câu. Nhiệm vụ khác giữ nguyên.
- Hết bảng thì sang câu kế như các câu ôn khác.

### Ôn lỗi

Sau lượt Ghép tên, "Ôn lỗi" chỉ hỏi lại các loài đã chọn sai ở từng chặng, cộng tên thừa, theo đúng dạng bảng của Ôn tập. Lần chọn cũ được xoá. Lịch ôn và điểm theo quy tắc làm lại đang chạy.

### Điểm, mục tiêu, lịch ôn

- Mỗi chặng ghi nhật ký khi xong: một dòng cho mỗi loài với kỹ năng `match:en`, `match:ja`, `match:scientific`, đúng hay sai theo lần chọn đầu. Bỏ ngang giữa chặng thì chặng đó chưa ghi gì, như hiện nay.
- 10 điểm mỗi cặp đúng lần đầu, tối đa 150 một lượt (Đoán hình tối đa 190). Mỗi cặp là một câu của mục tiêu ngày, nên một lượt đủ 5 loài là 15 câu, đạt luôn mục tiêu 10. Điều này đã đúng với Đoán hình 10 câu.
- Quy tắc nhiệm vụ của Đợt 2 giữ nguyên, trừ cách đếm "Ôn tập 5 câu" ở trên.

## Flashcard

### Một lượt

- 3 loài × 3 tên = 9 thẻ. Các thẻ xen kẽ loài: qua mỗi vòng gặp đủ 3 loài, mỗi loài hỏi một ngôn ngữ khác, để thẻ sau không lộ thẻ trước.
- Loài đầu là loài người học tự chọn hoặc loài "Thả lưới" đề nghị. Các chỗ còn lại, với học viên: lấy theo thứ tự mẻ lưới hôm nay (đến hạn, rồi chưa học), thiếu thì ngẫu nhiên. Học thử: ngẫu nhiên. Bộ học ít loài thì lượt ngắn hơn.
- Học từ trang một loài trong Thư viện vẫn là 3 thẻ của đúng loài đó.
- Thẻ trong Ôn tập cũng có chạm để lật, tự sang và mặt trước như dưới đây; số thẻ do lịch ôn quyết định.

### Lật và tự chấm

- Chạm bất kỳ đâu trên thẻ là lật, trừ liên kết nguồn ảnh và nút nghe. Nút "Chạm để lật thẻ" vẫn còn cho bàn phím và trình đọc màn hình.
- Lật xong hiện "Chưa nhớ" và "Đã nhớ", chạm là sang thẻ kế ngay. Bỏ bước "Tiếp tục". Thẻ cuối sang thẳng tổng kết.
- 300 ms đầu của thẻ mới bỏ qua thao tác chạm để không lật nhầm. Tự chấm vẫn gửi nền như hiện nay; lỗi lưu vẫn báo và gửi lại được.
- Giữ 5 điểm mỗi thẻ và lịch ôn như hiện nay.

### Mặt trước

| Lựa chọn                       | Mặt trước                                     | Mặt sau                                     |
| ------------------------------ | --------------------------------------------- | ------------------------------------------- |
| **Tên Việt và ảnh** (mặc định) | như hiện nay                                  | tên nước ngoài được hỏi, cách đọc, nút nghe |
| **Chỉ ảnh**                    | ảnh, hỏi "Tên tiếng Nhật?"; không có tên Việt | tên Việt và tên nước ngoài                  |
| **Tên nước ngoài**             | tên Anh/Nhật/khoa học, nút nghe               | tên Việt, ảnh, cách đọc                     |

- Nút chọn nằm trong màn flashcard, đổi được ngay giữa lượt cho thẻ chưa lật và các thẻ sau. Trình duyệt nhớ lựa chọn.
- "Có ảnh" nghĩa là có ảnh bìa mà flashcard đang dùng; đây là thẻ tự chấm nên không đòi ảnh nhận diện đã duyệt.
- Mặt "Tên nước ngoài" cần gọi máy chủ lấy tên trước khi hiện, nên có trạng thái đang tải và lỗi có nút thử lại; thẻ kế được tải trước.
- Thẻ không có ảnh mà chọn "Chỉ ảnh" thì thẻ đó dùng mặt trước "Tên Việt". Không lấy ảnh khác thế vào.
- Khi tên Việt là đáp án, mặt trước không được để lộ qua chữ thay ảnh, tiêu đề hay nhãn trình đọc màn hình.
- Cả ba mặt trước ghi cùng kỹ năng `name:en|ja|scientific` và cùng lịch ôn: chúng đều hỏi mối nối giữa loài và tên đó.

## Trang chủ

- Thẻ Ghép tên: "Nối đủ 4 tên của 5 loài.", "3 chặng". Thẻ Flashcard: "3 loài, 9 thẻ".
- Ô "Loài học tên" đổi thành "Học loài nào?", có thêm mục đầu "Để app chọn", là mặc định. Hiện ô này luôn chọn sẵn loài đầu danh mục, khiến lượt nào cũng có cùng một loài.
- Ô "Hướng ghép tên" đổi thành "Bài Nghe đọc tiếng gì?" với "Tiếng Anh", "Tiếng Nhật", "Tên khoa học", vì chỉ Nghe còn dùng. Chủ dự án chê cả tên cũ lẫn "Ngôn ngữ nghe" là khó hiểu.

## Ràng buộc

- Máy chủ chấm từng cặp và giữ lần chọn đầu, giống các bước dẫn của hồ sơ HS. Đáp án không có trong dữ liệu gửi xuống. Gửi trùng, hai tab hoặc mạng chập chờn không đổi được lần chọn đầu.
- Dữ liệu mới nằm trong JSON của câu hỏi, **không migration**.
- Chỉ web mới xin kiểu chơi mới khi mở lượt. Phiên mở trước khi triển khai vẫn chơi theo kiểu cũ tới hết hạn (120 phút); trang web cũ đang mở thì chơi kiểu cũ tới khi tải lại. Vì vậy giữ đường cũ thêm một bản.
- Triển khai: API trước, web học viên sau. Quay lại: trả web trước rồi mới trả API.
- Học thử bằng mã mời chơi được cả hai bài, không có điểm tích lũy, như hiện nay. Studio không đổi.
- Dùng được từ 320 px, vùng chạm ít nhất 44 px, dùng được bằng bàn phím, có thông báo kết quả cho trình đọc màn hình, tắt chuyển động khi máy yêu cầu. Ở 390 × 844 thấy đủ 5 hàng cùng 6 ô bên phải mà không cuộn ở chặng Anh; chặng khoa học có thể cuộn nhẹ.

## Hướng đã cân nhắc

1. **4 cột trên một màn hình như seafood-master.** Đẹp trên máy tính; trên điện thoại mỗi ô khoảng 85 px, và chọn đủ 4 ô mới chấm nên không biết sai ở đâu.
2. **3 chặng dựng bảng 4 tên (chọn).** Ô to, biết sai ngay, cuối lượt vẫn có bảng 4 cột. Cần thêm một lời gọi máy chủ cho mỗi cặp.
3. **Giữ 2 cột một hướng, chỉ chấm ngay.** Ít việc nhất nhưng không cho thấy bốn tên của loài.

Với Flashcard, mặt trước do trình duyệt lo (thẻ tự chấm nên không cần giấu đáp án khỏi máy khách); máy chủ chỉ thêm số loài mỗi lượt.

## Đề xuất đã được chủ dự án duyệt ngày 25/12

1. Cột phải có thêm một tên thừa.
2. Một lượt Ghép tên là 15 câu, đủ đạt mục tiêu ngày 10 câu.
3. Hết chặng có cặp sai thì dừng cho xem lại, không tự sang.
4. "Chỉ ảnh" ở loài chưa có ảnh thì hiện tên Việt.
5. Trang chủ: "Bài Nghe đọc tiếng gì?" và "Học loài nào?" (mặc định "Để app chọn").
6. Ôn tập gom các mục ghép tên cùng ngôn ngữ vào một bảng, chỉ gồm loài đến hạn.

## Để người làm quyết

Tên trường và chia file, kiểu dáng ô, dải hết chặng và bảng tổng kết trong hệ thiết kế hiện có, chỗ đặt nút chọn mặt trước.

## Kiểm trước khi giao

- API: lần chọn đầu bất biến, gửi trùng, gửi đồng thời, tên thừa, không lộ đáp án, nhật ký ba chặng, làm lại, phiên và web kiểu cũ, chọn loài cho Flashcard, gom mục đến hạn trong Ôn tập, ôn lỗi chỉ gồm cặp sai.
- Web: đúng, sai, chọn lại, hết chặng, tải lại giữa chặng, lỗi mạng, ba mặt trước, không lộ tên Việt, chống chạm nhầm.
- Chơi thật trên trình duyệt ở 320, 390 và 1280 px với máy chủ thật, đối chiếu điểm với cơ sở dữ liệu. Thử trên điện thoại do chủ dự án làm ở đợt kiểm chung.
