# Chạy Seafood Deck 0.6 qua GHCR bằng tay

> **Cập nhật 2.5e.** Từ bản tách tầng web, stack pilot có **bốn** ảnh: `seafoodeck-api`, `seafoodeck-edge`, `seafoodeck-web-learner`, `seafoodeck-web-studio` (không còn `seafoodeck-web`), và `.local/pilot.env` dùng `API_IMAGE_REF`, `EDGE_IMAGE_REF`, `LEARNER_IMAGE_REF`, `STUDIO_IMAGE_REF` (không còn `WEB_IMAGE_REF`). Các mục bên dưới mô tả bản 0.6 `pilot-internal-20261119-r1` (một ảnh web, `WEB_IMAGE_REF`, service `web`): **lịch sử**, giữ làm biên bản. Build, đẩy, đổi mã ảnh, gỡ `web` cũ và bật `edge` cho bản tách: [DEPLOY_STUDIO_HOST.md](DEPLOY_STUDIO_HOST.md) mục 3; lệnh `publish-pilot.sh <tag>` giờ đẩy cả bốn ảnh. Giá trị mặc định ba `*_IMAGE_REF` trong `deploy/pilot.env.example` và do `init-pilot` ghi chỉ là chỗ giữ chỗ: phải thay bằng digest trước `dc pull`. `deploy/compose.ghcr.yaml` và `deploy/compose.origin.yaml` là bản 0.5 (legacy 0.5).

0.6 là web + API + PostgreSQL + kho S3 riêng. Không dùng `deploy/compose.ghcr.yaml` của 0.5 hoặc chỉ thay `IMAGE_REF`: file đó chỉ chạy web tĩnh. Không chạy các lệnh dưới trong thư mục bot trading. Agent chưa triển khai lên VPS.

## Chuẩn bị trên máy làm việc

Image dành cho Ubuntu x86_64, hai package `ghcr.io/tiendn1408/seafoodeck-web` và `ghcr.io/tiendn1408/seafoodeck-api`, tag `pilot-internal-20261119-r1`. Digest của tag này nằm ngay dưới và trong `DELIVERY_PHASE2_IMAGES.md`; tag cũ `pilot-internal-20261118-r2` (digest trong `DELIVERY_0.6.0.md`) không được ghi đè. Để phát hành lại mã thay đổi phải dùng tag mới, build/test cả hai image rồi chạy `sh scripts/publish-pilot.sh <tag>`; không ghi đè tag đang bàn giao.

Đăng nhập GHCR trên máy cần push bằng PAT classic `write:packages`; máy chỉ pull package private dùng `read:packages`. Tạo token tại GitHub → Settings → Developer settings → Personal access tokens → Tokens (classic) → Generate new token (classic). Không đưa token vào file repo hoặc lệnh có lưu history. Dùng `docker login ghcr.io -u tiendn1408` rồi nhập token ở prompt Password. Trên VPS nếu chạy Docker qua sudo thì đăng nhập bằng `sudo docker login ghcr.io -u tiendn1408`.

Gửi repo/clone qua SSH terminal trên laptop để có thể copy/paste. Chỉ dùng mã nguồn đã commit, không gửi `.local/`, `_backups/`, inbox hoặc dữ liệu khách. Ví dụ trên VPS:

```sh
cd /opt
sudo mkdir -p seafoodeck-pilot
sudo chown shin:shin seafoodeck-pilot
git clone --branch main https://github.com/tiendn1408/seafoodeck.git seafoodeck-pilot
cd /opt/seafoodeck-pilot
sudo docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/work" -w /work node:24-alpine node scripts/init-pilot.mjs --production --origin https://seafoodeck.tiendn.io.vn --studio-origin https://seafoodeckstudio.tiendn.io.vn
```

`--studio-origin` bật host Studio cho nhân sự (bỏ cờ này thì không có Studio); DNS, biến môi trường và kiểm sau deploy: [DEPLOY_STUDIO_HOST.md](DEPLOY_STUDIO_HOST.md).

Nếu thư mục đã có repo, dùng `git pull --ff-only` trên đúng branch thay vì clone lại. Init cố ý từ chối ghi đè secrets đã có. File `.local/pilot.env` và `.local/s3.json` có mật khẩu thật, giữ riêng và backup an toàn. Không gửi nội dung cho agent. Mở env riêng để lấy tên quản trị (`ADMIN_USERNAME`: cài mới là `admin-` + 6 ký tự ngẫu nhiên; env cũ giữ `owner`), mật khẩu quản trị, mã mời học viên. Mặc định production không cho truy cập nội dung fixture. Kho SeaweedFS này dành cho dev/test nội bộ; phải chọn/duyệt kho sử dụng thực tế và smoke test trước pilot khách.

## Bản 0.6 + giao diện mới (tag pilot-internal-20261119-r1)

Hai image linux/amd64 đã push GHCR. Cài mới trên VPS ghi hai digest này vào `WEB_IMAGE_REF` và `API_IMAGE_REF` trong `.local/pilot.env` (lệnh init vẫn ghi sẵn tag r2 cũ, phải thay):

```env
API_IMAGE_REF=ghcr.io/tiendn1408/seafoodeck-api@sha256:5a0459278c35203af3a55eafc074d2b4e9848ef525ea80a594be2551f9c5274e
WEB_IMAGE_REF=ghcr.io/tiendn1408/seafoodeck-web@sha256:0c1e6af44e4e12d0ed8e636ef9ba082aa38b354043dc13516f7785af9ada88f3
```

Chi tiết build/kiểm thử: `DELIVERY_PHASE2_IMAGES.md`.

## Khởi tạo stack mới, chưa chuyển cổng domain

Ghi `WEB_IMAGE_REF` và `API_IMAGE_REF` trong `.local/pilot.env` bằng hai digest trong báo cáo. Kiểm tra image chính xác trước khi chạy:

```sh
sudo docker compose --env-file .local/pilot.env --project-directory . -f deploy/compose.pilot.ghcr.yaml config --images
sudo docker compose --env-file .local/pilot.env --project-directory . -f deploy/compose.pilot.ghcr.yaml pull
sudo docker compose --env-file .local/pilot.env --project-directory . -f deploy/compose.pilot.ghcr.yaml up -d db storage
sudo docker compose --env-file .local/pilot.env --project-directory . -f deploy/compose.pilot.ghcr.yaml run --rm migrate
sudo docker compose --env-file .local/pilot.env --project-directory . -f deploy/compose.pilot.ghcr.yaml run --rm --no-deps api node dist/bootstrap.js
sudo docker compose --env-file .local/pilot.env --project-directory . -f deploy/compose.pilot.ghcr.yaml up -d api
```

Bootstrap chỉ tạo quản trị đầu tiên; không tự tạo hay duyệt danh mục khách. Admin nhập CSV → nháp → duyệt → xuất bản; learner chỉ thấy release được phép. Không chạy seed thử nghiệm ở bộ khách. Mã mời và đăng nhập là bắt buộc.

## Chuyển web sau khi đã sẵn sàng

Domain A `seafoodeck.tiendn.io.vn` trỏ `42.96.20.66`; bỏ AAAA nếu không có IPv6 phù hợp. Mở TCP 80/443 và UDP 443 nếu dùng HTTP/3 trong firewall VPS/nhà cung cấp. Caddy tự cấp TLS; giữ volume caddy_data. Không công khai cổng DB, API hoặc S3.

Bản 0.5 đang giữ cổng 80/443. Lưu config/env/image digest cũ, rồi dừng **riêng service web** tại `/opt/seafoodeck` khi bạn quyết định chuyển; không `down -v`, không tác động bot trading:

```sh
cd /opt/seafoodeck
sudo docker compose stop web
cd /opt/seafoodeck-pilot
sudo docker compose --env-file .local/pilot.env --project-directory . -f deploy/compose.pilot.ghcr.yaml up -d web
sudo docker compose --env-file .local/pilot.env --project-directory . -f deploy/compose.pilot.ghcr.yaml ps
curl -fsS https://seafoodeck.tiendn.io.vn/api/v1/health
```

Health phải trả version `0.6.0`, DB hoạt động; `ps` phải thấy API/web healthy. Mở trình duyệt, kiểm đăng nhập mã mời, release ID và bốn chế độ. Chưa có release đã duyệt thì danh mục trống là đúng; không fallback sang dữ liệu tĩnh. Browser localStorage 0.5 giữ nguyên nhưng không tự ánh xạ điểm cũ sang pilot mới.

## Những lần nâng cấp tiếp theo

Tại repo mới, backup cả DB và object trước migration (script dừng API trong lúc snapshot; cần thông báo khoảng nghỉ). Backup chứa dữ liệu riêng tư, không commit:

```sh
PILOT_COMPOSE_FILE=deploy/compose.pilot.ghcr.yaml sh scripts/backup-pilot.sh _backups/before-next-release
```

Nếu Docker cần sudo, chạy `sudo env PILOT_COMPOSE_FILE=deploy/compose.pilot.ghcr.yaml sh scripts/backup-pilot.sh _backups/before-next-release`. Sau đó sửa hai digest env, pull, dừng API, chạy migration kiểm exit 0, rồi up API/web và kiểm health. Migration đang có chỉ cộng thêm schema; không dùng `prisma migrate reset` hay xóa volume. Không chạy image API cũ với schema mới nếu chưa xác nhận tương thích.

Rollback nội dung dùng Quản trị → release cũ → quay lại; phiên học đang mở vẫn ghim release gốc. Rollback ứng dụng về 0.5: dừng web mới, khởi động web cũ tại `/opt/seafoodeck`; giữ nguyên DB/S3 mới để điều tra. Rollback DB/S3 cần khôi phục **cặp backup cùng thời điểm trên stack cô lập** và kiểm trước chuyển, không ghi đè dữ liệu đang chạy.

## Mật khẩu và tài khoản quản trị (gia cố đợt 2)

Từ bản gia cố đợt 2, mật khẩu băm bằng scrypt N=2^15, r=8, p=3, lưu dạng `scrypt$32768$8$3$<salt>$<hash>`. Băm cũ `salt:hash` vẫn đăng nhập được; khi đăng nhập đúng, API băm lại ngầm sang dạng mới (không có migration nào cho mật khẩu). Khóa đăng nhập: 10 lần sai / 10 phút cho mỗi cặp (IP, tên đăng nhập), 100 lần sai / 10 phút cho riêng một tên; IP đã đăng nhập thành công với tên đó trong 24 giờ qua không bị khóa theo tên (vẫn chịu giới hạn theo cặp). Bộ đếm nằm trong bộ nhớ API, khởi động lại API là xóa.

**Quay lại API cũ (rollback) sau khi băm lại.** Image API cũ **không** đọc được dạng băm mới: ai đã đăng nhập trên API mới sẽ không đăng nhập được trên API cũ cho tới khi admin đặt lại mật khẩu (Studio → Người dùng → Đặt lại mật khẩu; nếu chính admin bị kẹt, chạy `bootstrap` với một `ADMIN_USERNAME` mới). Nếu cần giữ đường quay lại, đặt `PASSWORD_REHASH=off` trong `.local/pilot.env` **trước** khi deploy API mới; khi đã chắc không quay lại, xóa dòng đó (mặc định bật) và khởi động lại API. Mật khẩu đặt mới hoặc đổi trên API mới luôn ở dạng mới, kể cả khi đã tắt băm lại.

Mỗi lần băm/kiểm mật khẩu dùng khoảng 32 MiB RAM; API chỉ chạy tối đa `SCRYPT_CONCURRENCY` lần cùng lúc (mặc định 2, các lần khác xếp hàng), giữ vừa giới hạn bộ nhớ container; chỉ tăng khi đã nâng `mem_limit` của API.

**Đổi tên admin `owner` trên VPS hiện có.** `init-pilot` chỉ đặt tên ngẫu nhiên cho cài mới và không ghi đè env cũ. Để bỏ tên dễ đoán `owner`:

1. Đăng nhập Studio bằng `owner`, vào Người dùng, tạo tài khoản mới vai trò `admin` với tên khó đoán (ví dụ `admin-` + 6 ký tự ngẫu nhiên) và mật khẩu mạnh (ít nhất 16 ký tự).
2. Đăng xuất, đăng nhập Studio bằng tài khoản mới, mở được trang Người dùng.
3. Bằng tài khoản mới, ở dòng `owner` bấm "Khóa" rồi "Khóa tài khoản". Phiên của `owner` bị đăng xuất ngay.
4. Sửa `ADMIN_USERNAME` và `ADMIN_PASSWORD` trong `.local/pilot.env` cho khớp tài khoản mới, vì script smoke/kiểm tra đọc hai biến này. `bootstrap` không ghi đè tài khoản đã có.

Không xóa `owner` ngay nếu còn cần đối chiếu nhật ký; tài khoản đã khóa không đăng nhập được.

## Backup và phục hồi

Script backup xuất SQL, manifest object và bytes kèm SHA-256, image refs. Secrets/config phải lưu riêng cùng snapshot, vì dump không chứa khóa S3 hay env. Phục hồi vào project/volume mới: khởi động db/storage; `psql` SQL vào DB trống trước khi chạy migration; chạy `node dist/objects.js restore` trong API image với `BACKUP_DIR` trỏ thư mục backup đã bind mount; migrate, bootstrap nếu cần, up API/web. So sánh item count/release, manifest SHA-256, đọc ảnh qua signed URL và chơi thử. Không mở bản backup ra internet.

### Backup tự động hằng ngày (cron)

`scripts/backup-pilot-daily.sh` gọi `backup-pilot.sh`, lưu thành `_backups/daily-YYYYMMDD-HHMM`, chỉ giữ 7 bản mới nhất (`BACKUP_KEEP`) và chỉ xóa bản cũ SAU khi bản mới đã xong và có `db.sql`. Bản lỗi bị xóa, bản cũ giữ nguyên. Thiếu chỗ đĩa (dưới `BACKUP_MIN_FREE_MB`, mặc định 2048) thì không chạy và không xóa gì. Hai lần chạy chồng nhau thì lần sau bỏ qua. API dừng vài chục giây mỗi lần chạy (đo thực tế ở bản local: 47 MB một bản), nên đặt giờ ít người học. Chạy thử một lần bằng tay trước khi đặt lịch:

```sh
cd ~/seafood-deck   # thư mục repo trên VPS
sudo env PILOT_COMPOSE_FILE=deploy/compose.pilot.ghcr.yaml sh scripts/backup-pilot-daily.sh
```

Đặt lịch (3 giờ 15 mỗi ngày **giờ Việt Nam**): `sudo crontab -e` rồi thêm hai dòng, sửa đường dẫn cho đúng:

```cron
CRON_TZ=Asia/Ho_Chi_Minh
15 3 * * * cd /home/USER/seafood-deck && PILOT_COMPOSE_FILE=deploy/compose.pilot.ghcr.yaml sh scripts/backup-pilot-daily.sh >> _backups/daily.log 2>&1
```

VPS thường chạy giờ UTC: không có dòng `CRON_TZ`, `15 3` là 10 giờ 15 sáng giờ Việt Nam, giữa giờ học. `CRON_TZ` áp cho các dòng bên dưới nó trong crontab đó. cronie hiểu biến này; gói `cron` mặc định của Ubuntu (bản Debian) có thể bỏ qua nó mà không báo lỗi, nên phải kiểm:

```sh
date                                    # múi giờ của VPS (UTC hay +07)
TZ=Asia/Ho_Chi_Minh date                # giờ Việt Nam lúc này
sudo crontab -l                         # dòng CRON_TZ nằm TRÊN dòng backup
```

Kiểm nhanh không phải chờ tới sáng: thêm tạm vào crontab (dưới dòng `CRON_TZ`) một dòng `MM HH * * * date >> /tmp/crontz-check.txt` với `HH:MM` là giờ Việt Nam 3 phút sau lúc này, chờ qua phút đó rồi `cat /tmp/crontz-check.txt`. Có dòng là `CRON_TZ` được dùng; xóa dòng tạm và file đó. Không có dòng (và cron có chạy: `journalctl -u cron --since '10 min ago'`): bỏ dòng `CRON_TZ` và đổi `15 3` thành `15 20` (20:15 UTC = 03:15 giờ Việt Nam; chỉ đúng khi `date` báo UTC). Sáng hôm sau vẫn đọc giờ ở `_backups/daily.log` (ghi theo giờ của VPS) cho chắc.

Đọc `_backups/daily.log` để xem lần chạy gần nhất (mỗi dòng có giờ). Chạy hai lần trong cùng một phút (ví dụ chạy tay đúng lúc cron chạy) thì lần sau thấy thư mục cùng tên, giữ nguyên bản đã có và thoát 0 mà không backup. Mã thoát khác 0: 2 sai cấu hình, 3 đang có lần chạy khác, 4 thiếu đĩa, 5 `db.sql` rỗng, 6 bước sao chép ra ngoài lỗi (bản local vẫn giữ).

**Giới hạn cần biết:** các bản nằm cùng ổ đĩa với VPS, nên chúng cứu được lỗi deploy, hỏng dữ liệu hay xóa nhầm, nhưng KHÔNG cứu được khi mất cả VPS. Muốn chống mất VPS, đặt `BACKUP_OFFSITE_CMD` (chạy sau mỗi bản tốt, nhận đường dẫn bản backup làm đối số `$1`), ví dụ một script `rsync`/`scp` sang máy khác. Bản backup chứa dữ liệu riêng tư và không chứa secrets (`.local/pilot.env` phải lưu riêng); không đưa lên chỗ công khai. Mỗi quý nên thử phục hồi một bản vào project trống theo phần trên; trên máy local có `scripts/restore-check-pilot.mjs` (chỉ chạy vào project tách riêng, không bao giờ vào stack đang chạy).

Signed URL tồn tại tối đa TTL (mặc định 120 giây); revoke chặn cấp URL mới ngay, URL đã cấp có thể còn dùng tới hết TTL. Bản online không hứa khả năng offline. Cần phê duyệt nội dung, lưu trữ, retention/backup và smoke test tại hạ tầng thật trước pilot khách.

## Demo kỹ thuật có fixture (tùy chọn riêng, chưa phải bộ khách)

Chỉ trên deployment nội bộ được phép dùng fixture: khi khởi tạo env thêm `--internal-demo` vào lệnh init production. Nếu env đã tồn tại, đặt `ALLOW_INTERNAL_DEMO=true` bằng editor riêng, giữ nguyên secrets. Sau đó dùng chính API GHCR và bind bộ fixture repo cho **lệnh seed một lần**, không đưa fixture vào image:

```sh
sudo docker compose --env-file .local/pilot.env --project-directory . -f deploy/compose.pilot.ghcr.yaml run --rm --no-deps -v "$PWD/test-fixtures:/fixtures:ro" -e INTERNAL_SEED_DIR=/fixtures -e INTERNAL_SEED_COUNT=6 api node dist/seed.js
sudo docker compose --env-file .local/pilot.env --project-directory . -f deploy/compose.pilot.ghcr.yaml up -d --force-recreate api
```

Seed giữ nguyên khi đã có release nội bộ, không ghi đè dữ liệu. Đăng nhập mã mời mới cho scope nội bộ. Để chuyển sang bộ khách, nhập/duyệt/publish public hợp lệ rồi tắt `ALLOW_INTERNAL_DEMO`, recreate API; phiên cũ mất quyền xem release nội bộ ngay. Không dùng sample để vượt duyệt public. Môi trường kiểm 1000 mục dùng `INTERNAL_SEED_COUNT=1000` thay 6 ở lần seed đầu, không dùng để trình bày danh mục hàng khách.

Kho S3 dùng init service `storage-config` chép file IAM private vào volume riêng, file đích UID 1000/mode 600 để SeaweedFS đọc được trên Linux; không chmod world-readable file nguồn. Khi xoay khóa, giữ env/IAM đồng bộ rồi chạy lại init và recreate storage/API trong khoảng bảo trì. Health storage kiểm master và cổng S3, không chỉ master.
