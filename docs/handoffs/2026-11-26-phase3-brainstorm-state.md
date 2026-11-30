# Giai đoạn 3: trạng thái brainstorm cuối ngày 26/11/2026 (để làm tiếp hôm sau)

Giai đoạn 3 là các tính năng đã nêu ngày 19/11/2026: HS nhiều bước có nhãn "bẫy", tính giờ cho Đoán hình, combo điểm cho Ghép tên, đọc tên bằng giọng máy, hiệu ứng âm thanh. Phase 2.5 (tài khoản, phân quyền, tách Studio, tách tầng web thành `edge` + `web-learner` + `web-studio`) đã xong và đã deploy lên VPS ngày 26/11/2026, mã trên `main` ở origin (`20185cb`).

Đang ở bước: **brainstorm giai đoạn 3, chưa có design, chưa có plan, chưa có code.** Tính năng ưu tiên đầu tiên theo chủ dự án: **đọc tên bằng giọng máy** (cần biết tên đọc thế nào).

## Đã chốt về giọng máy

- Làm cả A (giọng máy trên thiết bị, ghi "giọng máy, tham khảo") và B (file giọng sinh sẵn; người duyệt nghe rồi mới coi là chuẩn).
- Admin tạo giọng ngay trên Studio, không cần dev chạy script (API gọi dịch vụ giọng; khóa chỉ nằm trên API, có trần chi tiêu). **Để dành tới khi có khách và có tài khoản dịch vụ riêng.**
- Mỗi ngôn ngữ có thể dùng dịch vụ riêng.
- Tên khoa học đọc theo quy ước phổ biến nhất (Anglo-Latin), ghi rõ là quy ước đọc của bộ học.
- Chưa dùng AWS/Azure/Google lúc này (chưa có khách). Ghi chú tạo tài khoản: `docs/handoffs/2026-11-26-tts-provider-setup.md`.
- Không dùng profile AWS `reblue-dev` (của dự án khác). Không dùng cổng không chính thức (hệ thống đã chặn thử edge-tts; không đi đường vòng).

## Kết quả nghe thử

- Vòng 1 (giọng macOS; chủ dự án nghe): tiếng Nhật Kyoko 8/8 chuẩn, Eddy 4/8, Reed 1/8, Sandy 0/8; tiếng Anh Samantha và Eddy 6/6, Flo 3/6; tên khoa học: nghe được nhưng chưa biết đúng không. Kết quả thô: `.local/tts-listening/ratings-round1.txt` (ghi chú là về độ rõ, chưa phải trọng âm; vẫn cần người nghe được trọng âm tiếng Nhật duyệt).
- Vòng 2 (Kokoro-82M mã nguồn mở, chạy trên máy; chủ dự án nghe ngày 27/11/2026): tiếng Nhật `jf_alpha` 7/8 chuẩn (ウニ chấm Sai), `jm_kumo` 6/8 chuẩn (ウシエビ, イセエビ chấm Tạm), tiếng Anh `af_heart` 6/6 chuẩn. Tốt hơn điểm tự chấm của tài liệu Kokoro, gần ngang Kyoko (8/8). Vẫn là độ rõ, chưa phải trọng âm. Chọn được giọng khác nhau cho từng tên (người duyệt chọn clip tốt nhất mỗi tên).
- Hướng hiện tại: Kokoro chạy trong một container `tts` trên VPS để admin bấm tạo giọng trên Studio, miễn phí, không khóa dịch vụ ngoài. **Cần biết trước:** RAM và đĩa của VPS (image khoảng 2 GB, mô hình 327 MB), và kiểm giấy phép espeak-ng (GPL-3.0) khi đóng gói vào image. Chưa quyết định. Thông tin gốc ở bên dưới: Tiếng Nhật `jf_alpha`, `jm_kumo` (8 tên), tiếng Anh `af_heart` (6 tên). Tài liệu Kokoro tự chấm `jf_alpha` C+ và `jm_kumo` C-, yếu với chuỗi rất ngắn, không có ký hiệu trọng âm. Giấy phép Apache-2.0 (dùng trong sản phẩm được); `jm_kumo` cần ghi công Koniwa. Chưa thử VOICEVOX, Style-BERT-VITS2; Piper không có giọng Nhật.

## Dữ liệu cần nhớ

- DB: tiếng Anh 127 tên và tên khoa học 109 tên **chưa có phiên âm**; tiếng Nhật 109 tên có phiên âm nhưng chủ yếu là romaji. Cho máy đọc từ chữ katakana của tên.
- Chưa xác nhận giấy phép dùng giọng macOS để sinh file đưa vào app: không làm trước khi kiểm.

## Mở lại trang nghe thử

Các file nằm trong thư mục git-ignored `.local/tts-listening/` (không vào git):

    open .local/tts-listening/tts-trial/index.html

Trang có 86 đoạn; chấm Chuẩn / Tạm được / Sai, bấm "Sao chép kết quả" rồi dán vào chat. Kết quả chấm tự lưu trong trình duyệt (localStorage; vòng 1 đã chấm xong, các đoạn Kokoro chưa chấm). Mô hình Kokoro (314 MB) và môi trường Python (1,2 GB) không được lưu; script sinh lại ở `.local/tts-listening/tts-trial2/scripts/kokoro_synth.py` (chạy bằng `python -I`, cần cài lại `kokoro` 0.9.4 và `misaki[ja,en]` trong venv mới).

## Việc làm tiếp (theo thứ tự)

1. Chủ dự án nghe và chấm 22 đoạn Kokoro, dán kết quả.
2. Câu hỏi brainstorm đang chờ: trong bốn tính năng còn lại (HS nhiều bước có "bẫy", tính giờ Đoán hình, combo điểm Ghép tên, hiệu ứng âm thanh) cái nào quan trọng nhất với người mới vào ngành, và vì sao.
3. Từ đó đưa các cách làm, chốt design, rồi plan. Với giọng máy: cách A trước (giọng thiết bị; tiếng Nhật chọn Kyoko khi có và chỉnh tốc độ chậm; tiếng Anh dùng giọng sẵn có).
4. Cách B (admin bấm tạo giọng trên Studio) khi có khách và tài khoản dịch vụ.

## Việc nhỏ khác còn mở (ngoài giai đoạn 3)

Danh sách đầy đủ ở báo cáo rà soát (nội dung khách, audio thật, vận hành, tài liệu cũ); tóm tắt: README và file follow-up 2.5 còn cũ, `deploy/pilot.env.example` mặc định `ALLOW_INTERNAL_DEMO=true`, chưa có CSP/HSTS, chưa có backup ngoài VPS, tài khoản "An" chưa tạo.

## Cập nhật 27/11/2026: giọng máy (cách A) đã merge vào `main`

- Đã có trên `main` (`306eb2e`): nút "Nghe" với nhãn "Giọng máy, tham khảo" ở hồ sơ loài và mặt lật flashcard (tiếng Anh, tiếng Nhật, tên khoa học; không có tiếng Việt; không dùng trong bài Nghe). **Chưa deploy lên VPS.**
- Đã kiểm trong Chromium và WebKit thật trên máy Mac (script `.local/tts-listening/voice-browser-check.mjs`, không vào git): chọn đúng Samantha và Kyoko, sự kiện bắt đầu và kết thúc đúng, bấm nút khác thì nút cũ tự về trống. Chủ dự án đã nghe thử trên máy Mac và thấy ổn.
- **Chủ dự án test cuối trên điện thoại (iPhone Safari, Android Chrome) SAU KHI deploy lên VPS.** Mỗi máy: một tên Anh, một tên Nhật, một tên khoa học, ở hồ sơ loài và ở mặt lật flashcard. Chưa kiểm: giọng và sự kiện của iOS/Android/Windows, công tắc im lặng của iPhone, độ đúng trọng âm tiếng Nhật.
- Sau khi xong giọng máy thì chuyển sang bốn tính năng còn lại của giai đoạn 3 (HS nhiều bước có "bẫy", tính giờ Đoán hình, combo điểm Ghép tên, hiệu ứng âm thanh). Câu brainstorm đang chờ: cái nào quan trọng nhất với người mới vào ngành, và vì sao.
- Hai lỗi nhỏ của giọng máy đang được sửa trên nhánh `fix/machine-voice-edge-cases` (trạng thái "Đang đọc" mắc kẹt khi máy không báo đọc xong; nút audio đã duyệt còn hiện "Đang phát" khi giọng máy chen vào).

## Kế hoạch deploy (27/11/2026)

Chủ dự án muốn **xong hết giai đoạn 3 rồi mới đưa lên VPS một lần**, không deploy riêng giọng máy. Khi tới lúc đó dùng `docs/DEPLOY_STUDIO_HOST.md` mục 3 (nếu có đổi API/migration) hoặc mục 6 (chỉ thay một ảnh web). Test điện thoại sau lần deploy đó. Hai lỗi nhỏ của giọng máy đã sửa và merge (`17b3d19`).

## Cập nhật 27/11/2026 (tối): phần 1 giai đoạn 3 (hiệu ứng âm thanh) xong trên nhánh `feat/sound-effects`

- Bốn âm (đúng, sai, trung tính, xong phiên) tạo bằng Web Audio, bật mặc định, âm lượng mặc định 25% (đỉnh 0,075), nút loa trên thanh màn học (công tắc và thanh âm lượng, nhớ theo máy). Không phát đè lên giọng máy hay bản thu. Không đổi điểm, lịch ôn hay API.
- Đã kiểm trong Chromium và WebKit thật (script tạm, không vào git): bộ âm thanh chạy, đánh giá thẻ phát đúng một âm, bảng chỉnh âm nằm trong màn 320 và 360 px, Escape đóng bảng ở cả hai.
- Chưa kiểm được: công tắc im lặng của iPhone, độ lớn thật trên loa điện thoại (âm "sai" 220 Hz có thể nhỏ), cú chạm đầu tiên là vuốt cuộn trên iPhone thật. Chủ dự án test cuối trên điện thoại sau khi deploy.
- Sau khi chủ dự án nghe thử âm thật (27/11/2026): các âm TẮT mặc định (cờ build `VITE_SOUND_EFFECTS=on` để bật; Docker `--build-arg VITE_SOUND_EFFECTS=on`), cải thiện sau nếu khách hàng cần.
- Phần còn lại của giai đoạn 3: 2 combo điểm Ghép tên, 3 tính giờ Đoán hình, 4 HS nhiều bước có "bẫy" (cần nội dung từ chủ dự án). Deploy một lần sau khi xong cả bốn phần.

## Cập nhật 27/11/2026 (đêm): phần 2 giai đoạn 3 (combo hiển thị) xong và đã merge vào `main`

- Combo chỉ hiển thị, không đổi điểm lưu: nhãn "Combo ×N" trên thanh màn học (từ ×2, đếm các câu chấm tự động đúng liên tiếp; bỏ qua và tự chấm không tính; sai thì nhãn tắt, không báo gì), nhãn ×2/×3 trên các cặp Ghép tên sau khi nộp, dòng "Combo cao nhất: ×N" ở màn tổng kết. Chủ dự án chọn phương án "như plan gốc" và sẽ tự test rồi sửa sau (có đề xuất thay thế: hiện "Bắt đầu lại" mờ khi combo đứt).
- Đã đo trong Chromium và WebKit thật ở 390/360/320 px: bề ngang tên không đổi khi có nhãn, không tràn ngang, vùng thông báo `role="status"` vẫn có trong cây trợ năng khi trống.
- Còn lại: 3 tính giờ Đoán hình, 4 HS nhiều bước có "bẫy" (cần nội dung từ chủ dự án). Deploy một lần sau khi xong cả bốn phần.

## Cập nhật 27/11/2026 (tối): phần 3 giai đoạn 3 (tính giờ Đoán hình) xong và đã merge vào `main`

- Tính giờ thật cho cả phiên Đoán hình: 15 giây nhân số câu, một đồng hồ chung, công tắc "Tính giờ" (mặc định bật, nhớ theo máy). Hết giờ: câu đang làm nộp lựa chọn hiện có (chưa chọn thì tính sai), các câu chưa làm tính sai ("Hết giờ"), rồi sang tổng kết có dòng nêu hết giờ. API nhận `{ timeout: true }` cho câu hình (không đổi DB, không migration). Server không ép giờ.
- Đồng hồ tạm dừng khi hiện kết quả từng câu và khi ảnh câu kế đang tải; "Tạm dừng" và tải lại trang giữ thời gian còn lại.
- Đã kiểm trong Chromium và WebKit thật: hết giờ khi mất mạng thì không đổi được lựa chọn, có nút "Thử lại", nối mạng lại thì nộp đủ và sang tổng kết với cùng khóa; thanh học ở 320 px không tràn, nút công tắc cao 44 px.
- API đã đổi (câu trả lời timeout): khi deploy phải đưa ảnh API lên trước web; không có migration.
- Còn lại: 4 HS nhiều bước có "bẫy" (cần nội dung từ chủ dự án). Deploy một lần sau khi xong phần 4.

## Cập nhật 30/11/2026: phần 4 giai đoạn 3 (HS nhiều bước có ghi chú "bẫy") xong và đã merge vào `main`

- Hồ sơ HS có thể có 1–3 bước dẫn (khóa dữ liệu `guideSteps`: `prompt`, `options`, `trap?`) rồi tới câu chọn mã. Nộp từng bước qua `POST /learning/sessions/:id/questions/:qid/steps/:n`; lựa chọn đầu của bước được khóa; ghi chú bẫy chỉ hiện sau khi nộp bước đó, trên đề không có gì. Cả hồ sơ đúng khi mọi bước và mã đều đúng; tiến độ, lịch ôn, combo vẫn coi là một câu. Hồ sơ không có bước chạy như cũ.
- Khóa `steps` cũ trong dữ liệu (đặc tả 18/11, dạng `question`/`explanation`, 26 hồ sơ nháp ở DB local) KHÔNG được đọc, tránh đụng nhau; muốn dùng nội dung cũ thì chuyển sang `guideSteps` (bỏ bước cuối vì đó là câu chọn mã).
- Studio có form thêm bước và ghi chú bẫy, khối duyệt hiện đủ từng bước. Nội dung mẫu nháp (chưa kiểm chứng, cần người rành biểu thuế): `docs/content/hs-trap-samples.md`.
- Đã kiểm trong Chromium và WebKit thật ở 320 px (dữ liệu tạm ở DB local, đã khôi phục nguyên trạng): không lộ bẫy trước khi nộp, tải lại giữa chừng giữ nguyên, tiêu điểm chuyển đúng, kết quả liệt kê bước và bẫy một lần, không tràn ngang.
- Deploy: API đổi (điểm gọi mới), không migration; đưa API lên trước web; chỉ duyệt hồ sơ có bước dẫn SAU khi web mới đã lên (bản web cũ không hiện được câu có bước).
- Còn lại của giai đoạn 3: không còn tính năng nào. Việc kế tiếp: deploy một lần lên VPS rồi chủ dự án test trên điện thoại.

## Cập nhật 30/11/2026 (tối): nút "Góp ý" và báo cáo gộp xong, đã merge vào `main`

- Học viên và khách thử có nút "Góp ý" (loại Lỗi/Nội dung sai/Ý kiến, tối đa 1000 ký tự; tự kèm trang, thiết bị và, khi đang làm bài, mục đang làm: server tự tra tên mục thật). Quản lý và admin đọc ở Studio, màn "Góp ý" (lọc Mới/Đã xem/Tất cả, đánh dấu Đã xem). Giới hạn 10 góp ý/giờ/phiên và 200/giờ toàn hệ thống.
- Màn "Báo cáo" ở Studio (quản lý, admin): dải số và bảng "Các mục hay sai nhất" (từ 3 lượt và 2 học viên, lượt làm đầu tiên ở phiên thường), 7/30/tất cả ngày, xuất CSV.
- Có MỘT migration cộng thêm (`202611300001_feedback`, bảng mới `Feedback`). Deploy theo `docs/DEPLOY_STUDIO_HOST.md` mục 7: backup → `migrate` → `api` → `web-learner`/`web-studio`. Mục 7 chưa được diễn tập trên VPS.
- Quyền riêng tư: dòng góp ý giữ đến khi admin xóa tay; xóa tài khoản học viên không xóa góp ý của họ (ghi trong README; chủ dự án quyết nếu muốn đổi).
- Đã kiểm trong Chromium và WebKit thật (320/360 px): gửi góp ý trong lúc làm bài, hộp thư hiện chữ thô an toàn, báo cáo cuộn trong khung, thanh 6 tab của admin vừa khít ở 320 px.
- Hoãn: hàng "Đã xem" chưa có nhãn riêng cho trình đọc màn hình, vài khoảng trống test, quy tắc `:has()` ở tiêu đề hẹp, hộp thoại chưa tạm dừng đồng hồ phiên.
