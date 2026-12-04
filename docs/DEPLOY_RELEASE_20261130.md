# Bản phát hành giai đoạn 3 (30/11/2026, cập nhật 03/12/2026): ghi chú triển khai đầy đủ

Dành cho chủ dự án tự chạy trên VPS. Đây là bản tổng hợp; các lệnh chi tiết nằm ở [DEPLOY_STUDIO_HOST.md](DEPLOY_STUDIO_HOST.md) (mục 3.1, 3.2, 4, **mục 7** và **mục 8**). Cập nhật 03/12/2026 gộp thêm đồng hồ theo server, nhật ký phiên và gia cố (thiết kế: `docs/superpowers/specs/2026-12-03-server-clock-and-hardening-design.md`) vào cùng lần triển khai; bản cập nhật này gộp thêm gia cố đợt 2 và nhật ký lỗi trình duyệt (thiết kế: `docs/superpowers/specs/2026-12-04-hardening-2-design.md`), rồi thang ôn dài đến 60 ngày và chế độ Dễ nhầm (thiết kế: `docs/superpowers/specs/2026-12-04-review-ladder-lookalike-design.md`; xem các mục "Thang ôn mới" và "Chế độ Dễ nhầm"). Phiên bản đang chạy, cấu hình và kết quả kiểm tra trên VPS được ghi trong [trạng thái triển khai](DEPLOYMENT_STATUS.md).

## 1. Bản này gồm gì

| Phần                                      | Người học thấy gì                                                                                                                                                                                                                                                                                                                                                                                                                                          | Đụng tới                                          |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Giọng máy                                 | Nút nghe đọc tên bằng giọng của máy (nhãn "giọng máy, tham khảo")                                                                                                                                                                                                                                                                                                                                                                                          | web học viên                                      |
| Combo                                     | Nhãn "Combo ×N", nhãn ×2/×3 trên cặp Ghép tên, "Combo cao nhất" ở tổng kết; chỉ hiển thị, không đổi điểm                                                                                                                                                                                                                                                                                                                                                   | web học viên                                      |
| Tính giờ Đoán hình                        | Một đồng hồ cho cả phiên (15 giây × số câu), công tắc "Tính giờ" (mặc định bật); hết giờ thì câu chưa làm tính sai                                                                                                                                                                                                                                                                                                                                         | web học viên **và API** (câu trả lời `timeout`)   |
| Đồng hồ theo server                       | Đồng hồ Đoán hình do server giữ: vẫn chạy khi khóa máy/đổi tab; nộp quá giờ thì server tự chấm hết giờ; câu hết giờ không vào lịch ôn và báo cáo                                                                                                                                                                                                                                                                                                           | web học viên, API và **migration thứ hai**        |
| Phiên gần đây                             | Studio, chi tiết học viên (manager/admin): 20 phiên gần nhất với bắt đầu, hoạt động cuối, kết thúc, trạng thái (Hoàn thành, Hết giờ, Đang học, Bỏ dở), thiết bị                                                                                                                                                                                                                                                                                            | Studio, API (bảng `SessionLog`)                   |
| Đăng nhập trượt                           | Đang dùng thì phiên đăng nhập tự gia hạn (tối đa 7 ngày kể từ lúc đăng nhập)                                                                                                                                                                                                                                                                                                                                                                               | API                                               |
| Header bảo mật                            | Không thấy gì khác (nếu CSP đúng): CSP, HSTS, giới hạn body 2 MB (trừ tải media và nhập CSV ở Studio)                                                                                                                                                                                                                                                                                                                                                      | **`edge`** (ảnh mới) và `compose.pilot.ghcr.yaml` |
| HS nhiều bước có bẫy                      | Bước dẫn rồi mới tới chọn mã; ghi chú "Bẫy:" chỉ hiện sau khi nộp từng bước; Studio có form thêm bước                                                                                                                                                                                                                                                                                                                                                      | web, Studio **và API** (đường nộp bước)           |
| Góp ý + báo cáo                           | Nút "Góp ý" trong app; Studio có tab "Góp ý" (hộp thư) và "Báo cáo" (mục hay sai nhất, CSV)                                                                                                                                                                                                                                                                                                                                                                | web, Studio, API và **một migration**             |
| Backup hằng ngày                          | Script cron có sẵn trong repo (`scripts/backup-pilot-daily.sh`); dòng cron theo giờ Việt Nam; chạy hai lần cùng phút không xóa bản đầu                                                                                                                                                                                                                                                                                                                     | chỉ VPS                                           |
| Hiệu ứng âm thanh                         | **Tắt** (mã có sẵn, bật lại bằng cờ build `VITE_SOUND_EFFECTS=on`)                                                                                                                                                                                                                                                                                                                                                                                         | không bật                                         |
| Ẩn ảnh nhận diện (tùy chọn, mặc định TẮT) | Biến `HIDE_IDENTIFICATION_MEDIA=on` làm thư viện không hiện ảnh dùng cho câu Đoán hình (vai trò `identification`) và `GET /media/:id/url` trả 404 cho chúng, nên không tra được đáp án. Học viên, khách thử và manager bị ẩn; editor, reviewer, publisher, admin vẫn thấy. Mặc định TẮT: hành vi như cũ. Chỉ bật khi mọi loài dùng trong Đoán hình đã có ảnh hồ sơ (`profile`) riêng đã duyệt, nếu không học viên thấy ảnh bìa giữ chỗ và thư viện mất ảnh | API                                               |
| Mật khẩu băm mạnh hơn                     | Không thấy gì. Mật khẩu băm bằng scrypt mạnh hơn; người đăng nhập bằng mật khẩu cũ được băm lại ngầm ở lần đăng nhập đúng đầu tiên (xem "Mật khẩu và quay lại" bên dưới)                                                                                                                                                                                                                                                                                   | API                                               |
| Khóa đăng nhập                            | Kẻ lạ không còn khóa được tài khoản thật bằng cách gõ sai: 10 lần sai / 10 phút cho mỗi cặp (IP, tên đăng nhập), 100 lần sai / 10 phút cho riêng một tên, 20 lần / 10 phút cho mỗi IP; IP đã đăng nhập đúng với tên đó trong 24 giờ qua không bị khóa theo tên. Bộ đếm nằm trong bộ nhớ API (khởi động lại là xóa)                                                                                                                                         | API                                               |
| Nhật ký lỗi trình duyệt                   | Web học viên (chỉ học viên có tài khoản) gửi lỗi chưa bắt và lỗi khi bắt đầu phiên, nộp câu, nộp bước HS (chỉ mã trạng thái và đường dẫn). Studio, chi tiết học viên: bảng Phiên gần đây có cột **Lỗi**, thêm mục **Lỗi trình duyệt gần đây** (20 dòng) ngay dưới                                                                                                                                                                                          | web, Studio, API và **migration thứ ba**          |
| Đồng hồ chặt hơn                          | Phiên có tính giờ: câu nộp mà chưa báo "đã hiện" bị tính giờ từ lúc nộp câu trước (hoặc lúc bắt đầu phiên) tới lúc nộp, nên một trình duyệt không báo "đã hiện" không còn được thêm giờ (trình duyệt bị sửa cố tình báo "đã hiện" ngay trước khi nộp vẫn có thể được ít giờ hơn thực tế: chống gian lận ở mức khách thường, không phải mức kỹ thuật)                                                                                                       | API                                               |
| Dọn dữ liệu cũ                            | Mỗi giờ API xóa lỗi trình duyệt cũ hơn 90 ngày và dòng Phiên gần đây cũ hơn 180 ngày (tối đa 5000 dòng mỗi bảng mỗi lần); không đụng lịch sử trả lời và lịch ôn                                                                                                                                                                                                                                                                                            | API                                               |
| Lỗi nhỏ                                   | Báo cáo lớp "7 ngày"/"30 ngày" tính theo ngày lịch Việt Nam; web học viên chạy được trên iOS Safari cũ (trước 15.4)                                                                                                                                                                                                                                                                                                                                        | web, API                                          |

Không đổi: DNS, biến bắt buộc trong `.local/pilot.env` (ngoài bốn dòng ảnh; các biến tùy chọn mới ở dưới đều có mặc định). Đổi `deploy/compose.pilot.ghcr.yaml`: `edge` nhận thêm `S3_PUBLIC_ENDPOINT` (có sẵn trong env, không có hoặc để trống thì lấy `PUBLIC_ORIGIN`) cho CSP của Studio; `git pull` ở bước 2 mang nó về. Ba migration cộng thêm, chỉ thêm, không xóa hay đổi dữ liệu cũ:

- `202611300001_feedback`: bảng mới `Feedback`.
- `202612030001_session_clock`: cột `Question.shownAt`, `GameSession.timeBudgetMs`, `AuthSession.createdAt` (mặc định giờ chạy migration) và bảng mới `SessionLog`.
- `202612040001_client_events_indexes`: bảng mới `ClientEvent` (nhật ký lỗi trình duyệt, xóa theo người dùng) và hai chỉ mục mới `GameSession_actorId_idx`, `AuthSession_userId_idx`. Không có migration nào cho mật khẩu: băm lại xảy ra lúc đăng nhập.
- `202612050001_email_codes`: bảng mới `EmailCode` (mã 6 số đã băm cho đăng ký/đặt lại mật khẩu bằng email, không lưu mật khẩu). Chỉ thêm bảng; tính năng tắt cho đến khi anh đặt `SELF_SIGNUP=on` và cấu hình Resend (xem DEPLOY_PILOT.md). Biến mới: `SELF_SIGNUP`, `RESEND_API_KEY`, `MAIL_FROM`, `SIGNUP_DAILY_CAP`, tùy chọn `EMAIL_CODE_SECRET`; không đặt `MAIL_TRANSPORT=capture` trên VPS.

Biến tùy chọn mới (API đọc từ `.local/pilot.env`; không đặt thì dùng mặc định):

| Biến                          | Mặc định | Ý nghĩa                                                                                                                            |
| ----------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `PASSWORD_REHASH`             | bật      | `off`: không băm lại mật khẩu cũ khi đăng nhập (giữ đường quay lại API cũ, xem dưới)                                               |
| `HIDE_IDENTIFICATION_MEDIA`   | tắt      | `on` hoặc `true`: ẩn ảnh `identification` khỏi học viên (xem bảng đầu); chỉ bật khi mọi loài Đoán hình có ảnh hồ sơ riêng đã duyệt |
| `CLIENT_EVENT_RETENTION_DAYS` | `90`     | Giữ lỗi trình duyệt bao nhiêu ngày (tính theo lúc ghi)                                                                             |
| `SESSION_LOG_RETENTION_DAYS`  | `180`    | Giữ dòng Phiên gần đây bao nhiêu ngày (tính theo hoạt động cuối của phiên)                                                         |
| `SESSION_CLEANUP`             | bật      | `off`: tắt cả việc dọn mỗi giờ (phiên hết hạn và dữ liệu cũ); khi đó chạy tay `node dist/maintenance.js` trong ảnh API là đủ       |

Hai biến số ngày nhận số nguyên từ 1 trở lên; giá trị trống, sai hoặc nhỏ hơn 1 thì dùng mặc định. Lần dọn đầu chạy một giờ sau khi API khởi động; mỗi lần xóa tối đa 5000 dòng mỗi bảng (tồn nhiều thì dọn dần qua các giờ sau). Chỉ hai bảng `ClientEvent` và `SessionLog` bị xóa theo tuổi; lịch sử trả lời (`LearningAttempt`) và lịch ôn (`ReviewProgress`) không bao giờ bị xóa. Trên VPS hiện tại cả hai bảng đều mới, nên vài tháng đầu không có gì bị xóa.

**Mật khẩu và quay lại.** Ai đăng nhập trên API mới sẽ được băm lại mật khẩu sang dạng mới, và ảnh API cũ **không đọc được** dạng này: nếu sau đó quay về API cũ, người đó không đăng nhập được cho tới khi admin đặt lại mật khẩu (kể cả chính admin; khi ấy phải chạy `bootstrap` với một `ADMIN_USERNAME` mới). Muốn giữ đường quay lại an toàn trong những ngày đầu, thêm dòng `PASSWORD_REHASH=off` vào `.local/pilot.env` **trước** khi deploy (bước 3), rồi khi đã chắc không quay lại thì xóa dòng đó và khởi động lại API (`dc up -d --no-deps --force-recreate api`). Lưu ý: mật khẩu đặt mới, đổi hoặc admin đặt lại trên API mới luôn ở dạng mới, kể cả khi đã tắt băm lại. Chi tiết: [DEPLOY_PILOT.md](DEPLOY_PILOT.md) mục "Mật khẩu và tài khoản quản trị (gia cố đợt 2)".

**Bốn ảnh đổi: API, `web-learner`, `web-studio` và `edge`.** Cấu hình Caddy (CSP, HSTS, giới hạn body) nằm **trong ảnh** `edge` (`Dockerfile` chép `deploy/edge/Caddyfile` vào ảnh), nên `EDGE_IMAGE_REF` **phải** đổi sang digest mới thì header mới có hiệu lực. Thay `edge` làm cả hai host ngừng vài giây (cổng 80/443 nằm ở `edge`): làm sau cùng, bằng `--force-recreate`, theo [DEPLOY_STUDIO_HOST.md](DEPLOY_STUDIO_HOST.md) mục 8. Không dùng mục 6 (một ảnh) cho bản này.

### Thang ôn mới: 1, 3, 7, 14, 30, 60 ngày

Thang ôn dài thêm hai mốc: bậc 4 là 30 ngày, bậc 5 là 60 ngày (trước đây dừng ở bậc 3, 14 ngày). Không migration, không đổi bảng `ReviewProgress`. Mục đang ở bậc 3 sẽ lên mốc 30 ngày ở lần ôn đúng kế tiếp (đến hạn, phiên mới, trả lời đúng ngay lần đầu); trả lời sai vẫn về bậc 0, hạn 1 ngày. Mức nhớ hiển thị và huy hiệu "mốc 7 ngày" không đổi. Triển khai API trước, web sau (web mới với API cũ chỉ hiển thị mức nhớ, mốc 30/60 ngày chỉ có khi API mới chạy).

**Quay lại API/web cũ sau khi đã có hàng bậc 4-5:** API cũ vẫn chạy bình thường, không báo lỗi: nó không bao giờ tra bảng ngày ở bậc 4-5. Trả lời sai thì về bậc 0; trả lời đúng đến hạn thì `min(bậc + 1, 3)` nên mục bị hạ lặng lẽ về bậc 3 (hạn 14 ngày); trả lời đúng khác thì giữ nguyên bậc và hạn cũ; đổi phiên bản nội dung thì về bậc 0; `effectiveDueAt` cũ đã kẹp bậc. Hệ quả thật chỉ là bị hạ bậc lặng lẽ và Tiến độ cũ có thể hiện mức 4. Web cũ không bị ảnh hưởng: `validState`/`loadState` trong `apps/web/src/domain/storage.ts` chỉ được test dùng, không có mã chạy thật nào gọi, nên không có bộ nhớ đệm nào bị bỏ. Hạ bậc trước khi quay lại là tùy chọn (chỉ để số liệu bậc nhất quán): `UPDATE "ReviewProgress" SET stage = 3 WHERE stage > 3;`

### Chế độ Dễ nhầm (`lookalike`)

Chế độ học mới, câu hỏi dạng Đoán hình (nhìn ảnh, chọn tên Việt) nhưng **ba đáp án đều là họ hàng dễ nhầm** với loài trong ảnh. Không migration. Có đồng hồ và công tắc "Tính giờ" giống Đoán hình (15 giây × số câu, server giữ giờ); chế độ Ôn tập không đổi; Phiên gần đây và Tiến độ hiện nhãn "Dễ nhầm". Triển khai **API trước, web sau**: nút Dễ nhầm trên web mới báo lỗi (API cũ trả 400 vì chưa biết chế độ này). Câu trả lời sai trong Dễ nhầm tính vào kỹ năng `image` (báo cáo "mục hay sai nhất" và tiến độ ôn của kỹ năng hình), theo chủ ý.

- **Cách chọn họ hàng (theo thứ tự):** (1) danh sách chọn tay `confusableWith` (mảng `externalId` trong dữ liệu bản duyệt của loài, có tính đối xứng: A ghi B thì B cũng coi A là họ hàng); (2) **nếu danh sách đó cho ra ít hơn 2 họ hàng trong bản phát hành (kể cả không có ai) thì bổ sung bằng cùng họ (`family`)**, các mục chọn tay đứng trước, không trùng; (3) nếu loài chưa có họ, bổ sung bằng cùng chi (từ chữ đầu của tên khoa học), chỉ trong các loài cũng chưa có họ. Nếu danh sách chọn tay cho từ 2 họ hàng trở lên thì chỉ dùng danh sách đó. Một cặp chọn tay duy nhất (A ghi B) vì thế vẫn đủ điều kiện cho cả hai loài khi có thêm họ hàng cùng họ. Không bao giờ độn loài ngẫu nhiên. Họ hàng trùng tên Việt (hoặc trùng tên với chính loài đó) bị bỏ.
- **Điều kiện để một loài thành câu hỏi:** có ảnh nhận diện đã duyệt dùng được và ít nhất 2 họ hàng có tên Việt khác nhau. Mỗi câu 3 đáp án (loài đó + 2 họ hàng, không độn tên ngẫu nhiên). Loài không đủ họ hàng bị bỏ qua; nếu cả bộ có dưới 3 câu thì API trả lỗi "Chưa đủ 3 loài có ảnh nhận diện và họ hàng để luyện Dễ nhầm. Có thể học Đoán hình."
- **`confusableWith` đi theo luồng duyệt bình thường:** nằm trong dữ liệu bản duyệt nên phải qua duyệt và xuất bản như mọi sửa đổi nội dung mới có hiệu lực.
- **Cách nhập `confusableWith`:** qua nhập JSON hoặc API sửa loài, thêm khóa vào dữ liệu loài, ví dụ `"confusableWith": ["EXT-ID-1", "EXT-ID-2"]` (tối đa 10 `externalId`, mỗi mã tối đa 80 ký tự, không trùng nhau, không chứa chính `externalId` của loài). Quan hệ có tính đối xứng nên chỉ cần ghi ở một phía. Sau khi nhập vẫn phải duyệt và xuất bản. **Chưa có giao diện sửa trong Studio và chưa có cột CSV** (CSV giữ nguyên tiêu đề cố định). Nếu không nhập, chế độ chạy theo họ (`family`) và chi.

## 2. Trước khi bắt đầu (kiểm trên máy build)

- [ ] Ở thư mục repo: `git fetch origin && git checkout main && git pull --ff-only` và `git status` **sạch**. Hiện trên máy này có một thay đổi chưa commit ở `apps/web/src/learner/study/study.css` (CSS chip flashcard, có từ trước, không thuộc bản này). Docker build lấy cả file chưa commit, nên **hoặc** `git stash` trước khi build rồi `git stash pop` sau, **hoặc** build từ một bản clone sạch. Nếu muốn giữ thay đổi đó, hãy commit nó thành một việc riêng rồi build lại.
- [ ] Chạy một lần: `npm test`, `npm run lint`, `npm run build`, `npm run check:bundle` đều qua (ghi số test lúc build cùng tag).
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

Kiểm digest trên registry trùng digest đã in và là `amd64/linux` (vòng `for n in api edge web-learner web-studio` ở mục 3.1). Bản này dùng cả bốn digest: **api, edge, web-learner, web-studio**.

**VPS** (alias `dc` và `P` như mục 3.2 và 3.6; chủ dự án tự chạy từng lệnh):

1. **Sao lưu trước** (dừng API vài chục giây):

        sudo env PILOT_COMPOSE_FILE=deploy/compose.pilot.ghcr.yaml sh scripts/backup-pilot.sh _backups/before-phase3-20261130
        ls -la _backups/before-phase3-20261130      # phải thấy db.sql, objects.json, images.txt

2. Kéo mã (script backup, compose mới cho `edge`, tài liệu) và ghi lại dòng ảnh đang chạy:

        git pull --ff-only origin main
        sudo grep -E '^(API|EDGE|LEARNER|STUDIO)_IMAGE_REF=' .local/pilot.env     # LƯU lại để quay về

3. Đổi bốn dòng ảnh sang digest mới (không in cả file env):

        sudo -e .local/pilot.env      # chỉ sửa API_IMAGE_REF, EDGE_IMAGE_REF, LEARNER_IMAGE_REF, STUDIO_IMAGE_REF
                                      # (tùy chọn) thêm dòng PASSWORD_REHASH=off để giữ đường quay lại API cũ
        dc config --quiet && echo compose-ok
        dc config --images

4. Thứ tự bắt buộc **migrate → api → web** (`web-learner`, `web-studio`, rồi `edge` sau cùng; mọi lệnh đều `--no-deps`):

        dc pull
        dc run --rm --no-deps migrate        # mong đợi: áp dụng 202611300001_feedback, 202612030001_session_clock, 202612040001_client_events_indexes, 202612050001_email_codes (bỏ qua cái đã có), không lỗi. DỪNG nếu lỗi.
        dc up -d --no-deps api
        dc ps                                # api healthy
        dc up -d --no-deps web-learner web-studio
        dc ps                                # cả hai healthy; edge chưa bị khởi động lại
        dc up -d --no-deps --force-recreate edge     # vài giây ngừng cả hai host
        dc ps                                # edge healthy VÀ cột PORTS của edge có 80/443

5. Kiểm sau deploy: các lệnh chỉ-đọc ở mục 4 của DEPLOY_STUDIO_HOST.md (hai host trả 200, `/api/v1/admin` ở host học viên trả 404, cổng chỉ ở `edge`), hai lệnh `curl -sI` ở mục 8 (thấy `content-security-policy` và `strict-transport-security: max-age=31536000` ở cả hai host) cộng thêm:
   - Host Studio, đăng nhập admin: thấy các tab **Góp ý** và **Báo cáo** và mở được; mở chi tiết một học viên: có bảng **Phiên gần đây** (học viên chưa học thì "Chưa có phiên nào.") với cột **Lỗi**, và ngay dưới là mục **Lỗi trình duyệt gần đây** (chưa có thì "Chưa ghi nhận lỗi trình duyệt nào.").
   - Đăng nhập admin thành công lần đầu trên API mới là lúc mật khẩu được băm lại (nếu không đặt `PASSWORD_REHASH=off`): đăng xuất rồi đăng nhập lại một lần nữa phải vẫn được.
   - Host học viên, đăng nhập một học viên: thấy nút **Góp ý** ở đầu trang; chơi một phiên Đoán hình có tính giờ rồi xem phiên đó hiện ở Studio.
   - **CSP và HSTS phải được xem lần đầu trên trình duyệt thật** ở cả hai host (máy tính và điện thoại): ảnh và tiếng ở Đoán hình, ảnh/media xem trước và tải ảnh lên ở Studio, DevTools Console không có dòng `Refused to load` / `Content-Security-Policy`. Chặn nhầm thì quay lại theo mục 6 (bỏ hai dòng header rồi `caddy reload`).

## 4. Việc của anh ngay sau deploy

- [ ] **Backup tự động** (một lần): chạy thử `sudo env PILOT_COMPOSE_FILE=deploy/compose.pilot.ghcr.yaml sh scripts/backup-pilot-daily.sh`, rồi đặt cron theo [DEPLOY_PILOT.md](DEPLOY_PILOT.md) mục "Backup tự động hằng ngày", có dòng `CRON_TZ` ở trên:

        CRON_TZ=Asia/Ho_Chi_Minh
        15 3 * * * cd /home/USER/seafood-deck && PILOT_COMPOSE_FILE=deploy/compose.pilot.ghcr.yaml sh scripts/backup-pilot-daily.sh >> _backups/daily.log 2>&1

  Kiểm `date` trên VPS (thường là UTC) và kiểm cron có dùng `CRON_TZ` hay không theo DEPLOY_PILOT.md (cron mặc định của Ubuntu có thể bỏ qua nó; khi đó bỏ dòng `CRON_TZ` và dùng `15 20` nếu VPS chạy UTC). Bản backup nằm cùng ổ đĩa VPS: chống mất VPS cần đặt `BACKUP_OFFSITE_CMD` (chép sang máy khác).

- [ ] **Tạo tài khoản "An"** ở màn Người dùng của Studio (anh đặt mật khẩu, không gửi vào chat).
- [ ] **Đổi tên admin `owner`** (tên dễ đoán; cài mới đã dùng tên ngẫu nhiên `admin-xxxxxx`, VPS hiện có vẫn giữ `owner`). Theo [DEPLOY_PILOT.md](DEPLOY_PILOT.md) mục "Mật khẩu và tài khoản quản trị (gia cố đợt 2)":
  1. Đăng nhập Studio bằng `owner`, vào Người dùng, tạo tài khoản vai trò `admin` với tên khó đoán (ví dụ `admin-` + 6 ký tự ngẫu nhiên) và mật khẩu mạnh (ít nhất 16 ký tự).
  2. Đăng xuất, đăng nhập Studio bằng tài khoản mới, mở được trang Người dùng.
  3. Bằng tài khoản mới, ở dòng `owner` bấm "Khóa" rồi "Khóa tài khoản" (phiên của `owner` bị đăng xuất ngay).
  4. Sửa `ADMIN_USERNAME` và `ADMIN_PASSWORD` trong `.local/pilot.env` cho khớp tài khoản mới (script smoke/kiểm tra đọc hai biến này; `bootstrap` không ghi đè tài khoản đã có). Chưa xóa `owner` nếu còn cần đối chiếu nhật ký.
- [ ] **`PASSWORD_REHASH=off`** (nếu đã đặt ở bước 3): khi đã chắc không quay về API cũ, xóa dòng đó và `dc up -d --no-deps --force-recreate api`.
- [ ] **`ALLOW_INTERNAL_DEMO`** đang bật: giữ khi còn demo; tắt trước khi cho người ngoài dùng.
- [ ] **Duyệt hồ sơ HS có bước dẫn chỉ SAU khi web học viên mới đã chạy** (web cũ không hiện được câu có bước). Nội dung bẫy thật cần người rành biểu thuế; file `docs/content/hs-trap-samples.md` chỉ là nháp chưa kiểm chứng.
- [ ] Ghi lại tag và bốn digest mới (api, web-learner, web-studio, edge) vào nơi anh lưu bản bàn giao (để quay lại lần sau).

## 5. Danh sách test trên điện thoại (iPhone Safari, Android Chrome)

Mình mới kiểm bằng Chromium và WebKit trên máy Mac; điện thoại thật chưa ai kiểm.

- [ ] **Giọng máy:** nghe tên Anh, Nhật, khoa học; có tiếng không; có bị cắt giữa chừng; nhấn hai nút liên tiếp.
- [ ] **Đoán hình có tính giờ:** đồng hồ chạy; khóa máy hoặc đổi tab khoảng 20 giây rồi quay lại: **đồng hồ vẫn chạy khi khóa máy** (đã trừ đúng khoảng đó, không đứng lại); tải lại trang giữa phiên thì đồng hồ lấy lại giờ còn lại từ server; hết giờ sang tổng kết có dòng "Hết giờ"; tắt công tắc "Tính giờ".
- [ ] **Dễ nhầm:** ba đáp án đều cùng họ; sau khi chọn sai hiện ghi chú nhận diện; hẹn giờ như Đoán hình. Nếu báo "Chưa đủ 3 loài..." thì ghi lại (xem Biết trước).
- [ ] **Combo:** trả lời đúng liên tiếp ở nhiều câu (nhãn "Combo ×N"), Ghép tên (×2, ×3).
- [ ] **HS nhiều bước:** nộp từng bước, bẫy chỉ hiện sau khi nộp, tải lại giữa chừng không mất bước, câu cuối chọn mã.
- [ ] **Nút "Góp ý":** mở, gõ tiếng Việt có dấu (Telex/VNI), bàn phím ảo không che nút Gửi, gửi được; góp ý hiện ở tab Góp ý của Studio kèm tên mục.
- [ ] **Studio trên điện thoại:** thanh tab dưới của admin (6 mục) bấm được, màn Báo cáo cuộn bảng trong khung.
- [ ] **Studio, Phiên gần đây:** bảng cuộn trong khung trên màn hẹp; phiên vừa chơi hiện đúng trạng thái và thiết bị.
- [ ] **Thư viện không lộ đáp án Đoán hình:** chơi một phiên Đoán hình, ghi lại vài loài và ảnh trong câu; mở các loài đó trong Thư viện (đăng nhập học viên): **không** thấy ảnh nào trùng ảnh trong câu hỏi. Ảnh trong câu hỏi vẫn hiện bình thường.
- [ ] **Nhật ký lỗi trình duyệt:** tạo một lỗi thử. Cách dễ nhất là trên máy tính: đăng nhập host học viên bằng một **học viên có tài khoản** (khách mã mời và nhân sự không gửi), mở DevTools Console và chạy `Promise.reject(new Error('thu-loi-trinh-duyet'))`. Trong Studio (trên điện thoại), chi tiết học viên đó → mục **Lỗi trình duyệt gần đây** có dòng loại "Từ chối chưa xử lý", thông điệp `Error: thu-loi-trinh-duyet`. Cùng thông điệp trên cùng trang chỉ gửi một lần mỗi 60 giây.
- [ ] **Đăng nhập sau lần băm lại đầu tiên:** trên điện thoại, đăng nhập một học viên có từ trước (mật khẩu cũ), đăng xuất, đăng nhập lại: vẫn vào được (bỏ qua nếu đã đặt `PASSWORD_REHASH=off`).
- [ ] **CSP:** không có ảnh, tiếng hay chữ nào bị thiếu so với trước khi deploy (cả hai host).
- [ ] Màn hình hẹp (iPhone SE/mini) và chế độ tối.
- [ ] **Đăng ký bằng email** (chỉ khi anh bật `SELF_SIGNUP`; làm theo "Đăng ký học viên bằng email" trong [DEPLOY_PILOT.md](DEPLOY_PILOT.md), chạy `scripts/mail-test.mjs` trước): trên điện thoại, đăng ký bằng một email thật; **nhận được mã** (kiểm cả thư rác) và ô mã gợi ý điền từ thư/tin nhắn; **gửi lại mã** sau 60 giây đếm ngược; **nhập sai mã** hiện lỗi tiếng Việt, đúng thì vào được; **quên mật khẩu**: nhận mã, đặt mật khẩu mới; **đăng nhập sau khi đặt lại** bằng mật khẩu mới (mật khẩu cũ không còn vào được); khách mã mời vẫn đăng nhập được như trước.

## 6. Quay lại nếu cần

- **Chỉ CSP/HSTS chặn nhầm** (app không hiện ảnh, tiếng, chữ): gỡ hai dòng header trong `edge` rồi `caddy reload`, không ngừng dịch vụ (lệnh ở [DEPLOY_STUDIO_HOST.md](DEPLOY_STUDIO_HOST.md) mục 8; mất khi `edge` được tạo lại). Bền hơn: trả `EDGE_IMAGE_REF` về dòng đã lưu rồi `dc up -d --no-deps --force-recreate edge` (vài giây ngừng, kiểm cột PORTS). HSTS đã gửi thì trình duyệt nhớ một năm; vô hại vì hai host chỉ chạy HTTPS.
- Trả `LEARNER_IMAGE_REF`, `STUDIO_IMAGE_REF`, `API_IMAGE_REF` về dòng đã lưu ở bước 2, rồi `dc up -d --no-deps web-learner web-studio` **trước**, `dc up -d --no-deps api` **sau** (web mới với API cũ: Đoán hình bật tính giờ không bắt đầu được, nên đưa web cũ về trước; tab đang mở bản web mới phải tải lại trang). Ảnh API cũ chạy bình thường trên schema mới (không đụng bảng `Feedback`, `SessionLog`, `ClientEvent` và các cột mới; các cột mới đều cho phép trống hoặc có mặc định; chỉ mục thêm vô hại); không cần gỡ migration. Không chạy `migrate` bằng ảnh cũ.
- **Mật khẩu khi quay về API cũ:** ai đã đăng nhập (hoặc được đặt/đổi mật khẩu) trên API mới mà không có `PASSWORD_REHASH=off` từ trước thì không đăng nhập được trên API cũ; admin đặt lại mật khẩu cho họ ở Studio → Người dùng (nếu chính admin bị kẹt: `bootstrap` với một `ADMIN_USERNAME` mới). Xem "Mật khẩu và quay lại" ở mục 1.
- Gỡ hẳn bảng (mất mọi góp ý đã nhận) chỉ khi cần: `DROP TABLE "Feedback";` và `DELETE FROM "_prisma_migrations" WHERE migration_name = '202611300001_feedback';`. Gỡ nhật ký phiên (mất mọi dòng Phiên gần đây): `DROP TABLE "SessionLog"; ALTER TABLE "Question" DROP COLUMN "shownAt"; ALTER TABLE "GameSession" DROP COLUMN "timeBudgetMs"; ALTER TABLE "AuthSession" DROP COLUMN "createdAt";` và `DELETE FROM "_prisma_migrations" WHERE migration_name = '202612030001_session_clock';`. Gỡ nhật ký lỗi trình duyệt (mất mọi dòng Lỗi trình duyệt): `DROP TABLE "ClientEvent"; DROP INDEX "GameSession_actorId_idx"; DROP INDEX "AuthSession_userId_idx";` và `DELETE FROM "_prisma_migrations" WHERE migration_name = '202612040001_client_events_indexes';`. Gỡ bảng mã email: `SELF_SIGNUP=off` trước, rồi `DROP TABLE "EmailCode";` và `DELETE FROM "_prisma_migrations" WHERE migration_name = '202612050001_email_codes';` (tài khoản đã đăng ký bằng email vẫn là học viên bình thường). Chẩn đoán và diễn tập trên bản sao DB trước (khôi phục bản sao lưu vào một DB thử), không chạy thẳng trên VPS lần đầu.
- **Thang ôn 30/60 ngày:** trước khi quay về API hoặc web cũ, hạ các hàng bậc 4-5 về bậc 3 (câu lệnh ở mục 1, "Thang ôn mới").
- Nếu hỏng dữ liệu: khôi phục từ `_backups/before-phase3-20261130` theo "Backup và phục hồi" ở DEPLOY_PILOT.md.

## 7. Nếu làm sai thứ tự (không nguy hiểm, không mất dữ liệu)

- API mới chạy trước khi migrate: có thể lỗi 500 ở nhiều chỗ, không chỉ Góp ý (API mới đọc các cột và bảng của `202612030001_session_clock`, ví dụ khi đăng nhập và khi học; thiếu bảng `ClientEvent` thì gửi lỗi trình duyệt và mục Lỗi trình duyệt gần đây lỗi, lần dọn mỗi giờ ghi lỗi rồi thử lại giờ sau). Chạy ngay `dc run --rm --no-deps migrate` là hết; không mất dữ liệu.
- Web mới lên trước API mới: nút "Góp ý" báo không gửi được, tab Góp ý/Báo cáo, bảng Phiên gần đây và mục Lỗi trình duyệt gần đây ở Studio báo lỗi tải, câu HS có bước có thể lỗi; web học viên gửi lỗi trình duyệt vào chỗ chưa có (bị bỏ qua lặng lẽ, người học không thấy gì); Đoán hình **có bật tính giờ** không bắt đầu được (API cũ từ chối trường `timed`), còn tắt tính giờ thì chạy như cũ. Đưa API mới lên là hết.
- `edge` mới lên trước (hoặc không lên): chỉ header đổi; app chạy như cũ. Quên đổi `EDGE_IMAGE_REF` thì không có CSP/HSTS/giới hạn body (không hỏng gì, nhưng phần gia cố chưa có).

## 8. Biết trước (nói thẳng)

- **Nội dung còn mỏng cho khách dùng một tuần:** Đoán hình chỉ có vài ảnh nhận diện đã duyệt (phiên 3 câu sẽ lặp nhanh); HS cần thêm hồ sơ đã duyệt; cổng public chỉ mở khi nội dung đã duyệt.
- **Dễ nhầm cần ảnh nhận diện đã duyệt và dữ liệu họ (`family`) đã duyệt:** nội dung hiện còn mỏng nên có thể báo "chưa đủ mục" cho tới khi có thêm loài đủ ảnh và họ hàng. Danh sách `confusableWith` nhập qua JSON/API, chưa có Studio hay CSV (xem mục Chế độ Dễ nhầm).
- Hiệu ứng âm thanh đang tắt; bật lại phải build lại ảnh học viên với `--build-arg VITE_SOUND_EFFECTS=on`.
- Không có nhắc học (thông báo đẩy), không có trả lời góp ý trong app.
- Báo cáo "mục hay sai nhất" chỉ tính lượt làm đầu tiên ở phiên thường, từ 3 lượt và 2 học viên; khách thử bằng mã mời không có nhật ký nên không vào báo cáo (góp ý của họ vẫn nhận).
- Xóa tài khoản học viên không xóa góp ý của họ; các dòng góp ý giữ cho đến khi admin xóa tay (xem README).
- Mục 7 và 8 của DEPLOY_STUDIO_HOST.md và bước migration chưa được diễn tập trên VPS.
- **Trình duyệt sập, hết pin, mất mạng** không tự báo về server: chỉ suy ra được từ "Phiên gần đây" (phiên không kết thúc, im quá 30 phút thành **Bỏ dở**, xem cột Hoạt động cuối). Chỉ phiên của học viên có tài khoản được ghi; khách mã mời và nhân sự không có dòng nào.
- **Web cũ với API mới** (ví dụ điện thoại còn giữ trang cũ, chưa tải lại): web cũ không báo câu đã hiện, nên server tính giờ mỗi câu từ lúc nộp câu trước (hoặc lúc bắt đầu phiên) tới lúc nộp. Khóa máy không còn được thêm giờ, nhưng thời gian xem phản hồi và chờ tải giữa hai câu cũng bị tính; đồng hồ trên trình duyệt cũ có thể hiện nhiều giờ hơn giờ server thật sự còn. Tải lại trang là hết.
- **Ảnh nhận diện bị ẩn khỏi thư viện:** loài chỉ có ảnh vai trò `identification` (không có ảnh khác) sẽ không có ảnh bìa ở trang chủ và thư viện của học viên.
- **Nhật ký lỗi trình duyệt:** chỉ học viên có tài khoản gửi, mỗi lần đăng nhập tối đa 20 sự kiện mỗi giờ; ngoài giới hạn theo lần đăng nhập không có trần chung cho tổng số người gửi (khác Góp ý). Thông điệp lỗi do trình duyệt tạo có thể trích giá trị lúc chạy (ví dụ một đoạn phản hồi khi lỗi đọc JSON); đã cắt còn 200 ký tự và bỏ tham số/fragment của URL, nhưng không kiểm soát hết nội dung. Lỗi chỉ ghi được khi trình duyệt còn chạy và còn mạng (offline thì không gửi).
- **Dọn dữ liệu cũ** chỉ chạy khi API chạy (một giờ sau khởi động, rồi mỗi giờ); `SESSION_CLEANUP=off` tắt cả phần này. Dòng Phiên gần đây quá 180 ngày biến mất khỏi Studio; số câu đúng, lịch ôn và báo cáo không đổi (lấy từ lịch sử trả lời, không bị xóa).
- **Test trình duyệt tự động (Playwright e2e)** đã chạy trên bản này (04/12/2026): 50 đạt, 6 bỏ qua theo thiết kế, 0 lỗi. Chạy lại `npm run test:e2e` nếu có sửa thêm trước khi build ảnh.
- **CSP và HSTS mới chỉ kiểm bằng cấu hình và test tự động**; lần xem đầu tiên trên trình duyệt thật là ngay sau deploy (mục 3 bước 5). Cách quay lại: mục 6, bullet đầu.
