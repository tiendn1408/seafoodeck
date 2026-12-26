# Seafood Deck

Bản demo học viên đã lên VPS ngày 20/11/2026: tài khoản, đổi mật khẩu lần đầu, học, tổng kết và tiến độ server. Xem [bản phát hành và biên bản VPS](docs/DEPLOY_LEARNER_DEMO_20261120.md). **Ngày 26/11/2026 VPS đã lên 2.5e**: màn quản lý học viên, quản trị người dùng và app Studio riêng cho nhân sự ở host `seafoodeckstudio.tiendn.io.vn`, tầng web tách ba container (xem [DEPLOY_STUDIO_HOST.md](docs/DEPLOY_STUDIO_HOST.md) và [DELIVERY_25E.md](docs/DELIVERY_25E.md)). Giọng máy trên thiết bị (nút "Nghe" với nhãn "Giọng máy, tham khảo") đã vào `main` nhưng **chưa lên VPS**; sẽ đưa lên một lần cùng phần còn lại của giai đoạn 3. Nội dung public khách còn chờ hoàn thiện.

Ứng dụng học tên và nghiệp vụ thủy hải sản cho người mới vào ngành và nhân viên kinh doanh quốc tế. Bản 0.6 online gồm React/Vite trong `apps/web`, NestJS/Prisma trong `apps/api`, PostgreSQL và S3 riêng. Người học dùng tài khoản hoặc mã mời học thử; quản trị đăng nhập, biên tập → duyệt → xuất bản revision. Các chế độ: Flashcard (3 loài, 9 thẻ), Ghép tên (5 loài qua 3 chặng), Đoán hình (3–5 câu), Dễ nhầm (3–5 câu, đáp án đều là loài họ hàng), HS; tổng kết, ôn lỗi và lịch ôn 1/3/7/14/30/60 ngày.

## Chạy nội bộ

Node 24/npm, Docker Compose, context build từ gốc repo:

```sh
npm ci
node scripts/init-pilot.mjs
docker compose --env-file .local/pilot.env up -d --build
INTERNAL_SEED_COUNT=1000 docker compose --env-file .local/pilot.env --profile internal-seed run --rm seed
```

Mở http://127.0.0.1:18089 (học viên); Studio cho nhân sự ở http://localhost:18090. Lấy mã mời hoặc quản trị từ `.local/pilot.env` riêng; không commit/gửi file này. Seed là lệnh chủ động **chỉ cho kiểm thử nội bộ**, không chạy lúc app khởi động. Bộ mẫu có 6 loài không tôm và 994 dòng SKU tổng hợp để kiểm phân trang; không phải danh mục được khách xác nhận. Ảnh thật tham chiếu chưa duyệt nhận diện; không phát hành public. Ảnh AI 2D chỉ trang trí, không tham gia chấm Đoán hình. Chưa có audio chuyên ngành đã duyệt.

Production không cần seed: tạo env bằng `--production --origin https://...`, chạy migrations rồi `node dist/bootstrap.js` trong API image, nhập danh mục qua quản trị. [Cài VPS/GHCR](docs/DEPLOY_PILOT.md); bản đã nâng trên VPS và cách vận hành hiện tại ở [demo học viên 20/11](docs/DEPLOY_LEARNER_DEMO_20261120.md).

Tách origin nhân sự (phase 2.5e, API): đặt `STUDIO_ORIGIN` (init-pilot tạo `http://localhost:18090` cho local, `--studio-origin` cho production; cổng `STUDIO_WEB_PORT`). Khi đặt, vai trò editor/reviewer/publisher/manager/admin chỉ đăng nhập từ `STUDIO_ORIGIN`, học viên/mã mời chỉ từ `PUBLIC_ORIGIN`; sai origin trả đúng phản hồi sai mật khẩu. Ghi (`POST`...) chấp nhận cả hai origin, CORS S3 liệt kê cả hai. Không đặt: hành vi cũ (một origin cho mọi vai trò). Tầng web là ba container từ một `Dockerfile` (ba target): `edge` (Caddy, duy nhất mở cổng: TLS, header, `/api/*`, proxy S3) chuyển theo host tới `web-learner` (chỉ bản build học viên) hoặc `web-studio` (chỉ bản build Studio). Hai site ở `edge`: app học viên ở `SITE_ADDRESS`, app Studio ở `STUDIO_SITE_ADDRESS` (local `http://localhost:8090` trong container, publish `127.0.0.1:${STUDIO_WEB_PORT}`; không đặt thì Studio không được phục vụ). Host học viên trả 404 như đường không tồn tại cho `/api/v1/admin*`, `/api/v1/manager*` và docs: Caddy gắn header `X-Edge: learner`, API (`apps/api/src/learner-edge.ts`) biến các đường đó thành route không tồn tại. DNS, biến môi trường VPS, kiểm sau deploy và giới hạn: [DEPLOY_STUDIO_HOST.md](docs/DEPLOY_STUDIO_HOST.md). Bàn giao 2.5e (giới hạn: giấu ≠ bảo mật, Studio không có Học, số liệu kiểm thử): [DELIVERY_25E.md](docs/DELIVERY_25E.md).

Nâng cấp VPS từ demo học viên 20/11 lên 2.5c (không có migration mới): [runbook](docs/DEPLOY_UPGRADE_25C.md).

Swagger (`/api/v1/docs`, `/api/v1/openapi.json`) mặc định tắt: API chỉ phục vụ khi biến môi trường `EXPOSE_API_DOCS=true` (chỉ dùng khi chạy local), và ở host học viên chúng luôn trả 404 như đường không tồn tại dù cờ bật (Caddy gắn `X-Edge: learner`, API chặn; host Studio chỉ dựa vào cờ). Đặc tả trong repo: `npm run contract:generate` ghi `docs/api/openapi.json`, không cần cờ.

## Tài khoản học viên (phase 2.5a, API; giao diện từ 2.5b/2.5c)

Quản trị tạo tài khoản `student` (mật khẩu ≥ 8 ký tự) hoặc `manager` ở màn Người dùng của Studio (`#admin/users` trên host Studio, có nhập CSV hàng loạt; từ 2.5e các route này không còn ở host học viên) hoặc qua `POST /api/v1/admin/users`, có thể bật `mustChangePassword`. Tên đăng nhập không phân biệt hoa/thường. Manager xem bảng học viên ở `#manager` (host Studio). Với `student`, mỗi lượt chấm ghi nhật ký và lịch ôn trên server (`/me/home`, `/me/review`, `/me/progress`, `/me/mastery`, `/me/daily`); học viên mã mời không đổi. Từ 2.5b trình duyệt dùng các route này (xem mục dưới). Dựng lại lịch ôn từ nhật ký (chỉ in số lượng):

```sh
docker compose --env-file .local/pilot.env run --rm --no-deps api node dist/rebuild-progress.js
```

Origin học viên của script local: `learner-accounts-check` và `wait-pilot` đọc `PILOT_ORIGIN`, mặc định `http://127.0.0.1:18089` (không lấy từ `PUBLIC_ORIGIN`; đặt `PILOT_ORIGIN` khớp khi dùng cổng khác); `smoke-pilot` đọc `PILOT_ORIGIN`, không có thì lấy `PUBLIC_ORIGIN` trong `.local/pilot.env`, và từ chối chạy khi origin học viên hoặc Studio không phải máy local; `browser-pilot-check` và `resilience-pilot` chỉ lấy `PUBLIC_ORIGIN` trong file đó. Từ 2.5e các lời gọi của admin/manager đi qua origin Studio: `PILOT_STUDIO_ORIGIN`, mặc định `STUDIO_ORIGIN` trong `.local/pilot.env` (`admin-lock-race-check` mặc định `http://localhost:18090`). `npm run test:e2e` dùng `PLAYWRIGHT_BASE_URL` (học viên) và `PLAYWRIGHT_STUDIO_URL` (Studio, mặc định `http://localhost:18090`). Kiểm đầu cuối trên stack local: `node scripts/learner-accounts-check.mjs` (thêm `--stress` để kiểm nộp đồng thời; không in bí mật). Không chạy script này trên VPS/production (nó tạo người dùng QA và đăng/rollback release nội bộ); script từ chối host không phải loopback. Mỗi lần chạy để lại người dùng `qa-*`, thêm một release nội bộ vào lịch sử (tổng quan quản trị luôn liệt kê release hiện hành, kể cả khi cũ hơn 20 release gần nhất) và đăng nhập khoảng 11 lần, nên thường cần `docker compose --env-file .local/pilot.env restart api` giữa các lần chạy. Chi tiết: [DELIVERY_25A.md](docs/DELIVERY_25A.md). Bản 2.5a có migration mới (`202611190001_learner_accounts`, rồi `202611200001_username_ci` ở đầu 2.5c; VPS đã chạy cả hai ngày 20/11): sao lưu DB trước khi nâng cấp VPS. Phần còn lại của 2.5c không thêm migration.

**Quyền riêng tư (đăng ký bằng email, tùy chọn, mặc định tắt).** Khi `SELF_SIGNUP=on`, email của học viên được lưu làm tên đăng nhập và gửi qua Resend để nhận mã; xóa tài khoản xóa email đó. Cách bật, thử gửi thư và giới hạn: [docs/DEPLOY_PILOT.md](docs/DEPLOY_PILOT.md), mục "Đăng ký học viên bằng email".

## Web học viên trên tài khoản (phase 2.5b)

Trang mở bằng form tài khoản học viên. Tiến độ của học viên tài khoản nằm trên server: Trang chủ, Ôn tập, Tiến độ, Thành tích và mức nhớ ở Thư viện đều đọc `/me/*`; trình duyệt không còn sổ tiến độ cục bộ. Nút "Học thử bằng mã mời" giữ luồng mã mời cũ, với Trang chủ rút gọn và không lưu tiến độ. Tài khoản phải đổi mật khẩu chỉ vào được màn đổi mật khẩu. Web này cần API cùng bản (2.5a trở lên, kèm các sửa API của 2.5b): nâng cấp web và API cùng lúc, sao lưu DB trước. `npm run test:e2e` chạy với stack local, tạo các học viên `qa-e2e-*` qua API quản trị (mật khẩu ngẫu nhiên, không in) và để chúng lại trong DB local. Chi tiết: [DELIVERY_25B.md](docs/DELIVERY_25B.md).

## Quản lý và quản trị người dùng (phase 2.5c)

Quản trị có tab "Người dùng" (`#admin/users`): tạo (mật khẩu tự nhập hoặc tạo tự động, hiện một lần), khóa/mở khóa (khóa thu hồi phiên ngay), đặt lại mật khẩu (mật khẩu tạm, buộc đổi), xóa có xác nhận và tạo hàng loạt học viên từ CSV (xem trước rồi mới tạo). Manager (và admin) xem bảng học viên ở `#manager` (đang học, đã vững, mức nhớ, lần học cuối, quá hạn, phiên 7 ngày; lọc, sắp xếp, xuất CSV có BOM) và chi tiết chỉ đọc của từng học viên; manager không thấy nhân sự hay mật khẩu. Không có nhóm/đội. `npm run test:e2e` tạo thêm các tài khoản `qa-*` (cả manager và editor) trong DB local; `scripts/admin-lock-race-check.mjs` kiểm hai quản trị khóa nhau trên Postgres thật (chỉ local). Không chạy hai thứ này trên VPS. Chi tiết, số liệu kiểm thử và lỗi đã biết: [DELIVERY_25C.md](docs/DELIVERY_25C.md); nâng cấp VPS: [DEPLOY_UPGRADE_25C.md](docs/DEPLOY_UPGRADE_25C.md).

## Góp ý và báo cáo gộp

Học viên có tài khoản và khách thử bằng mã mời gửi góp ý bằng nút **"Góp ý"** trong app học viên (loại Lỗi, Nội dung sai hoặc Ý kiến; tối đa 1000 ký tự, 10 góp ý mỗi giờ mỗi phiên đăng nhập, và tối đa 200 góp ý mỗi giờ cho toàn hệ thống để chặn gửi tràn). App tự đính kèm trang đang xem, thiết bị, cỡ màn hình và, khi đang làm bài, mã phiên, mã câu hỏi và dòng đầu của đề (không bao giờ kèm đáp án). Khi câu hỏi còn trong phiên của chính người gửi, server tự thêm tên mục (`itemLabel`) và mã mục (`targetId`) để biết góp ý nói về mục nào sau khi phiên đã hết hạn; app không tự đặt được hai khóa này. Ở Studio chỉ manager và admin thấy hai tab mới; nhân viên nội dung (editor, reviewer, publisher) không thấy.

- **Góp ý** (`#feedback`): mới nhất trước, lọc Mới / Đã xem / Tất cả, người gửi (tên học viên hoặc "Khách thử"), loại, nội dung (hiện đúng nguyên văn, không chạy HTML), trang và ngữ cảnh (dòng "Mục" là tên mục do server xác định, mã mục ở dòng nhỏ bên dưới); nút "Đã xem" và "Bỏ đánh dấu".
- **Báo cáo** (`#report`): chọn 7 ngày, 30 ngày (mặc định) hoặc tất cả; dải số gồm học viên có học trong 7 ngày qua, số phiên và độ chính xác theo kỹ năng; bảng "Các mục hay sai nhất" (mục, kỹ năng, số học viên, số lượt, số sai, tỉ lệ sai; tối đa 50 dòng) và nút "Xuất CSV" (UTF-8 có BOM). Một mục chỉ hiện khi có ít nhất 3 lượt từ 2 học viên khác nhau. Dòng HS hiện dòng đầu của đề hồ sơ (nhãn lưu trong nhật ký là mã đáp án hoặc "Chưa đủ thông tin"); CSV có thêm cột cuối "Mã mục".
  - **Lượt nào được tính:** bảng, số phiên và độ chính xác tính câu trả lời đầu tiên cho mỗi mục trong một phiên học thường (kể cả phiên ôn theo lịch). Không tính phiên "làm lại câu sai", câu bỏ qua, thẻ tự đánh giá và học viên đã khóa. Cùng một học viên làm cùng một mục ở nhiều phiên thường hoặc phiên ôn thì mỗi lần đều được tính (cột "Số học viên" vẫn đếm người đó một lần); Ghép tên tính từng cặp là một lượt.
  - **Học viên có học trong 7 ngày** đếm học viên có ít nhất một câu trả lời không bỏ qua, kể cả lượt làm lại và thẻ tự đánh giá, trong 168 giờ gần nhất tính đến lúc xem. Bảng Học viên tính theo ngày lịch giờ Việt Nam, nên hai số có thể lệch nhẹ.
  - Khách thử gửi được góp ý nhưng không có trong báo cáo (họ không có nhật ký làm bài). Báo cáo không lộ từng học viên; xem từng người ở tab Học viên.
- **Dữ liệu góp ý và thời gian lưu:** mỗi góp ý lưu nội dung, loại, trang đang xem (phần `#…` của địa chỉ), chuỗi trình duyệt (user agent), cỡ màn hình, mã phiên học và mã câu hỏi, dòng đầu của đề, tên mục và mã mục do server xác định, mã băm của phiên đăng nhập (không phải cookie), vai trò, và mã tài khoản nếu là học viên có tài khoản (khách thử không có). Chỉ manager và admin đọc được. Góp ý được giữ đến khi admin tự xóa dòng trong bảng `Feedback` của cơ sở dữ liệu; app chưa có nút xóa hay tự xóa theo hạn. Xóa tài khoản học viên **không** xóa góp ý của họ: dòng vẫn còn và hiện là "Học viên (tài khoản đã xóa)". Đây là hành vi hiện có, chủ dự án quyết định có cần đổi hay không.

## Giọng máy trên thiết bị

Hồ sơ loài và mặt sau thẻ ghi nhớ có nút **Nghe** với nhãn "Giọng máy, tham khảo" cho tên tiếng Anh, tiếng Nhật và tên khoa học. Giọng này do chính trình duyệt đọc (Web Speech API), ứng dụng không gọi mạng; riêng một số giọng "Google …" trên Chrome máy tính do trình duyệt đọc qua mạng. Giọng không được lưu thành bản thu và không phải bản thu đã duyệt. Nút chỉ hiện khi thiết bị có giọng phù hợp; nếu không có, nút ẩn đi. Khi một tên đã có bản thu đã duyệt thì chỉ hiện trình phát bản thu đó. Câu hỏi Nghe ưu tiên bản thu đã duyệt; khi chưa đủ bản thu thì dùng giọng máy của thiết bị. Việc tạo giọng trên Studio được hoãn lại, ghi trong `docs/handoffs/2026-11-26-tts-provider-setup.md`.

## Hiệu ứng âm thanh

Tính năng đã làm xong và có test nhưng **TẮT mặc định**: chủ dự án nghe thử ngày 27/11/2026 và thấy âm chưa đủ hay, nên ẩn đi, giữ mã để bật lại và cải thiện khi khách hàng cần. Khi tắt không có nút loa, không có âm nào, không tạo `AudioContext`. Để bật, build web với `VITE_SOUND_EFFECTS=on` (đúng chuỗi `on`; với Docker: `--build-arg VITE_SOUND_EFFECTS=on`).

Khi bật: màn học có bốn âm ngắn (dưới 0,5 giây) do trình duyệt tự tạo, không dùng tệp âm thanh: đúng, sai, bỏ qua hoặc tự đánh giá, và kết thúc mẻ. Mặc định bật, âm lượng thấp (25%). Nút loa trên thanh học mở công tắc bật/tắt và thanh âm lượng; thiết lập được nhớ theo từng thiết bị. Hiệu ứng không phát đè lên giọng máy hay bản thu đã duyệt, và không ảnh hưởng điểm số hay lịch ôn. Một phiên đã xong mà mở lại trong cùng lần tải trang, hoặc một màn hình được khôi phục hay dựng lại, có thể phát lại âm "xong phiên" hoặc âm phản hồi. Trên iPhone cũ hơn iOS 14.5 (chỉ có `webkitAudioContext`), tính năng âm thanh bị tắt và nút loa không hiện. Chưa kiểm chứng trong CI: công tắc im lặng của iPhone và độ lớn thực tế trên loa điện thoại.

## Combo

Màn học có **combo** chỉ để hiển thị, không ảnh hưởng điểm số hay lịch ôn. Thanh học hiện một chip combo khi có từ 2 câu đúng liên tiếp; màn tổng kết có dòng "Combo cao nhất". Ở Ghép tên, combo đếm từng cặp và chạy xuyên cả ba chặng. Câu bỏ qua và thẻ tự đánh giá không làm tăng cũng không làm đứt chuỗi; câu chấm tự động sai thì chuỗi kết thúc và chip biến mất, không có thông báo nào. Hiệu ứng xuất hiện tắt khi thiết bị bật "giảm chuyển động".

## Lượt chơi nhanh: Đố nhanh, Dễ nhầm, Nghe

Ba chế độ này chơi theo lượt tối đa 10 câu (ít nhất 3), mỗi câu 4 lựa chọn (3 khi thiếu dữ liệu). **Chạm một lựa chọn là nộp.** Đúng thì tự sang câu sau 1,2 giây; sai thì hiện đáp án, ghi chú nhận diện và chờ "Tiếp".

**Đố nhanh** (thay cho Đoán hình) tự trộn ba dạng câu, mỗi loài hỏi một lần trong lượt:

- **Nhìn hình, chọn tên Việt** và **nhìn hình, chọn tên Anh, Nhật hoặc khoa học**: chỉ hỏi loài có ảnh nhận diện dùng được.
- **Nhìn tên nước ngoài, chọn tên Việt**: loài nào có đủ bốn tên cũng hỏi được.
- **"Kiểu câu"** ngay dưới ô Đố nhanh: Trộn (mặc định; câu nhìn hình nhiều nhất một nửa lượt), Nhìn hình, Nhìn tên. Lựa chọn lưu theo trình duyệt. Hàng này ẩn khi bộ hoặc nhóm chỉ còn một kiểu chơi được.
- **Lịch ôn:** câu hình → tên Việt ghi vào mục nhìn hình. Hai dạng còn lại ghi vào mục ghép tên của ngôn ngữ đó, nên khi đến hạn sẽ lên bảng ghép trong Ôn tập.

Lịch sử và Thành tích ghi "Đố nhanh"; các lượt Đoán hình cũ vẫn ghi "Đoán hình".

- **Đồng hồ:** mỗi câu có **10 giây riêng**, do server giữ. Giờ chỉ chạy khi ảnh đã hiện hoặc giọng đọc/bản thu bắt đầu phát; câu nhìn tên chạy giờ ngay khi hiện; ảnh hay giọng không phát được thì câu đó không tính giờ. Server cho thêm 2 giây bù mạng. Tải lại trang hoặc rời màn giữa câu không dừng đồng hồ của câu đó; câu chưa mở thì chưa mất giờ. Hết giờ thì câu tính sai, hiện đáp án và tự sang câu sau 2,5 giây; hết giờ hai câu liên tiếp thì chờ "Tiếp".
- **Công tắc "Tính giờ"** trên thanh học lưu theo máy, mặc định bật, áp dụng cho lượt mở sau đó. Tắt thì lượt không có đồng hồ và không có điểm tốc độ.
- **Điểm:** đúng được 10 điểm, cộng 1 điểm cho mỗi giây trọn còn lại (tối đa 9). Sai, hết giờ, bỏ qua được 0, không trừ điểm. Server tính và lưu điểm cùng câu trả lời, nên tải lại không mất. Điểm không ảnh hưởng lịch ôn, mức thành thạo, chuỗi ngày hay huy hiệu.
- **Làm lại câu sai:** sau câu cuối, các câu sai và hết giờ được hỏi lại (câu bỏ qua thì không), lựa chọn xáo lại, sai nữa thì quay lại cuối hàng. Phần này không đồng hồ, không điểm, không gửi server và không đổi lịch ôn; nút "Xem tổng kết" thoát bất cứ lúc nào. Tải lại trang trong phần này thì vào thẳng tổng kết.
- **Tổng kết:** tổng điểm, tỷ lệ đúng lần đầu, combo cao nhất, và "Xem lại từng câu" có đáp án, ghi chú, nguồn ảnh. Câu sai được lên lịch ôn; câu chỉ bị hết giờ ghi "Hết giờ · chưa lên lịch ôn". "Chơi lại" mở lượt mới cùng chế độ, giữ kiểu câu, tiếng đọc và nhóm loài của lượt vừa chơi, kể cả sau khi tải lại trang.

**Phiên mở trước khi cập nhật** (sống tối đa 120 phút) giữ màn cũ và quỹ giờ chung cho cả phiên: 15 giây mỗi câu gộp lại, hiện dạng `mm:ss`; hết quỹ thì các câu chưa làm tính là chưa chính xác.

## Học theo nhóm loài

Ô **"Học loài nào?"** ở Trang chủ có ba phần: "Để app chọn", "Cả nhóm" và "Từng loài".

- **Cả nhóm:** cả bảy bài trong "Luyện nghiệp vụ" chỉ hỏi loài của nhóm đó. Đáp án sai có thể lấy từ nhóm khác khi nhóm thiếu loài; riêng Nghe chỉ dùng loài trong lượt. "Thả lưới" và Ôn tập không theo nhóm.
- **Từng loài:** chỉ có tác dụng với Ghép tên và Flashcard.
- **Bài nào mở được và có mấy câu là do API đếm** từ bộ đang xuất bản, cho cả bộ và từng nhóm (`practice` trong `GET /api/v1/catalog/overview`). Bài không đủ dữ liệu ghi "Chưa mở" kèm lý do. Ví dụ nhóm có 2 loài chỉ mở Flashcard.
- **Muốn có nhóm trong danh sách:** gắn nhóm cho loài trong Studio rồi xuất bản. Thêm loài, ảnh nhận diện, bản thu hay hồ sơ HS cũng vậy, Trang chủ tự đổi theo, không cần sửa code. Bộ chưa gắn nhóm nào thì không có phần "Cả nhóm".

## Ghép tên và Flashcard

**Ghép tên:** một lượt là 5 loài (4 hoặc 3 khi bộ học ít loài) qua 3 chặng: tiếng Anh, tiếng Nhật, tên khoa học. Chọn một tên Việt và một tên bên phải là chấm ngay. Cột phải có thêm một tên thừa nên cặp cuối không tự đúng.

- **Lần chọn đầu mới tính** điểm (10 mỗi cặp, tối đa 150 một lượt) và lịch ôn. Chọn sai thì không hiện đáp án, chọn lại đến khi đúng.
- **Hết chặng:** đúng hết ngay lần đầu thì tự sang chặng sau; có cặp sai thì hiện lại các cặp đó và chờ "Tiếp".
- **Tải lại trang** hoặc "Tiếp tục phiên học" giữ các cặp đã ghép, điểm và combo. Bỏ ngang giữa chặng thì chặng đó chưa được ghi.
- **Tổng kết** có bảng 4 tên của các loài trong lượt, "Chơi lại" và "Ôn lỗi" (chỉ hỏi lại các cặp đã sai).
- **Trong Ôn tập**, các mục ghép tên đến hạn cùng ngôn ngữ gom vào một bảng tối đa 5 loài; "Ôn N mục" vẫn đếm theo mục.

**Flashcard:** mở từ Trang chủ là 3 loài × 3 tên = 9 thẻ, xen kẽ loài; mở từ trang một loài là 3 thẻ của loài đó. Chạm đâu trên thẻ cũng lật, chấm "Chưa nhớ" hoặc "Đã nhớ" là sang thẻ kế ngay. Mặt trước chọn được ngay trên màn học và lưu theo máy: "Tên Việt và ảnh" (mặc định), "Chỉ ảnh" (loài chưa có ảnh thì hiện tên Việt), "Tên nước ngoài". Cả ba dùng chung điểm và lịch ôn.

Phiên Ghép tên mở trước khi cập nhật (sống tối đa 120 phút) giữ màn cũ: ghép hết rồi nộp một lần.

## Điểm, cấp, mục tiêu ngày và thưởng thêm

Chỉ có ở tài khoản học viên và chỉ người đó thấy: người học thử bằng mã mời không có, Studio và báo cáo lớp không hiện. Điểm không ảnh hưởng lịch ôn, mức nhớ, chuỗi ngày hay huy hiệu, và không bao giờ bị trừ.

- **Điểm:** 10 điểm mỗi câu đúng ở mọi kiểu bài (Ghép tên tính từng cặp, HS tính theo hồ sơ), cộng điểm tốc độ 0–9 ở lượt chơi nhanh. Flashcard 5 điểm mỗi thẻ đã chấm, nhớ hay chưa nhớ như nhau. Sai, bỏ qua, hết giờ và phần "Làm lại câu sai" được 0. Tổng điểm luôn cộng lại từ nhật ký học, nên các câu đã làm trước bản này cũng có điểm (trừ điểm tốc độ, vì trước đây không lưu).
- **Cấp:** Tập sự 0, Thuyền viên 500, Thủy thủ trưởng 2.000, Thuyền phó 6.000, Thuyền trưởng 15.000 điểm.
- **Mục tiêu ngày:** 10 câu (mặc định), 20 hoặc 30, đổi ở trang Tài khoản. Đếm mọi câu đã trả lời trong ngày theo giờ Việt Nam, đúng hay sai, gồm cả thẻ flashcard và từng cặp ghép; bỏ qua và hết giờ không tính. Đạt mục tiêu không cộng điểm. Chuỗi ngày vẫn chỉ cần 1 câu.
- **Thưởng thêm hôm nay:** tối đa 3 nhiệm vụ tùy chọn mỗi ngày, mỗi nhiệm vụ xong tự cộng 30 điểm. Danh sách chốt ở câu trả lời đầu tiên trong ngày; không làm cũng không mất gì.
- **Hiện ở đâu:** khối "Hôm nay" ở Trang chủ; tổng kết của mọi kiểu bài (điểm của lượt, tổng điểm, mục tiêu, nhiệm vụ và cấp mới đạt trong lượt đó); Tiến độ (cấp và 7 ngày gần nhất).
- **"Câu được chấm"** ở tổng kết và Tiến độ là số khác: chỉ câu máy chấm, không gồm thẻ flashcard tự đánh giá.

## Câu HS nhiều bước

Hồ sơ HS có thể có 1 đến 3 bước dẫn trước bước chọn mã (ví dụ: tươi hay đông lạnh, đã nấu chín chưa, còn vỏ hay đã bóc). Màn học chỉ hiện bước đang làm: chọn một lựa chọn rồi bấm **"Nộp bước"**. Lựa chọn của bước là **cuối cùng**: nộp xong không đổi được (tải lại trang hay bấm lại cũng giữ lựa chọn đầu). Nộp xong bước nào thì bước đó hiện đúng/sai, đáp án đúng nếu chọn sai, và ghi chú **"Bẫy:"** nếu hồ sơ có; ghi chú bẫy chỉ hiện **sau khi nộp bước**, không bao giờ hiện trên đề. Nộp đủ các bước thì mới hiện các mã và nút "Nộp câu trả lời". Cả hồ sơ tính đúng chỉ khi mọi bước đúng và mã đúng; lời giải cuối liệt kê lại từng bước kèm ghi chú bẫy. Lựa chọn chưa nộp của bước được giữ trên máy như câu trả lời nháp, nhưng không tính là đã nộp. Hồ sơ không có bước dẫn chạy như trước. Trong dữ liệu hồ sơ, bước dẫn nằm ở khóa `guideSteps`; khóa `steps` của nội dung cũ (dạng khác) không được đọc.

## Mã HS theo dạng hàng và CITES

Cùng một loài, dạng hàng đổi thì mã HS đổi. Hồ sơ loài có bảng mã 6 số theo từng dạng hàng kèm nguồn, và cho biết loài có trong danh mục CITES hay không; chưa ai kiểm thì ghi "Chưa kiểm CITES cho loài này." Ô **"Đoán mã HS"** ở Trang chủ ra câu hỏi từ chính bảng đó: cho loài và dạng hàng, chọn mã, tối đa 10 câu, không tính giờ, trả lời xong thì chờ "Tiếp" để đọc giải thích. Nhập mã, CITES và nguồn trong form sửa loài ở Studio rồi xuất bản là có thêm câu, không cần sửa code. Bản có mã HS hoặc CITES chỉ duyệt được khi đã đánh dấu "Tôi đã đối chiếu mã HS và CITES với nguồn"; bản nháp trong bộ nội bộ luôn kèm nhãn "Nháp, chưa duyệt". Mã chỉ để học, không dùng khai báo hải quan.

## Nhập dữ liệu prototype

Bộ prototype (100 loài, 5 hồ sơ HS) được nhập thành bản nháp qua script chỉ gọi API quản trị; không ghi thẳng DB. Thông tin nguồn và giới hạn: [docs/sources/prototype-import](docs/sources/prototype-import/README.md).

```sh
# Chạy thử: đăng nhập và tra cứu, không ghi gì
node scripts/import-prototype.mjs --source ../seafood-master-2 --base-url http://127.0.0.1:18089 --dry-run
# Chạy thật vào API đích (mật khẩu quản trị được hỏi lúc chạy, không đưa qua argv/env)
node scripts/import-prototype.mjs --source ../seafood-master-2 --base-url http://127.0.0.1:18089
```

Chạy lên VPS chỉ khi người vận hành quyết định; script không tự chạy ở đó.

## Kiểm tra

```sh
npm test
npm run typecheck
npm run lint
npm run format:check
npm run build
npm run contract:generate
npm run smoke:pilot
npm run test:e2e
node scripts/resilience-pilot.mjs
node scripts/browser-pilot-check.mjs
```

`smoke:pilot` và `learner-accounts-check` cần ảnh API có cờ `current` trong tổng quan quản trị (sau 2.5e); với ảnh cũ hơn chúng báo lỗi, có chủ ý (chỉ chạy local). `browser-pilot-check` cần bản thu QA mà smoke chỉ tải lên khi có file `/tmp/seafoodeck-audio-check.mp3` (MP3 tiếng nói tổng hợp bất kỳ, không phải nội dung khóa học): đặt file đó, chạy smoke rồi mới chạy kiểm trình duyệt. Smoke/E2E/resilience dùng stack Docker nội bộ đã seed 1000 mục và `.local/pilot.env`; có tạo nháp QA, xuất bản tạm một bộ nhỏ có nhóm loài (`scripts/qa-group-deck.mjs`) rồi trả lại bộ cũ, kiểm publish/rollback, dừng/khởi động DB/API. Chỉ chạy ở môi trường kiểm thử. Playwright cần Chromium (`npx playwright install chromium`). `playwright.legacy.config.ts` chỉ dành cho kiểm mốc di chuyển FE cũ, không chạy với API app mới.

Web không chứa catalog/đáp án/ảnh khách. Nội dung và tên đến từ API/DB; byte media ở private S3, signed URL ngắn hạn. API lỗi phải hiển thị lỗi, không dùng fixture dự phòng. `_inbox`, `_outbox`, `_archive`, `_backups`, `.local` không thuộc runtime/image. Dữ liệu mẫu được giữ ở `test-fixtures` để seed kiểm thử, không COPY vào image.

[Hai mốc chuyển monorepo](docs/MONOREPO_MILESTONES.md) · [Đặc tả API](docs/api/openapi.json) · [Báo cáo bàn giao 0.6](docs/DELIVERY_0.6.0.md) · [Giao nhận](docs/FILE_HANDOFF.md) · [Yêu cầu pilot](docs/requirements/Seafood_Deck_Pilot_Implementation_Plan.md)

Baseline 0.5.1 còn tại tag `baseline-0.5.1`; mốc di chuyển web giữ hành vi cũ tại `milestone-1-web-migration`. Dữ liệu lưu trình duyệt của baseline được giữ riêng, không tự nhập thành tiến độ pilot. CI chỉ kiểm thử/build, không deploy VPS.

Phase 2.5d (ma trận vai trò × route, tách bundle admin/manager, màn Tài khoản của manager): [docs/DELIVERY_25D.md](docs/DELIVERY_25D.md).

Phase 2.5e (app Studio cho nhân sự trên host riêng, host học viên không còn dấu vết quản trị): [docs/DELIVERY_25E.md](docs/DELIVERY_25E.md); triển khai: [docs/DEPLOY_STUDIO_HOST.md](docs/DEPLOY_STUDIO_HOST.md).
