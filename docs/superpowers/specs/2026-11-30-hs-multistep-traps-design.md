# HS nhiều bước có ghi chú "bẫy" (giai đoạn 3, phần 4): thiết kế ngắn

Trạng thái: chờ chủ dự án duyệt (30/11/2026). Chủ dự án chọn hướng A: mỗi hồ sơ HS là chuỗi bước, nộp từng bước, ghi chú bẫy chỉ hiện **sau khi nộp bước đó**, không bao giờ hiện trên đề.

## Ý định và lý do

Tra mã HS thật là một chuỗi quyết định (tươi/đông/chế biến, nguyên con/phi lê/bóc vỏ, rồi mới tới mã). Người mới nhầm ở các điểm chuyển giữa các bước, không phải ở bước chọn mã cuối. Ghi chú bẫy báo trước thì mất tác dụng, nên nó nằm ở phản hồi.

## Mục tiêu

- Hồ sơ HS có thể có 1 đến 3 bước dẫn (mỗi bước: một câu hỏi, 2 đến 6 lựa chọn, đúng một đáp án, ghi chú bẫy tùy chọn) rồi tới bước cuối là chọn mã như hiện nay.
- Người học nộp từng bước. Nộp xong bước nào thì thấy ngay đúng/sai của bước đó và ghi chú bẫy của bước đó (nếu có), rồi mới sang bước kế. Bước đã nộp không đổi lại được.
- Cả hồ sơ tính **đúng** chỉ khi mọi bước đúng. Tiến độ, lịch ôn, combo, "làm lại câu sai" vẫn coi mỗi hồ sơ là một câu (mục tiêu vẫn là id hồ sơ).
- Hồ sơ cũ không có bước dẫn chạy y như hiện nay, kể cả hồ sơ "Chưa đủ thông tin".
- Studio: biên tập viên thêm, sửa, xóa bước dẫn và ghi chú bẫy trên bản nháp; nội dung đi qua duyệt như hồ sơ hiện có.
- Dữ liệu mẫu: vài hồ sơ nháp từ các bẫy đã bàn (tôm hấp còn vỏ, tôm bóc vỏ nấu chín, tôm tẩm bột, cá phi lê, chả cá), **chưa duyệt** cho đến khi người rành biểu thuế đối chiếu.

## Không làm

- Không có thời gian, âm thanh, hay combo riêng cho bước. Không áp cho hồ sơ "Chưa đủ thông tin". Không đổi cách chấm của các loại câu khác. Không thêm cột hay migration (nội dung nằm trong JSON `data` của hồ sơ).
- Không nhập mã HS thật vào dữ liệu VPS hay dữ liệu của chủ dự án; chủ dự án duyệt nội dung trong Studio.

## Cách làm (đã cân nhắc)

- **Chọn A:** dữ liệu hồ sơ thêm `guideSteps?: { prompt, options: {label, correct}[], trap?: string }[]` (tối đa 3). Khóa `steps` đã có trong nội dung cũ với dạng khác (`{ question, options, explanation }`, spec 2026-11-18 §7.1) nên không dùng; mọi đường xử lý của tính năng này bỏ qua `steps` cũ. API kiểm hợp lệ khi lưu (đúng một đáp án mỗi bước, độ dài, ghi chú bẫy ≤ 400 ký tự). Khi tạo phiên, mỗi bước được xáo thứ tự và gắn id ngẫu nhiên trong dữ liệu riêng của câu; đề gửi cho trình duyệt chỉ có bước hiện tại, không có đáp án, không có ghi chú bẫy.
- Bước dẫn nộp qua điểm gọi mới `POST /learning/sessions/:id/questions/:qid/steps/:n` (`{ optionId }`): server **ghi lại lựa chọn đầu tiên** của bước vào dữ liệu riêng của câu (không đổi được; gọi lại với lựa chọn khác trả kết quả đã lưu), trả `{ correct, correctOption, trap, nextStep }`. Phải nộp bước n−1 mới được nộp bước n.
- Nộp bước cuối đi qua điểm `attempts` hiện có; server chấm: mọi bước đã nộp đúng **và** mã đúng. Chưa nộp đủ bước thì 400. Lời giải cuối thêm danh sách các ghi chú bẫy đã gặp.
- Loại: B (một màn nhiều ô chọn nộp một lần, mất thông tin sai ở bước nào), C (chỉ thêm ghi chú bẫy ở lời giải một bước, không phải nhiều bước).
- `scenarioFingerprint` thêm các bước để thay đổi nội dung đặt lại thống kê ôn như hồ sơ hiện có.

## Giới hạn cần biết

- API và OpenAPI đổi (điểm gọi mới, trường mới trong dữ liệu hồ sơ); khi deploy đưa API lên trước web, không có migration. Studio và web learner cùng đổi.
- Server không ép thời điểm; người cố ý gọi điểm bước nhiều lần chỉ xem được đáp án của chính mình (lựa chọn đầu đã khóa).
- Chưa kiểm trên điện thoại thật; kiểm bằng Chromium và WebKit trên máy Mac.

## Việc để người thực hiện quyết

Tên trường và kiểu TypeScript, cách bố cục bước trên màn học (theo kiểu `QuestionView`), cách hiện danh sách bẫy ở kết quả cuối, chữ trên nút, cách bố trí biên tập bước trong `HsAdmin.tsx`, số hồ sơ mẫu.
