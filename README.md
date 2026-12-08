# MedABE (KSK) — hồ sơ khám sức khoẻ mã hoá bằng CP-ABE

> **Đồ án nghiên cứu / demo.** Mọi dữ liệu trong repo và trong test là **dữ liệu giả**. Đây không phải hệ thống y tế để dùng thật.

## Dự án làm gì

Hồ sơ khám sức khoẻ (hành chính, lâm sàng theo khoa, ảnh nhiều vùng) được **mã hoá ở máy người dùng**. Máy chủ và CSDL chỉ giữ **bản mã**.
Ai mở được hồ sơ do **thuộc tính của tài khoản** quyết định (vai trò, khoa, "là tác giả", "vừa xác thực MFA"), chứ không chỉ do một câu lệnh `if` ở máy chủ.

- Mã hoá thuộc tính **CP-ABE** (Rouselakis–Waters 2015, BLS12-381), khoá cấp bởi **3 nút, cần 2 nút đồng thuận**.
- ABE chỉ **bọc khoá dữ liệu**; nội dung mã bằng **AES-256-GCM**.
- Ví dụ policy cho một bản ghi lâm sàng khoa Mắt:
  `Author:<người nhập> OR (Role:BacSi AND Khoa:Mat) OR (Role:GiamSat AND Auth:MFA)`
- Một ảnh y khoa được **cắt theo vùng, mỗi vùng thuộc một khoa**: bác sĩ khoa nào chỉ ghép được vùng của khoa mình.

## Nên đọc theo thứ tự này

1. [`BAO_CAO_THUC_NGHIEM_ABE.md`](BAO_CAO_THUC_NGHIEM_ABE.md) — báo cáo đầy đủ: ABE giải thích bằng hồ sơ mẫu, luồng trước/sau ABE, so sánh với hệ thống thông thường, thuộc tính, policy động, các kịch bản, điểm yếu đã tìm và đã vá, kết quả đo.
2. [`KICH_BAN_ABE_TIEU_BIEU.md`](KICH_BAN_ABE_TIEU_BIEU.md) — các kịch bản tiêu biểu.
3. `security/src/abe/rw15.ts` — phần đầu file mô tả lược đồ và khoá sinh ngưỡng.

## Cấu trúc thư mục

| Thư mục | Nội dung |
|---|---|
| `security/src/abe/` | Lõi mật mã: CP-ABE, LSSS, policy |
| `security/src/client/` | `MedClient` (đăng nhập, xin khoá, mã hoá/giải mã, bọc lại khoá), ảnh theo vùng, chính sách phía client |
| `security/src/authority/`, `deploy/` | Nút cấp khoá, dựng máy chủ demo/thử nghiệm |
| `security/src/byt/` | Cổng liên thông Bộ Y tế (mô phỏng) |
| `security/storage/` | Máy chủ **Spring Boot (Java 25)**: kho bản mã, tài khoản, kiểm quyền, epoch, nhật ký |
| `app/web/` | App nhân viên (React + Vite) |
| `app/parent/`, `app/research/`, `app/desktop/`, `app/mobile/` | App tra cứu, giao diện đối chiếu A/B, đóng gói desktop/mobile |
| `app/test-ui/` | Kịch bản demo và kiểm tra giao diện (puppeteer) |
| `launcher/`, `*.cmd` | Script khởi động trên Windows |

## Chạy thử

Cần **Node 24**, **JDK 25** (Windows là môi trường đã kiểm; một số script là `.cmd`/`.ps1`).

```bash
npm install
cd security/storage && ./mvnw -DskipTests package && cd ../..   # lần đầu cần mạng
npm run web:build
```

Mỗi test tự dựng **máy chủ tạm** (Spring HTTPS + 3 nút), không cần cấu hình thêm. Nên chạy **từng file**:

```bash
npx vitest run security/src/client/abe-chinh-sach-dong.e2e.test.ts   # hạn chế tài khoản, thu hồi, khoá cũ
npx vitest run security/src/client/abe-doi-chung-anh.e2e.test.ts     # ảnh chia theo khoa, so với đối chứng
npx vitest run security/src/client/abe-truyen-tai.e2e.test.ts        # HTTP/HTTPS từng chặng
npx vitest run security/src/client/abe-pha-hoai-header.e2e.test.ts   # thử phá hoại header khoá chung
```

Máy chủ demo bấm-là-chạy (Windows): `Chay-Demo-KSK-Moi.cmd`, rồi mở `http://localhost:5180`. Mật khẩu quản trị lần đầu được sinh vào `data-research/` (thư mục này không đưa lên git).

> Chạy toàn bộ `vitest` song song trên máy yếu có thể làm vài test hết giờ; chạy từng file hoặc thêm `--no-file-parallelism`.

## Ảnh mẫu để chạy thử (10 người mỗi loại)

Bộ ảnh mẫu nằm ở thư mục [`du-lieu-anh-mau/`](du-lieu-anh-mau/) (khoảng 260 MB, toàn bộ là ảnh công khai CC BY 4.0 của người lạ, đã ẩn danh):

| Thư mục | Nội dung |
|---|---|
| `du-lieu-anh-mau/UPENN-GBM-00001` … `UPENN-GBM-00010` | MRI não DICOM của **10 bệnh nhân** (mỗi người 2 chuỗi: FLAIR và T1 sau tiêm thuốc) |
| `du-lieu-anh-mau/anh-mat/` | **10 ảnh mặt** chính diện (dùng để thử tự chia vùng theo khoa) |
| `du-lieu-anh-mau/xquang-rang/` | **10 phim X-quang răng** toàn hàm |

Muốn nạp MRI vào máy chủ demo: đặt `UPENN_OUT=du-lieu-anh-mau` rồi chạy `npx tsx app/test-ui/anh-upenn-demo.ts` (thêm `--ke-hoach` để chỉ xem kế hoạch). Ảnh mặt và X-quang tải lên bằng giao diện (tab **Ảnh CT/MRI**). Hướng dẫn từng bước, nguồn và cách trích dẫn: [`du-lieu-anh-mau/README.md`](du-lieu-anh-mau/README.md).
Bộ đầy đủ (hàng chục GB) **không** nằm trong repo; link tải ở cuối file hướng dẫn đó.

## Không nằm trong repo

Dữ liệu chạy (`data-research/`), danh sách tài khoản mẫu kèm mật khẩu (`TAI_KHOAN_NHAN_VIEN_DEMO.md`), bản đóng gói đầy đủ (`release/`), bộ ảnh y khoa đầy đủ (chỉ có 10 người mẫu ở trên).
Bí mật MFA và khoá quản trị của môi trường demo (`.demo-mfa.json`, `data-demo/admin-secrets.json`) **không còn được theo dõi** trong git; các commit cũ vẫn chứa chúng nên hãy coi là đã lộ và tạo lại (đăng ký lại MFA) nếu từng dùng cho thứ gì ngoài demo cục bộ. Thư mục `data-demo/` (CSDL demo cũ kèm khoá demo của nó) có trong repo chỉ để minh hoạ, coi như công khai. Các bản build (`app/web/dist/`, `security/storage/target/`) được đưa lên để chạy thử không cần dựng lại.
Ảnh chữ ký minh hoạ của bác sĩ (`app/web/src/data/chuky/*.png`, lấy từ danh mục mẫu KSK) **có trong repo**; chữ ký có giá trị trong app là chữ ký số ECDSA, không phụ thuộc vào ảnh này. Mật khẩu của tài khoản mẫu dùng trong test nằm trong mã (`security/src/deploy/research-stack.ts`) — **chỉ để chạy thử**, đừng dùng cho hệ thống thật.

## Tách nút cấp khoá sang máy khác

Mặc định cả 3 nút cấp khoá chạy chung một máy, nên ngưỡng 2-trên-3 chưa có ý nghĩa bảo mật. Để tách (máy chủ chính chỉ được giữ tối đa 1 share):

```bash
# 0) (khuyên dùng) đặt "diaChiCoDinh" = IP LAN/Tailscale của cả hai máy trong data-research/cau-hinh-may-chu.json, chạy lại máy chủ để cấp lại chứng chỉ
# 1) trên máy chủ chính: tạo gói nút (thêm --vung-mang nếu hai máy nối qua Tailscale/VPN/mạng ảo)
npx tsx security/src/deploy/tach-nut.ts --org=SoYTe --dich=E:/GoiNut-SoYTe --may-chu=https://<IP-máy-chủ>:8443 --dung-tls-may-chu --vung-mang=TAILSCALE:100.64.0.0/10
# 2) chép gói bằng USB sang máy kia (Windows: chay-nut.cmd; Linux/macOS: MEDABE_PROJECT_DIR=<thư mục dự án> bash chay-nut.sh), mở cổng 9102
# 3) máy chủ chính: thêm "nutTuXa": {"SoYTe": "https://<IP-máy-kia>:9102"} vào cau-hinh-may-chu.json, đặt cùng MEDABE_NETWORK_ZONES, khởi động lại, thử đăng nhập
# 4) gỡ share khỏi máy chủ chính (chỉ đổi tên, không xoá)
npx tsx security/src/deploy/tach-nut.ts --org=SoYTe --xoa-khoi-may-nay --xac-nhan-nut-moi=https://<IP-máy-kia>:9102
```

Lưu ý: máy ảo trên cùng máy vật lý **không** tính là máy riêng (người có quyền trên máy thật đọc được ổ đĩa ảo). Nút chỉ nhận request từ loopback, từ cùng subnet của card mạng thật, hoặc từ vùng khai báo trong `MEDABE_NETWORK_ZONES` (card Tailscale/VMware bị bỏ qua), nên quên `--vung-mang` sẽ gặp `403 LAN_ONLY`.

Gói nút chỉ chứa **token riêng của nút đó** (`MEDABE_NODE_TOKEN`, bằng HMAC của token dịch vụ), không chứa token dịch vụ chính: mất gói thì kẻ lấy được chỉ đổi vé và báo sự kiện được dưới tên đúng nút đó, không đổi vé thay nút khác, không đọc được bằng chứng và không đổi được địa chỉ truy cập từ xa. Gói tạo **trước** thay đổi này vẫn chứa token chính: hãy tạo lại gói và xoá bản cũ. Gói vẫn chứa share nên vẫn phải giữ bí mật.

## Nút độc lập (vá W9, tùy chọn)

Mặc định nút tin backend về "ai là ai, được quyền gì". Với chế độ **nút độc lập** (`NODE_STRICT_GRANTS=1`) mỗi nút tự kiểm tra, không dựa vào lời backend:

- Nút tự xác minh chữ ký ECDSA P-256 của **khoá thiết bị đã ghim** trên vé (không đúng ⇒ `403 POP_INVALID_AT_NODE`) và chống dùng lại vé (`JTI_REPLAY`).
- Nút giữ **sổ riêng** (người, thiết bị, thuộc tính) do **quản trị nút** duyệt. Người, thiết bị hoặc thuộc tính **mới** vào hàng chờ (`403 NODE_APPROVAL_PENDING`); backend khai thêm thuộc tính thì nút vẫn chỉ cấp phần đã duyệt.
- Cần ≥ 2/3 nút duyệt thì người dùng mới nhận đủ khoá, nên "hai nút phải đồng ý" có nghĩa thật khi các nút ở các nơi khác nhau.

```bash
# tạo gói nút ở chế độ độc lập (quản trị nút tự đặt NODE_ADMIN_TOKEN >= 16 ký tự trên máy của họ, không gửi cho máy chủ chính)
npx tsx security/src/deploy/tach-nut.ts --org=SoYTe --dich=E:/GoiNut-SoYTe --may-chu=https://<IP-máy-chủ>:8443 --dung-tls-may-chu --nut-doc-lap
# trên máy nút (hoặc máy nào tới được nút): xem hàng chờ, duyệt, xem sổ, thu hồi
npx tsx security/src/deploy/nut-duyet.ts --nut=https://<IP-nút>:9102 --ca=ca.pem --token=<NODE_ADMIN_TOKEN> danh-sach
npx tsx security/src/deploy/nut-duyet.ts --nut=... --ca=... --token=... duyet <mã>
npx tsx security/src/deploy/nut-duyet.ts --nut=... --ca=... --token=... so
npx tsx security/src/deploy/nut-duyet.ts --nut=... --ca=... --token=... thu-hoi <gidRef> [--attr=Role:BacSi | --thiet-bi=<mã thiết bị>]
```

Giới hạn còn lại: (1) chỉ duyệt khi đã xác minh người thật bằng kênh **ngoài** (danh sách nhân sự, gọi điện, đối chiếu mã thiết bị); duyệt bừa thì chế độ này không giúp gì; (2) kẻ có cả thiết bị đã duyệt lẫn phiên đăng nhập của người dùng vẫn lấy được khoá như người đó; (3) tốn công vận hành vì mỗi nút duyệt riêng; (4) đã kiểm bằng test đơn vị và e2e với Spring thật (3 nút trong một tiến trình, có chạy CLI qua HTTPS), **chưa** thử trên nhiều máy thật.

## Agent chống tấn công web và cảnh báo khẩn

Máy chủ tự **phát hiện → chặn → khoá địa chỉ → báo cho người vận hành**. Bật sẵn, không cần cài gì thêm. Đây là agent **theo luật**, không dùng AI/mô hình ngôn ngữ và không gửi dữ liệu ra ngoài để phân tích.

| Việc | Chi tiết |
|---|---|
| Phát hiện theo mẫu | Chèn SQL, XSS, đọc tệp ngoài thư mục, chèn lệnh, Log4Shell, Spring4Shell, dò tệp bí mật (`/.env`, `/wp-login.php`…), công cụ quét (sqlmap, nikto, nmap…). Luật nằm trong `security/storage/src/main/resources/web-guard-rules.json` |
| Phát hiện theo hành vi | Dò mật khẩu (12 lần sai/5 phút), bị từ chối dồn dập, quét đường dẫn (30 lần 404/phút), gửi quá nhanh (600 yêu cầu/10 giây) |
| Bảo vệ | Từ chối yêu cầu (`403`); khoá IP 15 phút → 60 phút → 24 giờ nếu tái phạm. Không bao giờ khoá chính máy chủ (loopback), IP trong danh sách cho phép và thành phần nội bộ có token |
| Nơi canh | API (Spring), ba cổng giao diện web và cổng truy cập từ xa (Internet) |
| Báo khẩn | Cửa sổ + âm thanh trên máy chủ; **Telegram** (tới điện thoại) hoặc webhook Slack/Discord; tệp `data-research/canh-bao.log`; đèn đỏ trong màn Quản trị |
| Quản trị | Tab **Bảo vệ web**: xem địa chỉ bị khoá, mở khoá, xem phát hiện gần đây, gửi cảnh báo thử |

```bash
npm run canhbao:cauhinh   # nhận cảnh báo trên điện thoại: tạo bot ở @BotFather, dán token, bấm START trên bot; xong khởi động lại máy chủ
npm run thu:tancong       # diễn tập: gửi vài mẫu tấn công vào chính máy chủ của bạn (chỉ nhận localhost/mạng nội bộ)
```

Tin gửi ra ngoài chỉ gồm loại sự cố, IP nguồn và giờ (không có dữ liệu bệnh nhân, không có nội dung yêu cầu). Nhiều phát hiện từ cùng một IP được gộp: tối đa 1 tin mỗi 5 phút cho mỗi IP và 20 tin mỗi giờ. Đổi chế độ trong `data-research/cau-hinh-may-chu.json`: `"baoVeWeb": {"cheDo": "block" | "monitor" | "off", "choPhep": ["192.168.1.10"]}`.

Giới hạn: xét đường dẫn, tham số, tiêu đề và các ô chữ tự do trong thân JSON (tối đa 64 KB; ảnh, bản mã và tệp lớn không xét); kiểu tấn công mới hoặc lạm dụng đúng quyền sẽ lọt; không chống được tấn công từ chối dịch vụ ở tầng mạng; nhiều người chung một IP (NAT) có thể bị khoá chung; Telegram cần Internet. Lệnh khoá được lưu lại nên khởi động lại không mất; khoá quá 50 địa chỉ trong 10 phút thì ngừng khoá thêm và báo người vận hành. Kênh Telegram mới kiểm bằng **máy chủ Telegram giả**, chưa gửi thật; việc khoá IP mới kiểm bằng IP giả lập, **chưa** thử từ máy thứ hai thật.

## Hệ nhiều agent: quyền, phê duyệt, giới hạn, điều kiện dừng

Máy chủ có 6 agent. Mọi thao tác của agent đi qua **một cửa kiểm soát** trong mã (`security/storage/src/main/java/com/medabe/storage/agent/AgentGovernor.java`): kiểm quyền, giới hạn số lượt, trạng thái tắt/dừng, rồi ghi nhật ký. Chỉ agent phân tích có thể dùng mô hình AI; các agent còn lại chạy theo luật.

| Agent | Tác vụ | Được làm gì | Ai phê duyệt |
|---|---|---|---|
| Điều phối | Gom dấu hiệu thành sự cố, báo khẩn, nêu đề xuất | Đọc sự kiện/nhật ký, ghi sự cố, cảnh báo, đề xuất | Không đổi gì trong hệ thống |
| Canh gác web | Chặn tấn công web | Từ chối yêu cầu, khoá IP tối đa 24 giờ | Tự động; quản trị mở khoá được |
| Bảo vệ thiết bị | Chặn thiết bị bất thường | Khoá thiết bị, tắt đăng ký tự do | Tự động; quản trị mở lại |
| Giám sát toàn vẹn khoá | Tìm người vừa bọc lại khoá khi có người không giải mã được | Đọc lịch sử bọc lại (không đọc được bệnh án), đề xuất | Không tự sửa |
| Phân tích (AI hoặc luật) | Giải thích sự cố, gợi ý một hành động trong danh sách | Gửi dữ liệu **đã che** cho mô hình, đề xuất | Chỉ gợi ý |
| Ứng phó | Thực thi việc đã duyệt | Khoá IP 7 ngày, hạn chế tài khoản, khôi phục khoá header/bản ghi, tắt truy cập từ xa | **Quản trị duyệt từng việc, kèm lý do** |

- Không agent nào được đọc/giải mã bệnh án, đổi chính sách ABE, cấp khoá, xoá dữ liệu, tạo tài khoản hay chạy lệnh hệ điều hành.
- Giới hạn mặc định: 60 sự cố và 20 đề xuất mỗi giờ; 10 hành động đã duyệt mỗi giờ; 20 lượt khoá thiết bị mỗi giờ; AI 20 lượt/giờ, 100 lượt/ngày, 200 000 token/ngày; đề xuất hết hạn sau 24 giờ (đổi bằng các biến `MEDABE_AGENTS_*`).
- **Dừng khẩn cấp**: các agent chỉ còn theo dõi và cảnh báo; địa chỉ đang bị khoá được thả; không gọi AI, không thực thi đề xuất.
- Màn **Quản trị → Agent**: duyệt/từ chối đề xuất, xem sự cố, bật/tắt từng agent, xem nhật ký (kèm câu lệnh đã gửi cho AI, số token), tải bản khai báo agent (`.md`) sinh từ đúng các giới hạn đang chạy và số đo trong CSDL.

```bash
npm run agent:baocao                 # xuất bản khai báo agent (khi máy chủ đang chạy)
npm run agent:dung                   # dừng khẩn cấp mọi agent
npm run agent:chay -- "lý do"        # cho chạy lại
```

Mô hình AI **tắt mặc định**. Bật bằng biến môi trường `MEDABE_AI_ENABLED=true` và `GEMINI_API_KEY` trước khi chạy máy chủ (dữ liệu sự cố đã che địa chỉ/tài khoản/mã sẽ được gửi tới Google). Chưa bật thì agent phân tích dùng luật viết sẵn. Phần gọi AI mới kiểm bằng **mô hình giả**, chưa chạy với khoá API thật.

## Phụ thuộc và tiêu đề bảo mật

- Lỗ hổng đã công bố trong thư viện: ngày 06/12/2026 đã nâng phiên bản để `npm audit` báo 0 lỗi ở cả dự án chính lẫn `app/mobile`, và nâng Spring Boot 4.1.1 → 4.1.3 (Tomcat 11.0.27, Jackson 3.1.8). Chạy lại `npm run security:audit` trước mỗi lần phát hành; lỗ hổng mới được công bố liên tục. Phía Java **chưa** quét bằng công cụ CVE (như OWASP Dependency-Check), mới chỉ lên bản vá mới nhất của Spring Boot.
- Mọi phản hồi của API và của nút cấp khoá có `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` và CSP `default-src 'none'`. Cố ý **không** đặt HSTS vì HSTS gắn với tên máy, sẽ ép cả giao diện HTTP loopback của máy chủ sang HTTPS và làm hỏng nó.
- Bản đóng gói trong `release/` (không nằm trong repo) được dựng **trước** đợt nâng cấp này, vẫn chứa Electron cũ: phải đóng gói lại thì bản phát cho người dùng mới được vá.

## Giới hạn đã biết

Khoá/bản mã đã sao chép vẫn mở được dữ liệu cũ (đặc tính của ABE); app web từ máy khác được chuyển sang HTTPS (cổng 5443) và có SRI + CSP, nhưng từ chính máy chủ vẫn dùng HTTP loopback; mặc định 3 nút cấp khoá chạy chung một máy (có công cụ tách ở mục trên, chưa kiểm chứng trên nhiều máy thật).
**Khoá bọc rác** (W8): máy chủ không có khoá giải mã nên ngay sau khi epoch đổi, người đọc đầu tiên vẫn có thể ghi khoá hỏng; lúc khác thì bị từ chối. Chỉ phát hiện khi người khác mở không được, rồi quản trị duyệt khôi phục (tab *Agent*).
**Nút cấp khoá tin đánh giá của backend** (luồng nghiên cứu, W9): **mặc định** nút vẫn cấp đúng danh sách thuộc tính mà backend trả về, nên tách nút chỉ chống được việc đánh cắp share/ổ đĩa ở một nơi, **không** chống được kẻ chiếm chính backend. Đã có chế độ vá **tùy chọn, mặc định tắt**: *nút độc lập* (`--nut-doc-lap`, xem mục dưới). Chi tiết và cách tái hiện: mục 9 và 13.4 của báo cáo.
