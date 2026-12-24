# Đợt 2: điểm cộng dồn, mục tiêu ngày và nhiệm vụ thưởng

Ngày 25/12/2026. Nhánh `feat/daily-goal`, dựng từ `main` (đã có Đợt 1).

## Vì sao
Đợt 1 làm từng lượt chơi hay hơn, nhưng hết lượt là điểm mất: điểm chỉ nằm trong lượt chơi, bị dọn sau khoảng 2 tiếng. Người học chưa có lý do rõ để quay lại ngày mai. Cần đạt: mở app là biết hôm nay còn bao nhiêu, học xong một lượt là thấy mình tiến lên.

## Chủ dự án đã chốt
- Có điểm cộng dồn kèm **cấp nghề biển** (phương án B).
- Có thêm **nhiệm vụ mỗi ngày** (phương án C), nhưng là phần tùy chọn: chỉ thưởng thêm, không làm cũng không mất gì. B là phần chính.
- Từ trước: không có độ hiếm, không bảng xếp hạng.

Mọi con số và chi tiết còn lại là đề xuất, gom ở mục "Đề xuất cần chủ dự án xem".

## Không làm
- So sánh giữa người học, trừ điểm, mạng (tim), khóa nội dung theo cấp, đổi điểm lấy quà.
- Thông báo đẩy, email nhắc học, đóng băng chuỗi ngày.
- Đổi cách tính chuỗi ngày, lịch ôn, mức nhớ, huy hiệu.
- Điểm, cấp, mục tiêu trong Studio và báo cáo lớp. Điểm là để vui, không phải thước đo đánh giá nhân viên.

**Coi là hỏng nếu:** điểm ảnh hưởng lịch ôn; bỏ nhiệm vụ mà thấy như bị phạt; điểm trên màn hình khác điểm đã lưu; học trước nửa đêm bị tính sang ngày khác.

## Các cách đã cân nhắc
- **A. Chỉ tổng điểm:** gọn nhất, nhưng con số dễ thành vô nghĩa. Loại.
- **B. Tổng điểm và cấp:** có đích để tới, cấp tính thẳng từ điểm. Chủ dự án chọn làm phần chính.
- **C. Nhiệm vụ ngày:** lợi cho việc ôn tập, nhưng dễ rối. Chủ dự án chọn làm phần thưởng thêm.
- Về lưu trữ: lưu điểm thưởng tốc độ vào nhật ký học rồi cộng khi đọc (chọn), so với giữ một ô tổng điểm trên tài khoản (loại: dễ lệch với nhật ký, khó sửa khi lệch).

## Ba khái niệm, ba việc
| | Đo cái gì | Đạt bằng cách |
|---|---|---|
| Chuỗi ngày (đã có) | Có học hôm nay không | Trả lời 1 câu |
| Mục tiêu ngày | Học đủ nhiều chưa | Trả lời đủ số câu |
| Điểm và cấp | Nhớ chính xác tới đâu | Trả lời đúng (flashcard cho điểm nhỏ vì đã học) |

Chuỗi ngày không phụ thuộc mục tiêu. Duolingo tách hai thứ này và giữ được thêm 3,3% người học sau 14 ngày (blog.duolingo.com/improving-the-streak).

## Điểm
- Mọi kiểu bài: **10 điểm mỗi câu đúng**. Ghép tên tính theo từng cặp đúng. HS tính theo hồ sơ. Ôn tập và ôn lỗi cũng tính.
- Đoán hình, Dễ nhầm, Nghe: cộng điểm tốc độ 0–9 như Đợt 1.
- Flashcard: **5 điểm mỗi thẻ đã chấm**, chọn "đã nhớ" hay "chưa nhớ" đều như nhau, nên không ai có lý do chấm sai cho mình. Cần có điểm vì nút chính "Thả lưới" thường mở flashcard; để 0 thì người chỉ bấm nút đó sẽ mãi ở cấp đầu.
- Bỏ qua, hết giờ, sai: 0 điểm. Vòng "Làm lại câu sai" cuối lượt: 0 điểm.
- Nhiệm vụ thưởng: +30 điểm mỗi nhiệm vụ. Đạt mục tiêu ngày không cộng điểm.
- Ôn tập một mục ghép tên mở cả bài ghép tới 5 cặp. Mọi cặp trong đó đều tính điểm và tính vào mục tiêu, vì người học làm thật từng cặp.
- **Điểm cũ:** nhật ký đã có được tính theo đúng các mức trên (10 điểm mỗi câu đúng, 5 điểm mỗi thẻ). Không ai bắt đầu lại từ 0. Điểm tốc độ của các lượt chơi trước khi có bản này không khôi phục được.
- Tổng điểm chỉ tăng, không bao giờ giảm.

## Cấp
| Cấp | Từ điểm | Ước tính, khoảng 200 điểm mỗi ngày (một lượt game nhanh và một nhiệm vụ) |
|---|---|---|
| Tập sự | 0 | |
| Thuyền viên | 500 | 3 ngày |
| Thủy thủ trưởng | 2.000 | 10 ngày |
| Thuyền phó | 6.000 | 1 tháng |
| Thuyền trưởng | 15.000 | 2,5 tháng |

Cấp cao nhất hiện tổng điểm, không hiện "còn bao nhiêu". Máy chủ tính cấp, web chỉ hiển thị.

## Mục tiêu ngày
- Đếm **câu đã trả lời**, đúng hay sai đều tính, gồm cả thẻ flashcard tự chấm. Bỏ qua và hết giờ không tính. Ghép tên tính từng cặp. Đây đúng là cách nhật ký đang đếm cho chuỗi ngày.
- Mặc định **10 câu**: một lượt game nhanh, hoặc 3–4 lượt flashcard (mỗi lượt 3 thẻ). Đổi được sang 20 hoặc 30 ở trang Tài khoản, có hiệu lực ngay trong ngày.
- Ngày tính theo giờ Việt Nam, dùng chung hàm với chuỗi ngày.
- Đạt rồi học tiếp vẫn đếm: "14/10 câu", thanh đầy.
- Máy chủ ghi lại lần đạt mục tiêu đầu tiên của mỗi ngày kèm lượt làm ra nó. Đổi mục tiêu sau đó không báo đạt lần hai và không xóa lời báo cũ.
- Số liệu "Câu đã trả lời" đang có ở tổng kết và Tiến độ đếm khác (không gồm flashcard, ghép tên tính là 1, gồm hết giờ). Đổi nhãn số cũ thành **"Câu được chấm"** để hai con số không cãi nhau.

## Nhiệm vụ thưởng
Mỗi ngày 3 nhiệm vụ, chọn từ danh sách sau:

| Mã | Chữ hiển thị | Xong khi, tính trong ngày |
|---|---|---|
| `review5` | Ôn tập 5 câu | 5 câu hỏi khác nhau đã trả lời trong lượt Ôn tập theo lịch; một bài ghép là 1 câu; "Ôn lỗi" sau một lượt không tính |
| `correct15` | Trả lời đúng 15 câu | 15 câu đúng, không tính flashcard |
| `twoGames` | Chơi 2 kiểu bài khác nhau | 2 kiểu bài, mỗi kiểu từ 3 câu đã trả lời; Ôn tập không tính là một kiểu |
| `goodRound` | Đúng 8 câu trong một lượt | một lượt có từ 8 câu đúng, không tính flashcard |
| `hs3` | Làm 3 hồ sơ HS | 3 hồ sơ đã trả lời |

- **Ô 1:** `review5` nếu lúc chọn có từ 5 mục đến hạn, ngược lại `correct15`.
- **Ô 2 và 3:** lấy lần lượt theo ngày từ `twoGames`, `goodRound`, `hs3`, để hôm sau khác hôm trước. Bộ học có dưới 3 hồ sơ HS thì bỏ `hs3`. Bộ có dưới 8 loài có ảnh nhận diện thì bỏ `goodRound`. Không đủ thì ngày đó có ít nhiệm vụ hơn, không thêm cho đủ.
- **Chốt ở câu trả lời đầu tiên trong ngày**, đếm mục đến hạn trước khi tính câu đó. Trước lúc ấy trang chủ hiện danh sách dự kiến theo tình trạng hiện tại, vì mục ôn đến hạn đúng 24 giờ sau lần học trước chứ không phải lúc nửa đêm. Chốt rồi thì giữ nguyên tới hết ngày.
- Xong là tự cộng điểm, không cần bấm nhận. Mỗi nhiệm vụ thưởng một lần.
- Hết ngày thì thay bằng danh sách mới. Nhiệm vụ chưa làm biến mất lặng lẽ, không có chữ "bỏ lỡ" hay "thất bại".

## Người học thấy gì

### Trang chủ
Dòng chuỗi ngày hiện nay thành khối "Hôm nay":
```
[lửa] Chuỗi 4 ngày              Thuyền viên · 1.240 điểm
Hôm nay  ▓▓▓▓▓▓▓░░░  7/10 câu
Còn 3 câu là đạt mục tiêu
▸ Thưởng thêm hôm nay  1/3
```
- Chạm "Thưởng thêm hôm nay" mới mở danh sách, mặc định đóng. Mỗi dòng có tên nhiệm vụ, tiến độ ("3/5") và "+30". Xong thì có dấu tích.
- Chưa học: "Học 10 câu hôm nay". Đã đạt: "Đã đạt mục tiêu hôm nay".
- Tải lỗi thì ẩn phần đó, không chặn trang chủ, như dòng chuỗi ngày hiện nay.

### Tổng kết cuối lượt
Một khối ngay dưới số liệu của lượt, có ở **mọi kiểu bài**:
```
+139 điểm · tổng 2.049
Hôm nay ▓▓▓▓▓▓▓▓▓▓ 10/10 câu
✓ Đạt mục tiêu hôm nay
✓ Đúng 8 câu trong một lượt  +30
↑ Lên cấp Thủy thủ trưởng
```
(Trước lượt này có 1.880 điểm: 1.880 + 139 + 30 = 2.049.)

- "+139" chỉ gồm điểm trả lời của lượt. "Tổng" là tổng thật tại lúc xem, gồm mọi nhiệm vụ. Lên cấp xét tổng trước và sau lượt, gồm nhiệm vụ. Lượt không có điểm nào thì ẩn "+0", chỉ hiện tổng.
- Dòng đạt mục tiêu, nhiệm vụ và lên cấp chỉ hiện ở lượt làm ra điều đó. Tải lại trang tổng kết vẫn thấy.
- Con số lớn trong tổng kết của game nhanh vẫn là điểm của lượt, không gồm thưởng nhiệm vụ. Thưởng nhiệm vụ nằm ở dòng riêng.
- Khối chỉ hiện sau khi mọi câu trả lời đã lưu. Tải lỗi thì ẩn khối, phần còn lại của tổng kết vẫn như cũ.
- Không cửa sổ bật lên, không chặn "Chơi lại". Lên cấp có hiệu ứng ngắn, tắt khi máy đặt giảm chuyển động.

### Tiến độ
- Thẻ cấp: tên cấp, tổng điểm, thanh tới cấp kế và "còn 760 điểm".
- 7 ngày gần nhất: mỗi ngày một cột số câu đã trả lời, có số bằng chữ cho trình đọc màn hình. Không đánh dấu ngày nào "hỏng".
- Trang này dùng chung với màn xem người học của quản lý trong Studio: ở đó **không** hiện hai phần trên.

### Người học thử bằng mã mời
Không có phần nào ở trên, vì không có nhật ký học.

## Phía máy chủ
- **Migration, chỉ thêm:** cột điểm tốc độ trong `LearningAttempt` (mặc định 0), cột mục tiêu ngày trong `User` (mặc định 10), bảng theo ngày cho nhiệm vụ và lần đạt mục tiêu (người học, ngày, mã, lúc xong, lượt làm ra, số điểm; duy nhất theo người học, ngày và mã). Bản API cũ vẫn chạy được trên cơ sở dữ liệu mới.
- Tổng điểm luôn cộng từ nhật ký và bảng nhiệm vụ, không có ô tổng riêng.
- Kiểm nhiệm vụ trong cùng giao dịch với lưu câu trả lời. Gửi trùng hay hai tab không thưởng hai lần.
- `GET /me/daily`: chỉ đọc, không ghi gì. Gồm mục tiêu, số câu hôm nay, tổng điểm, cấp, 7 ngày, nhiệm vụ. Kèm mã lượt chơi thì trả thêm lượt đó làm ra gì: điểm của lượt, có đạt mục tiêu không, nhiệm vụ nào xong, có lên cấp không. Chỉ tài khoản học viên, chỉ dữ liệu của chính mình.
- `PATCH /me` nhận thêm mục tiêu ngày: chỉ 10, 20 hoặc 30.
- Lượt chơi kéo qua nửa đêm: mỗi câu tính vào ngày trả lời câu đó. Tổng kết báo đạt mục tiêu nếu lượt đó làm đạt ở bất kỳ ngày nào nó chạm tới. Thanh tiến độ lấy ngày của câu cuối; nếu ngày đó không còn là hôm nay thì ghi ngày ("25/12") thay chữ "Hôm nay".
- Câu trả lời lưu trong lúc triển khai bởi API cũ vẫn có điểm cơ bản, chỉ thiếu điểm tốc độ và có thể chưa mở nhiệm vụ; câu trả lời kế tiếp sẽ xét lại cả ngày.
- Tính lại lịch ôn (`rebuild-progress`) không động tới điểm và nhiệm vụ.

## Triển khai
Có migration nên thứ tự là: sao lưu, migrate, API, web học viên. Lùi bản chỉ cần lùi API và web, không cần lùi cơ sở dữ liệu.

## Đề xuất cần chủ dự án xem
1. Mục tiêu mặc định 10 câu (một lượt game nhanh, hoặc 3–4 lượt flashcard), đổi được 20 hoặc 30.
2. Tên 5 cấp và các mốc 500, 2.000, 6.000, 15.000.
3. Flashcard 5 điểm mỗi thẻ, bằng nửa câu đúng, dù nhớ hay chưa nhớ.
4. Nhiệm vụ thưởng 30 điểm, danh sách đóng sẵn trên trang chủ để không lấn phần chính.
5. Quản lý không thấy điểm và cấp của nhân viên.

6. Đổi nhãn số cũ "Câu đã trả lời" thành "Câu được chấm".

## Việc để người thực hiện quyết
Tên cột, bảng và trường trong API; bố cục và hiệu ứng theo token hiện có; tên test.
