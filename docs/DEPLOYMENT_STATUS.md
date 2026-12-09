# Trạng thái triển khai VPS Seafood Deck

## Bản đang chạy

- Hoàn tất triển khai ngày **09/12/2026**. API được xác nhận lúc **15:14:53** và web học viên lúc **15:15:01**, giờ Việt Nam (UTC+7).
- API và web học viên build từ `main` tại commit `bcee224420b208e5278b1f178d811d59b8203ebf`. `git rev-parse origin/main` ở máy build trước cập nhật tài liệu và checkout trên VPS đều khớp commit này. Studio và edge tiếp tục dùng image trước đó.

| Dịch vụ      | Image thực tế trên VPS                         | Kiến trúc     |
| ------------ | ---------------------------------------------- | ------------- |
| API          | `seafoodeck-api:main-20261209-bcee224`         | `linux/amd64` |
| Web học viên | `seafoodeck-web-learner:main-20261209-bcee224` | `linux/amd64` |
| Web Studio   | `seafoodeck-web-studio:main-20261204-e48ca3e`  | `linux/amd64` |
| Edge (Caddy) | `seafoodeck-edge:main-20261204-8e3d45d`        | `linux/amd64` |

[Trang học viên](https://seafoodeck.tiendn.io.vn) và [Studio](https://seafoodeckstudio.tiendn.io.vn) chạy trong project Compose `seafoodeck-pilot` tại `/opt/seafoodeck-pilot`.

Release nội bộ đang mở là `2aee9596-2b91-4cbc-9c35-61e192cbcd7b`, gồm **107 mục**. Chủ dự án xác nhận giữ bộ này trong đợt deploy. Đã đối chiếu trước và sau triển khai, ID và số mục khớp.

## Tài khoản demo An

- Trên [trang học viên](https://seafoodeck.tiendn.io.vn), nhập `an@gmail.com` vào ô **Email hoặc tên đăng nhập**. Đây là tên đăng nhập hiện tại của tài khoản An, trước đây dùng `an1`. Lần đổi tên đăng nhập giữ cùng ID và tiến độ học.
- Đã kiểm đăng nhập bằng tên mới trên API VPS và xác nhận vẫn mở được bộ học demo.
- Địa chỉ này đang dùng làm tên đăng nhập, chưa xác minh hộp thư. Đăng ký, gửi mã và đặt lại mật khẩu qua email đang tắt. Khi cần đặt lại mật khẩu cho An, quản trị viên dùng **Studio → Người dùng**.

## Tính năng trong bản này

- **API.** Đoán hình và Dễ nhầm có 3–5 câu mỗi lượt, tính giờ 15 giây mỗi câu khi bật đồng hồ. Ghép tên có 3–5 cặp mỗi lượt. Flashcard và HS giữ 3 mục mỗi lượt.
- **Web học viên.** Năm thẻ trong **Luyện nghiệp vụ** dùng biểu tượng riêng trên vòng tròn màu và hiển thị số câu hoặc cặp phù hợp.
- Không có thay đổi migration và không chạy dịch vụ `migrate`.

## Kết quả kiểm tra `bcee224` ngày 09/12/2026

- Trước deploy, `npm test` qua **1.730 test**. Lint, build và kiểm tách bundle học viên/Studio đều qua.
- Sáu dịch vụ healthy. Hai domain trả HTTP `200`. API health trả đúng tag `main-20261209-bcee224`. API overview trả HTTP `200` và `lookalikeAvailable: true` trên release đang mở gồm 107 mục.
- Trên Chromium mô phỏng điện thoại **390 × 664 CSS px**, cả năm thẻ **Luyện nghiệp vụ** có một biểu tượng SVG, vòng tròn có năm màu riêng và không có phần tử ảnh. Đoán hình và Dễ nhầm ghi **3–5 câu**, Ghép tên ghi **3–5 cặp**. Flashcard ghi **3 câu**, HS ghi **3 hồ sơ**.

| Lượt kiểm bằng mã mời demo | Kết quả trên VPS |
| --- | --- |
| Đoán hình | API mở lượt HTTP `201`, trả **5 câu**. Đồng hồ **75 giây**, tải đủ 5 ảnh, nộp đủ 5 câu và tới tổng kết. |
| Dễ nhầm | API mở lượt HTTP `201`, trả **5 câu**. Đồng hồ **75 giây**, tải đủ 5 ảnh, nộp đủ 5 câu và tới tổng kết. |
| Ghép tên | API mở lượt HTTP `201`, trả **5 cặp**. Hai cột có đủ 5 nút mỗi bên, bảng rộng 326 px. Chiều rộng trang bằng viewport 390 px, không tràn ngang. Ghép đúng 5 cặp và tới tổng kết. |

## Kết quả kiểm tra `17865ab` ngày 09/12/2026

API được xác nhận lúc 13:46:59 và web học viên lúc 13:47:07 giờ Việt Nam.

- Trước deploy, `npm test` qua **1.720 test**. Lint, build và kiểm tách bundle học viên/Studio đều qua.
- Sáu dịch vụ `api`, `web-learner`, `web-studio`, `edge`, `db` và `storage` đều healthy. Cả hai domain trả HTTP `200`. API health trả tag `main-20261209-17865ab`.
- Sau đợt API, `GET /api/v1/catalog/overview` trả HTTP `200` và `lookalikeAvailable: true` từ phiên demo của bộ **107 mục**. Với dữ liệu đã lưu của bộ 11 loài `3e342fc5-3686-4716-9535-a7537faa6921`, chạy lại logic dùng chung của bản mới cho đủ 3 câu. Bộ 11 loài không được mở lại trên VPS để kiểm endpoint.
- Trên Chromium mô phỏng điện thoại **390 × 664 CSS px**, ảnh thumbnail đã tải chiếm đúng 64 × 64 px của khung tròn và dùng `object-fit: cover`. Liên kết **Đến nội dung** hiện khi Tab đến, ẩn khi dùng thao tác chạm trong phiên.
- Đã đi hết một lượt **Dễ nhầm** và một lượt **Đoán hình** bằng mã mời demo. Mỗi lượt tạo phiên trả HTTP `201`, có 3 ảnh tải được, 45 giây, ba lượt nộp HTTP `201` và mở được tổng kết. Khi cuộn tới đáp án, thanh đầu thực tế cao 56 px, thanh đồng hồ bắt đầu ngay tại 56 px và vẫn nằm trong viewport ở cả hai chế độ. Dòng ghi công đo được đúng hai dòng và link nguồn ảnh hiện sau nộp.

## Kết quả kiểm tra ngày 04/12/2026

- Sáu dịch vụ `api`, `web-learner`, `web-studio`, `edge`, `db` và `storage` đều healthy.
- Cả hai domain trả HTTP 200. Đường `/api/v1/admin/users` từ host học viên trả HTTP 404.
- API nhận chế độ `lookalike`. Với bộ mẫu sáu loài, API trả HTTP 400 đúng như mong đợi: “Chưa đủ 3 loài có ảnh nhận diện và họ hàng để luyện Dễ nhầm. Có thể học Đoán hình.”
- API Đoán hình tạo được phiên 3 ảnh với 45 giây khi bật tính giờ.
- Trên giao diện học viên, nút **Dễ nhầm** nằm ngay sau **Đoán hình nguyên liệu** trong cùng nhóm chế độ. Bấm nút hiển thị thông báo thiếu dữ liệu nêu trên.
- Bản đối chiếu trước và sau triển khai khớp ở cả ID release nội bộ `c4d063b5-3a5f-4d4c-8a2f-943cb48d59ae` và số bản ghi gắn với release, gồm 6 mục học. Phép đối chiếu này chỉ đếm bản ghi trong release.

## Kiểm tra ngày 07/12/2026

Tổng hợp các lượt kiểm VPS ngày 04/12 và 07/12/2026. Giờ trong mục này là giờ Việt Nam (UTC+7).

### A. Backup hằng ngày, cron và bản sao ngoài VPS

- VPS dùng `Asia/Ho_Chi_Minh` (UTC+7), cron đang chạy. Man page của gói `cron 3.0pl1-184ubuntu2` xác nhận daemon lập lịch theo múi giờ của hệ thống từ `/etc/localtime`. Không dựa vào `CRON_TZ` để đặt múi giờ riêng cho job trên VPS này. Lịch `15 3` tương ứng 03:15 giờ Việt Nam nếu được cài. Chưa chạy cron thử.
- User `shin` chưa có crontab. Không thấy job Seafood Deck trong `/etc/crontab` hay `/etc/cron.d`. Crontab root và `_backups/` cần quyền đọc, nên chưa xác nhận lịch thực tế, thời điểm và số bản hằng ngày hay cấu hình offsite của root.
- Trong `.local/deploy-backups/` có 8 bản có dump. Bản mới nhất đọc được là `before-lookalike-20261204T091607Z`, ghi lúc 16:16:08 ngày 04/12, dung lượng thư mục 208 KiB. `pg_restore --list` đọc được danh mục. Thư mục này nằm trên filesystem gốc của VPS; chưa xác nhận có bản sao ở nơi khác. Backup hằng ngày dùng `db.sql` dạng SQL thuần, cần phương pháp kiểm phù hợp với định dạng đó.

**Rủi ro.** Lịch, số bản giữ và trạng thái `BACKUP_OFFSITE_CMD` của job root chưa xác minh được. Các bản đọc được cùng nằm trên ổ VPS nên sự cố ổ đĩa có thể làm mất cả hệ thống và bản sao tại chỗ.

**Việc chủ dự án cần làm.** Kiểm crontab root và nhật ký backup hằng ngày, xác nhận giờ chạy thực tế, số bản giữ và kết quả sao chép off-site. Nếu thiếu bản sao ngoài VPS, chọn nơi lưu và kiểm khôi phục từ đó. Nếu chưa có lịch, cân nhắc dòng dưới đây sau khi kiểm lịch trùng. Job có thể dừng API trong lúc sao lưu và dọn bản cũ theo chính sách lưu giữ.

```cron
15 3 * * * cd /opt/seafoodeck-pilot && PILOT_COMPOSE_FILE=deploy/compose.pilot.ghcr.yaml /bin/sh scripts/backup-pilot-daily.sh >> _backups/daily.log 2>&1
```

### B. Diễn tập khôi phục PostgreSQL ngày 04/12/2026

- Giờ Việt Nam từ 17:06:49 đến khi kiểm xong lúc 17:07:01. `pg_restore` mất 0,881 giây; cả lượt kiểm khoảng 12 giây, chưa tính dọn tài nguyên.
- Dùng dump `before-lookalike-20261204T091607Z/db.dump` trong thư mục backup triển khai. Phục hồi vào PostgreSQL 17 tạm, mạng `none`, không publish cổng. Cả 8 migration đã hoàn tất, khớp tên và checksum với DB đang chạy.
- Số dòng khớp ở cả 5 bảng dưới đây. DB đang chạy chỉ được dùng để đối chiếu chỉ đọc.
- Bản sao media `before-main-20261204-20261204T085619Z` có đủ 300 object cho 300 khóa từ DB phục hồi, toàn bộ khớp SHA-256. Chưa thử nhập media vào bucket tạm.
- Đã dọn container và volume tạm, xác nhận cả hai không còn. Cả sáu dịch vụ chính vẫn healthy.

| Bảng | DB phục hồi | DB thật lúc đối chiếu |
| --- | ---: | ---: |
| `User` | 3 | 3 |
| `Revision` | 102 | 102 |
| `ReleaseItem` | 205 | 205 |
| `LearningAttempt` | 6 | 6 |
| `ReviewProgress` | 5 | 5 |

**Rủi ro.** Thời gian đo chỉ bao gồm phục hồi PostgreSQL và đối chiếu. Khả năng nhập lại media và chạy ứng dụng trên bộ dữ liệu phục hồi chưa được kiểm.

**Việc chủ dự án cần làm.** Lên lịch diễn tập trên môi trường cách ly với bản backup hằng ngày và một bucket tạm. Kiểm media qua ứng dụng sau khi phục hồi.

### C. Log 24 giờ và tài nguyên sau deploy

- Đối chiếu 24 giờ đầu kể từ 16:16:26 ngày 04/12 và 24 giờ gần nhất đến khoảng 09:22 ngày 07/12, giờ Việt Nam. Log API, web học viên, Studio và edge ghi nhận 0 lỗi 5xx, 0 phản hồi 429 và 0 cảnh báo CSP trong cả hai cửa sổ. Dòng Caddy lặp lại ở mức thông tin về TLS. Edge và hai web chưa có access log đầy đủ.
- Trong 24 giờ đầu, API có 98 request ngoài health check, gồm bốn phản hồi 400 khi mở phiên và một 404. `ClientEvent` ghi hai phản hồi 400 lúc mở phiên, cùng ngay sau deploy. Mẫu này phù hợp với lượt kiểm Dễ nhầm thiếu dữ liệu; log chưa đủ để xác định nguyên nhân từng phản hồi. Trong 24 giờ gần nhất, API chỉ ghi health check và `ClientEvent` không có dòng mới.
- Job dọn dữ liệu chạy lần đầu lúc 17:16:14 ngày 04/12, gần nhất lúc 09:16:13 ngày 07/12. Log ghi 65 lượt thành công, chưa thấy lượt thất bại. Job đã dọn 4 phiên học hết hạn và 71 phiên xác thực hết hạn. Không có dòng `ClientEvent` hoặc `SessionLog` bị dọn trong các lượt quan sát.

| Container | RAM dùng / giới hạn (MiB) | CPU tại lúc đo |
| --- | ---: | ---: |
| API | 91,81 / 320 | 0,00% |
| Web học viên | 11,31 / 96 | 0,00% |
| Studio | 11,16 / 96 | 0,00% |
| Edge | 14,30 / 96 | 4,32% |
| PostgreSQL | 19,55 / 192 | 0,02% |
| Storage | 65,34 / 256 | 0,45% |

Lúc đo, cả sáu container healthy, không có restart hay OOM được Docker ghi nhận. VPS có một CPU logic và các container không có hạn mức CPU riêng. Ổ đĩa còn 26 GB. Volume PostgreSQL chiếm 65,1 MiB, volume storage chiếm 13,9 MiB.

**Rủi ro.** Số 0 chỉ phản ánh log có sẵn. Access log ở edge và hai web chưa đủ để kết luận mọi request đều không gặp lỗi. Mức RAM và CPU đo tại một thời điểm khi tải thấp.

**Việc chủ dự án cần làm.** Kiểm lại khi có tải học viên thật. Cân nhắc bật access log ở edge với dữ liệu nhạy cảm được ẩn để đối chiếu 5xx và 429.

### D. Rà bảo mật VPS

Kiểm tra chỉ đọc. Từ máy kiểm tra bên ngoài, TCP 22, 80 và 443 của IPv4 VPS truy cập được. Các cổng đối chiếu 5432, 3000, 8333, 8888, 2019 và 8090 đều timeout. `ss` chỉ thấy 22/80/443 TCP lắng nghe trên mọi địa chỉ và UDP 443 của Caddy. PostgreSQL của stack khác bind 5432 trên loopback; PostgreSQL của Seafood Deck chỉ dùng mạng Docker. VPS không có địa chỉ IPv6 global lúc kiểm. UDP 443 đã xác nhận bind trên host, chưa kiểm HTTP/3 từ ngoài.

| Mục | Hiện trạng kiểm được | Rủi ro | Việc chủ dự án cần làm |
| --- | --- | --- | --- |
| Firewall | UFW đang active, cấu hình mặc định input/forward DROP. Chưa đọc rules hiệu lực của UFW/iptables và firewall nhà cung cấp. | Chưa xác minh đầy đủ lưu lượng qua firewall, đặc biệt các cổng Docker publish. | Đối chiếu rules IPv4/IPv6 và firewall nhà cung cấp. Giữ 80/443 và SSH, gồm UDP 443 nếu dùng HTTP/3. [Docker firewall](https://docs.docker.com/engine/network/packet-filtering-firewalls/) |
| SSH | `shin` đã đăng nhập bằng khóa. Máy chủ vẫn chào `publickey,password`. File chính ghi `PermitRootLogin yes`. Chưa xác nhận cấu hình hiệu lực bằng `sshd -T` với quyền root. | SSH vẫn chào xác thực mật khẩu. Quyền đăng nhập root trực tiếp chưa được xác minh. | Kiểm cấu hình hiệu lực rồi lên lịch tắt mật khẩu và root trực tiếp. Giữ một phiên quản trị bằng khóa để kiểm lại trước khi reload. [OpenSSH](https://man.openbsd.org/sshd_config) |
| Ubuntu và cập nhật | Ubuntu 24.04.5 LTS. Hai timer APT và unattended-upgrades bật, lần chạy gần nhất 06:42 ngày 07/12 thành công. Có cờ yêu cầu reboot. Kernel đang chạy `6.8.0-147`, đã cài `6.8.0-151`. Cache APT cập nhật gần nhất ngày 06/12, có 41 gói có thể nâng cấp, gồm kernel, systemd và Docker/containerd. Cache không liệt kê ứng viên thuộc pocket `-security`. | Kernel mới chưa được nạp. Kết quả từ cache chưa xác nhận trạng thái bản vá mới nhất. | Đặt lịch bảo trì cho reboot, làm mới chỉ mục và rà các gói còn chờ. [Ubuntu automatic updates](https://ubuntu.com/server/docs/how-to/software/automatic-updates/) |
| Chống dò SSH | Không thấy fail2ban, sshguard hay CrowdSec chạy. Chưa xác minh giới hạn ở firewall hoặc nhà cung cấp. | Cổng SSH còn truy cập được từ ngoài và chưa xác minh có giới hạn số lần dò. | Ưu tiên khóa SSH và giới hạn nguồn truy cập quản trị. Cân nhắc ban hoặc rate limit nếu SSH vẫn mở rộng. |
| Docker và file môi trường | `shin` thuộc nhóm Docker. Socket Docker mode 660, sở hữu `root:docker`. `.local/` mode 700. Cả 10 file môi trường tìm được trong `.local/`, gồm bản sao, đều mode 600. Chỉ kiểm metadata quyền. | Quyền truy cập socket Docker tương đương quyền quản trị host. | Giữ số tài khoản có quyền Docker ở mức cần thiết. |
| Container root và bind cổng | UID hiệu lực của PID 1 là 0 ở edge, web học viên và Studio. API và storage dùng UID 1000, PostgreSQL dùng UID 70. Cả sáu container Seafood Deck có `privileged=false`. Chỉ edge publish 80/TCP, 443/TCP và 443/UDP. Hai container stack khác có PID 1 chạy UID 0 và không publish cổng. | Các dịch vụ Caddy chạy bằng UID 0, gồm edge nhận kết nối từ ngoài. | Rà quyền của Caddy, ưu tiên edge. Thử cấu hình chạy non-root trên môi trường thử nghiệm trước khi đưa lên VPS. [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/) |

Chưa thay đổi cấu hình, firewall, SSH, cron, dữ liệu hay container trên VPS.

### E. Kiểm kê Docker trước khi dọn

Kiểm lúc 10:40 giờ Việt Nam. Ổ hệ thống còn 26 GB, đang dùng 45%.

| Image | Tag đang chạy | Tag rollback liền trước |
| --- | --- | --- |
| `seafoodeck-api` | `main-20261204-e48ca3e` | `main-20261204-8e3d45d` |
| `seafoodeck-web-learner` | `main-20261204-e48ca3e` | `main-20261204-8e3d45d` |
| `seafoodeck-web-studio` | `main-20261204-e48ca3e` | `main-20261204-8e3d45d` |
| `seafoodeck-edge` | `main-20261204-8e3d45d` | `main-20261204-8e3d45d` |

Giữ các image trên. Cả bốn image rollback trong `.local/deploy-backups/before-lookalike-20261204T091607Z` còn trên VPS. Các tag cũ dưới đây cũng còn được backup cấu hình tham chiếu và cần giữ.

| Image | Tag cũ cần giữ |
| --- | --- |
| `seafoodeck-api` | `demo-ready-20261130-3518fa7`, `phase3-20261127-a92fc0e`, `phase3-20261130-d72f96a` |
| `seafoodeck-web-learner` | `curated-demo-20261130-9f148fd`, `demo-ready-20261130-3518fa7`, `phase3-20261127-r3`, `phase3-20261130-d72f96a`, `voice-20261130-ff35e7f` |
| `seafoodeck-web-studio` | `phase3-20261130-d72f96a` |

Ba container dừng đều thoát với mã `0`. Giữ `seafoodeck-pilot-migrate-1`, `seafoodeck-pilot-storage-config-1` và `seafoodeck-web-1`. Web cũ còn tham chiếu image GHCR và hai volume Caddy. Giữ image không tag `b0f9560a2de0` vì chưa xác định được nguồn. Cả 10 volume đều có container tham chiếu, kể cả container dừng. Giữ nguyên các volume, gồm `db`, `storage` và `storage-config`.

| `docker system df` toàn VPS | Tổng | Đang dùng | Dung lượng | Ước tính thu hồi |
| --- | ---: | ---: | ---: | ---: |
| Image | 36 | 10 | 6,345 GB | 202 MB |
| Container | 12 | 9 | 7,229 MB | 2,761 MB |
| Volume | 10 | 10 | 149,1 MB | 0 B |
| Build cache | 0 | 0 | 0 B | 0 B |

**Đề xuất xóa có điều kiện.** Hai tag trong lệnh dự kiến dưới đây không có container tham chiếu và chưa thấy trong các backup cấu hình đọc được.

**Rủi ro.** Thư mục `/opt/seafoodeck-pilot/_backups` chỉ root đọc được. Nếu backup tại đó còn tham chiếu hai image, xóa tag có thể ảnh hưởng khả năng rollback. Dung lượng Docker ước tính thu hồi ở bảng trên là tổng của cả VPS.

**Việc chủ dự án cần làm.** Đối chiếu `_backups` với quyền đọc phù hợp. Chỉ duyệt lệnh sau khi xác nhận backup không tham chiếu hai image. Chưa xóa tài nguyên nào.

```sh
docker image rm \
  seafoodeck-web-learner:phase3-20261127-a92fc0e \
  seafoodeck-web-learner:phase3-20261127-r2
```

## Sao lưu và quay về bản `17865ab`

Bản sao lưu trước khi lên `bcee224` nằm ở `/opt/seafoodeck-pilot/.local/deploy-backups/before-bcee224-20261209T081051Z`. Có `db.dump` (189.678 byte), danh mục `pg_restore --list` đọc được (130 dòng), danh sách image đang chạy và file `image-refs.env` chứa tham chiếu image. Kiểm SHA-256 thành công. Sao lưu PostgreSQL khi API đang chạy.

Nếu cần quay về, từ `/opt/seafoodeck-pilot` khôi phục riêng `LEARNER_IMAGE_REF` từ bản sao rồi tạo lại web học viên trước. Khi web healthy, khôi phục riêng `API_IMAGE_REF` và tạo lại API. Dùng hai lệnh Compose dưới mục quay về bản 04/12 theo đúng thứ tự. Cả hai image quay về dùng tag `main-20261209-17865ab`. Kiểm lại sáu dịch vụ, hai domain và release nội bộ 107 mục. Không chạy migration khi quay về.

## Sao lưu và quay về bản 04/12/2026 sau đợt `17865ab`

Bản sao lưu ở `/opt/seafoodeck-pilot/.local/deploy-backups/before-17865ab-20261209T064155Z`. Có `db.dump` (187.622 byte), danh mục `pg_restore --list` đọc được (130 dòng), danh sách image đang chạy và file `image-refs.env` chỉ chứa tham chiếu image. Kiểm SHA-256 thành công. Sao lưu PostgreSQL khi API đang chạy.

Nếu phải quay về bản 04/12, thực hiện từ `/opt/seafoodeck-pilot`:

1. Khôi phục riêng `LEARNER_IMAGE_REF` từ file tham chiếu đã sao lưu vào `.local/pilot.env`, rồi tạo lại web học viên và đợi healthy.

   ```sh
   docker compose --env-file .local/pilot.env --project-directory . -f deploy/compose.pilot.ghcr.yaml up -d --no-deps --no-build web-learner
   ```

2. Khôi phục riêng `API_IMAGE_REF` từ cùng bản sao, rồi tạo lại API và đợi healthy.

   ```sh
   docker compose --env-file .local/pilot.env --project-directory . -f deploy/compose.pilot.ghcr.yaml up -d --no-deps --no-build api
   ```

3. Kiểm lại sáu dịch vụ healthy, cả hai domain trả HTTP `200` và release nội bộ vẫn có 107 mục. Bản quay về đã hỗ trợ thang ôn đến 60 ngày. Không chạy migration hay hạ bậc ôn cho lần quay về này.

## Sao lưu và quay về bản trước ngày 04/12/2026

Bản sao trước triển khai ở `/opt/seafoodeck-pilot/.local/deploy-backups/before-lookalike-20261204T091607Z`. Thư mục chứa dump PostgreSQL, danh mục khôi phục đã kiểm đọc, tham chiếu image cũ và kết quả đối chiếu release.

Nếu cần quay về bản trước:

1. Hạ các bậc ôn 4 và 5 trước khi chạy bản cũ, theo [mục Thang ôn mới](DEPLOY_RELEASE_20261130.md#thang-ôn-mới-1-3-7-14-30-60-ngày).

   ```sql
   UPDATE "ReviewProgress" SET stage = 3 WHERE stage > 3;
   ```

2. Khôi phục tham chiếu image của hai web và API từ bản sao. Tạo lại web học viên và Studio trước, rồi tạo lại API. Kiểm tra dịch vụ healthy và hai domain trả 200 theo [hướng dẫn quay lại](DEPLOY_RELEASE_20261130.md#6-quay-lại-nếu-cần).
