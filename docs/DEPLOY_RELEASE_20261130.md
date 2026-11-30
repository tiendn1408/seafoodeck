# Bản phát hành giai đoạn 3 (30/11/2026): ghi chú triển khai đầy đủ

Dành cho chủ dự án tự chạy trên VPS. Đây là bản tổng hợp; các lệnh chi tiết nằm ở [DEPLOY_STUDIO_HOST.md](DEPLOY_STUDIO_HOST.md) (mục 3.1, 3.2, 4 và **mục 7**). Bản đang chạy trên VPS là bản tách ba container ngày 26/11/2026 (tag `studio-web-tier-20261126-r1`). Mã trên `main` ở origin (kiểm bằng `git log -1`).

## 1. Bản này gồm gì

| Phần                 | Người học thấy gì                                                                                                  | Đụng tới                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| Giọng máy            | Nút nghe đọc tên bằng giọng của máy (nhãn "giọng máy, tham khảo")                                                  | web học viên                                    |
| Combo                | Nhãn "Combo ×N", nhãn ×2/×3 trên cặp Ghép tên, "Combo cao nhất" ở tổng kết; chỉ hiển thị, không đổi điểm           | web học viên                                    |
| Tính giờ Đoán hình   | Một đồng hồ cho cả phiên (15 giây × số câu), công tắc "Tính giờ" (mặc định bật); hết giờ thì câu chưa làm tính sai | web học viên **và API** (câu trả lời `timeout`) |
| HS nhiều bước có bẫy | Bước dẫn rồi mới tới chọn mã; ghi chú "Bẫy:" chỉ hiện sau khi nộp từng bước; Studio có form thêm bước              | web, Studio **và API** (đường nộp bước)         |
| Góp ý + báo cáo      | Nút "Góp ý" trong app; Studio có tab "Góp ý" (hộp thư) và "Báo cáo" (mục hay sai nhất, CSV)                        | web, Studio, API và **một migration**           |
| Backup hằng ngày     | Script cron có sẵn trong repo (`scripts/backup-pilot-daily.sh`)                                                    | chỉ VPS                                         |
| Hiệu ứng âm thanh    | **Tắt** (mã có sẵn, bật lại bằng cờ build `VITE_SOUND_EFFECTS=on`)                                                 | không bật                                       |

Không đổi: `edge` (Caddy), `compose.pilot.ghcr.yaml`, DNS, biến môi trường. Một migration cộng thêm: `202611300001_feedback` (bảng mới `Feedback`, không đổi bảng cũ).

**Ba ảnh đổi: API, `web-learner`, `web-studio`. Giữ nguyên `EDGE_IMAGE_REF` và container `edge`** (thay `edge` làm mất cổng 80/443). Không dùng mục 6 (một ảnh) cho bản này.

## 2. Trước khi bắt đầu (kiểm trên máy build)

- [ ] Ở thư mục repo: `git fetch origin && git checkout main && git pull --ff-only` và `git status` **sạch**. Hiện trên máy này có một thay đổi chưa commit ở `apps/web/src/learner/study/study.css` (CSS chip flashcard, có từ trước, không thuộc bản này). Docker build lấy cả file chưa commit, nên **hoặc** `git stash` trước khi build rồi `git stash pop` sau, **hoặc** build từ một bản clone sạch. Nếu muốn giữ thay đổi đó, hãy commit nó thành một việc riêng rồi build lại.
- [ ] Chạy một lần: `npm test`, `npm run lint`, `npm run build`, `npm run check:bundle` đều qua (lúc merge: web 618, studio 172, API 521, scripts 71).
- [ ] Chọn tag mới, ví dụ `phase3-20261130-r1` (không ghi đè tag đã bàn giao).
- [ ] Chọn lúc ít người dùng (backup dừng API vài chục giây; web/API thay từng ảnh, vài giây gián đoạn mỗi host).

## 3. Các bước

**Máy build** (theo mục 3.1 của DEPLOY_STUDIO_HOST.md; `<TAG>` là tag đã chọn):

    docker build --platform linux/amd64 --build-arg RELEASE_TAG=<TAG> -f apps/api/Dockerfile -t seafoodeck-api:<TAG> .
    docker build --platform linux/amd64 --build-arg RELEASE_TAG=<TAG> --target edge -t seafoodeck-edge:<TAG> .
    docker build --platform linux/amd64 --build-arg RELEASE_TAG=<TAG> --target web-learner -t seafoodeck-web-learner:<TAG> .
    docker build --platform linux/amd64 --build-arg RELEASE_TAG=<TAG> --target web-studio -t seafoodeck-web-studio:<TAG> .
    echo "$GHCR_TOKEN" | docker login ghcr.io -u tiendn1408 --password-stdin
    sh scripts/publish-pilot.sh <TAG>     # in digest; từ chối ảnh không phải amd64

Kiểm digest trên registry trùng digest đã in và là `amd64/linux` (vòng `for n in api edge web-learner web-studio` ở mục 3.1). Bản này chỉ dùng digest của **api, web-learner, web-studio**.

**VPS** (alias `dc` và `P` như mục 3.2 và 3.6; chủ dự án tự chạy từng lệnh):

1. **Sao lưu trước** (dừng API vài chục giây):

        sudo env PILOT_COMPOSE_FILE=deploy/compose.pilot.ghcr.yaml sh scripts/backup-pilot.sh _backups/before-phase3-20261130
        ls -la _backups/before-phase3-20261130      # phải thấy db.sql, objects.json, images.txt

2. Kéo mã (để có script backup hằng ngày và tài liệu) và ghi lại dòng ảnh đang chạy:

        git pull --ff-only origin main
        sudo grep -E '^(API|LEARNER|STUDIO)_IMAGE_REF=' .local/pilot.env     # LƯU lại để quay về

3. Đổi ba dòng ảnh sang digest mới (không in cả file env):

        sudo -e .local/pilot.env      # chỉ sửa API_IMAGE_REF, LEARNER_IMAGE_REF, STUDIO_IMAGE_REF
        dc config --quiet && echo compose-ok
        dc config --images

4. Thứ tự bắt buộc **migrate → api → web** (mọi lệnh đều `--no-deps`):

        dc pull
        dc run --rm --no-deps migrate        # mong đợi: áp dụng 202611300001_feedback, không lỗi. DỪNG nếu lỗi.
        dc up -d --no-deps api
        dc ps                                # api healthy
        dc up -d --no-deps web-learner web-studio
        dc ps                                # cả hai healthy; edge KHÔNG bị khởi động lại

5. Kiểm sau deploy: các lệnh chỉ-đọc ở mục 4 của DEPLOY_STUDIO_HOST.md (hai host trả 200, `/api/v1/admin` ở host học viên trả 404, cổng chỉ ở `edge`) cộng thêm:
   - Host Studio, đăng nhập admin: thấy các tab **Góp ý** và **Báo cáo** và mở được.
   - Host học viên, đăng nhập một học viên: thấy nút **Góp ý** ở đầu trang.

## 4. Việc của anh ngay sau deploy

- [ ] **Backup tự động** (một lần): chạy thử `sudo env PILOT_COMPOSE_FILE=deploy/compose.pilot.ghcr.yaml sh scripts/backup-pilot-daily.sh`, rồi đặt cron theo [DEPLOY_PILOT.md](DEPLOY_PILOT.md) mục "Backup tự động hằng ngày". Bản backup nằm cùng ổ đĩa VPS: chống mất VPS cần đặt `BACKUP_OFFSITE_CMD` (chép sang máy khác).
- [ ] **Tạo tài khoản "An"** ở màn Người dùng của Studio (anh đặt mật khẩu, không gửi vào chat).
- [ ] **`ALLOW_INTERNAL_DEMO`** đang bật: giữ khi còn demo; tắt trước khi cho người ngoài dùng.
- [ ] **Duyệt hồ sơ HS có bước dẫn chỉ SAU khi web học viên mới đã chạy** (web cũ không hiện được câu có bước). Nội dung bẫy thật cần người rành biểu thuế; file `docs/content/hs-trap-samples.md` chỉ là nháp chưa kiểm chứng.
- [ ] Ghi lại tag và ba digest mới vào nơi anh lưu bản bàn giao (để quay lại lần sau).

## 5. Danh sách test trên điện thoại (iPhone Safari, Android Chrome)

Mình mới kiểm bằng Chromium và WebKit trên máy Mac; điện thoại thật chưa ai kiểm.

- [ ] **Giọng máy:** nghe tên Anh, Nhật, khoa học; có tiếng không; có bị cắt giữa chừng; nhấn hai nút liên tiếp.
- [ ] **Đoán hình có tính giờ:** đồng hồ chạy, đổi tab/khóa máy rồi quay lại (đồng hồ giữ đúng), hết giờ sang tổng kết có dòng "Hết giờ", tắt công tắc "Tính giờ".
- [ ] **Combo:** trả lời đúng liên tiếp ở nhiều câu (nhãn "Combo ×N"), Ghép tên (×2, ×3).
- [ ] **HS nhiều bước:** nộp từng bước, bẫy chỉ hiện sau khi nộp, tải lại giữa chừng không mất bước, câu cuối chọn mã.
- [ ] **Nút "Góp ý":** mở, gõ tiếng Việt có dấu (Telex/VNI), bàn phím ảo không che nút Gửi, gửi được; góp ý hiện ở tab Góp ý của Studio kèm tên mục.
- [ ] **Studio trên điện thoại:** thanh tab dưới của admin (6 mục) bấm được, màn Báo cáo cuộn bảng trong khung.
- [ ] Màn hình hẹp (iPhone SE/mini) và chế độ tối.

## 6. Quay lại nếu cần

- Trả `API_IMAGE_REF`, `LEARNER_IMAGE_REF`, `STUDIO_IMAGE_REF` về dòng đã lưu ở bước 2, rồi `dc up -d --no-deps api` và `dc up -d --no-deps web-learner web-studio`. Ảnh API cũ chạy bình thường trên schema mới (không bao giờ đụng bảng `Feedback`); không cần gỡ migration. Không chạy `migrate` bằng ảnh cũ.
- Gỡ hẳn bảng (mất mọi góp ý đã nhận) chỉ khi cần: `DROP TABLE "Feedback";` và `DELETE FROM "_prisma_migrations" WHERE migration_name = '202611300001_feedback';`. Diễn tập trên bản sao DB trước.
- Nếu hỏng dữ liệu: khôi phục từ `_backups/before-phase3-20261130` theo "Backup và phục hồi" ở DEPLOY_PILOT.md.

## 7. Nếu làm sai thứ tự (không nguy hiểm, không mất dữ liệu)

- API mới chạy trước khi migrate: chỉ `POST /feedback` và hộp thư góp ý trả 500; mọi thứ khác chạy. Chạy `dc run --rm --no-deps migrate` là hết.
- Web mới lên trước API mới: nút "Góp ý" báo không gửi được, tab Góp ý/Báo cáo ở Studio báo lỗi tải, câu HS có bước và hết giờ Đoán hình có thể lỗi cho đến khi API mới lên. Đưa API mới lên là hết.

## 8. Biết trước (nói thẳng)

- **Nội dung còn mỏng cho khách dùng một tuần:** Đoán hình chỉ có vài ảnh nhận diện đã duyệt (phiên 3 câu sẽ lặp nhanh); HS cần thêm hồ sơ đã duyệt; cổng public chỉ mở khi nội dung đã duyệt.
- Hiệu ứng âm thanh đang tắt; bật lại phải build lại ảnh học viên với `--build-arg VITE_SOUND_EFFECTS=on`.
- Không có nhắc học (thông báo đẩy), không có trả lời góp ý trong app.
- Báo cáo "mục hay sai nhất" chỉ tính lượt làm đầu tiên ở phiên thường, từ 3 lượt và 2 học viên; khách thử bằng mã mời không có nhật ký nên không vào báo cáo (góp ý của họ vẫn nhận).
- Xóa tài khoản học viên không xóa góp ý của họ; các dòng góp ý giữ cho đến khi admin xóa tay (xem README).
- Mục 7 của DEPLOY_STUDIO_HOST.md và bước migration chưa được diễn tập trên VPS.
- Hộp thoại "Góp ý" chưa tạm dừng đồng hồ của phiên có tính giờ (khách gõ góp ý lúc đang tính giờ có thể hết giờ).
