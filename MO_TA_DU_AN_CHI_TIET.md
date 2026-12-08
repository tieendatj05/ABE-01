# MedABE / KSK — Mô tả dự án chi tiết (từ đầu đến cuối), trọng tâm là ABE

> **Đồ án nghiên cứu / demo.** Toàn bộ dữ liệu dùng để trình diễn là dữ liệu giả hoặc ảnh công khai. Đây **không** phải hệ thống y tế để dùng thật.
> Tài liệu này tổng hợp từ mã nguồn, các báo cáo có sẵn (`BAO_CAO_THUC_NGHIEM_ABE.md`, `KICH_BAN_ABE_TIEU_BIEU.md`) và các lần chạy thật. Mỗi nhận định ghi rõ là **đã chạy/đã kiểm** hay **suy ra từ thiết kế**.
> Ngày viết: 19/11/2026.

---

## 0. Tóm tắt một trang

| Câu hỏi | Trả lời ngắn |
|---|---|
| Dự án là gì? | Hệ thống **hồ sơ khám sức khoẻ** (hành chính, tiền sử, thể lực, lâm sàng theo khoa, cận lâm sàng, kết luận, **ảnh nhiều vùng**) mà **máy chủ và CSDL chỉ giữ bản mã**. |
| Dùng ABE loại nào? | **CP-ABE** (Ciphertext-Policy ABE), lược đồ **Rouselakis–Waters 2015** trên đường cong **BLS12-381**, **khoá sinh ngưỡng 2-trên-3 nút**. |
| ABE làm gì cụ thể? | ABE **bọc khoá dữ liệu (DEK)**. Nội dung mã bằng **AES-256-GCM**. Ai mở được DEK do **thuộc tính trong khoá của tài khoản** quyết định (vai trò, khoa, "là tác giả", "vừa xác thực MFA"). |
| Điểm khác hệ thống thường? | Thường: **máy chủ** giải mã sau khi kiểm quyền. Ở đây: **máy người dùng** giải mã; máy chủ không có khoá nào mở được bản mã. Bác sĩ khoa Nhi có bản mã khoa Mắt trong tay vẫn **không giải mã được**. |
| Ảnh y khoa? | Một ảnh được cắt thành nhiều **vùng**, mỗi vùng là một bản mã riêng gắn một khoa. Bác sĩ khoa nào chỉ ghép được vùng của khoa mình. Ảnh chân dung được chia vùng tự động bằng mô hình nhận diện khuôn mặt chạy trong trình duyệt. |
| Có thật sự hơn mọi cách thường không? | **Không.** So với "khoá nhóm theo khoa do một KMS giữ", quyền đọc **giống hệt**; ABE chỉ khác ở chỗ **không có một nơi giữ khoá của mọi khoa**, không phải phát/quản khoá nhóm, và policy đi cùng bản mã. Đổi lại **chậm hơn ~2–3 bậc** ở phần mật mã và header lớn hơn nhiều lần. |
| Giới hạn lớn nhất của ABE? | **Không thu hồi được khoá đã cấp / bản mã đã sao chép**, và người đã đọc có thể chép bản rõ. Đây là giới hạn của ABE nói chung, không riêng đồ án này. |
| AI ở đâu? | Chỉ **nhận diện khuôn mặt** (mô hình học máy thật, chạy trong trình duyệt). Phần còn lại là luật. Có sẵn một lớp gọi Gemini để giải thích cảnh báo nhưng **tắt mặc định** và chưa nối vào giao diện. |

---

## 1. Bài toán và ý tưởng

**Bài toán.** Hồ sơ khám sức khoẻ có nhiều người cùng đụng vào nhưng mỗi người chỉ nên thấy một phần: tiếp đón thấy hành chính; bác sĩ Mắt chỉ thấy phần Mắt; người nhập liệu chỉ thấy cái mình nhập; giám sát đọc được hết nhưng phải có xác thực hai lớp và nêu lý do; quản trị viên **không được đọc bệnh án** dù quyền rất lớn.

**Cách thông thường:** mã hoá dữ liệu bằng khoá của máy chủ, rồi viết các câu lệnh `if (vai trò == ...)` ở máy chủ. Hạn chế: ai chiếm được máy chủ, hoặc khoá của nó, hoặc một lỗi phân quyền ở API, thì đọc được tất cả.

**Cách của đồ án:** đẩy quyết định "ai đọc được" vào **chính phép giải mã**. Mỗi bản ghi (hoặc mỗi vùng ảnh) được khoá bằng một **chính sách thuộc tính**, ví dụ:

```
Author:<người nhập>  OR  (Role:BacSi AND Khoa:Mat)  OR  (Role:GiamSat AND Auth:MFA)
```

Khoá giải mã của mỗi người chỉ chứa **các thuộc tính của họ**. Không đủ thuộc tính thì phép toán giải mã không ra khoá, dù họ có bản mã trong tay.

---

## 2. Bức tranh tổng thể

### 2.1 Các thành phần và cổng chạy (bản demo `Chay-Demo-KSK-Moi.cmd`)

```
 Trình duyệt / app nhân viên (React, app/web)                 App tra cứu phụ huynh (app/parent)
   http://localhost:5180  (máy khác -> tự chuyển 5443 HTTPS)     cổng 5174, chỉ đọc
        │  mã hoá / giải mã / ký ngay tại đây (WebCrypto + noble-curves)
        │  HTTPS (TLS 1.3, CA nội bộ "MedABE Research Dev CA")
        ▼
 Máy chủ lưu trữ Spring Boot (Java 25)  https://localhost:8443
   - tài khoản, phiên, thiết bị, giờ làm việc, kiểm quyền (PDP)
   - kho BẢN MÃ + header ABE, chỉ mục mù, nhật ký băm chuỗi, epoch
        ▲  vé (ticket) -> đổi vé
        │
 3 nút cấp khoá ABE (cổng 9101, 9102, 9103)   cần ĐỒNG THUẬN 2/3 mới ghép được một khoá
        │
 Cổng liên thông Bộ Y tế (mô phỏng, HTTPS)    nhận bản mã + trả biên nhận có chữ ký
 Trang đối chiếu A/B của nghiên cứu (cổng 5175)
```

**Công nghệ:** TypeScript (Node 24, Vite 8, React 19, vitest, puppeteer-core cho kiểm thử giao diện); Java 25 + Spring Boot cho máy chủ lưu trữ (CSDL H2 dạng tệp, chỉ phù hợp nghiên cứu); `@noble/curves` (BLS12-381, Ed25519), `@noble/hashes`, WebCrypto (AES-GCM); `@vladmandic/human` (nhận diện khuôn mặt); Electron (đóng gói desktop) và Capacitor (khung app di động). Môi trường kiểm chứng: Windows 11.

### 2.2 Hai chế độ trong mã

| Chế độ | Danh tính | Ghi chú |
|---|---|---|
| **Chế độ thiết bị** (giai đoạn đầu) | Máy đã đăng ký + mã cấp quyền | Còn trong mã (`LegacyBridge`, `authority/node.ts` có "holder", phá-vỡ-kính). Khi bật luồng nghiên cứu, các đường dữ liệu cũ bị **chặn bằng 410** (`LegacyDataPlaneGuard`). |
| **Chế độ tài khoản** (hiện hành) | Email/tên đăng nhập + mật khẩu + thiết bị đã đăng ký + (MFA) | Danh tính, vai trò, khoa do **backend** quản lý; khoá ABE cấp **theo tài khoản** nên đổi máy hay đổi mật khẩu không mất dữ liệu. |

Phần mô tả bên dưới nói về **chế độ tài khoản**.

---

## 3. ABE — phần quan trọng nhất

### 3.1 Vì sao dùng ABE

| | Hệ thống thông thường | Hệ thống này (CP-ABE) |
|---|---|---|
| Ai giải mã | **Máy chủ** (giữ khoá KEK) sau khi kiểm quyền | **Máy người dùng** có đủ thuộc tính |
| Máy chủ/CSDL thấy gì | Bản rõ (rồi tự mã hoá) hoặc có khoá để mở | **Chỉ bản mã + header**, không có khoá/DEK |
| Quyết định "ai đọc được" nằm ở | Mã nguồn kiểm quyền | **Trong phép giải mã**, đi cùng bản mã (kiểm quyền API chỉ là lớp phụ) |
| Lộ CSDL + khoá máy chủ | Lộ tất cả (đo: 6/6 mảnh ảnh) | **0/6** |
| Khoá lưu ở đâu | Một chỗ | Chia 3 nút, cần 2 nút đồng thuận |

Đối chứng công bằng (xem mục 11): so với "khoá nhóm theo khoa do KMS giữ" (B1) thì **quyền đọc giống nhau**; ABE khác ở chỗ phải tin ai và không phải phát khoá nhóm.

### 3.2 Lược đồ mật mã dùng

**CP-ABE, không phải KP-ABE:** *policy nằm trong bản mã*, *thuộc tính nằm trong khoá người dùng*. Mã: `security/src/abe/rw15.ts` (264 dòng), `lsss.ts`, `policy.ts`.

**Khởi tạo (chạy một lần):** cơ quan logic `MED` sinh hai bí mật α, β. Khoá công khai `PK = ( e(g1,g2)^α , g1^β )`. Hai bí mật được **chia Shamir 2-trên-3** cho 3 nút rồi **xoá** — không máy nào giữ α, β nguyên vẹn. (`dealAuthority`. Ghi chú trong mã: PoC dùng dealer tin cậy; bản thật dùng sinh khoá phân tán DKG.)

**Cấp khoá cho (gid, thuộc tính):** mỗi nút i chọn t_i ngẫu nhiên và trả
`K_i = g2^{α_i} · H(gid)^{β_i} · F(attr)^{t_i}`,  `K'_i = g1^{t_i}`.
Người dùng ghép **2 phần** bằng hệ số Lagrange λ_i: `K = g2^α · H(gid)^β · F(attr)^t`, `K' = g1^t`. (`partialKey`, `combineKey`.)
- `F(attr)` buộc khoá vào **đúng thuộc tính đó**, nên không tự tạo khoá thuộc tính khác từ một phần khoá.
- `H(gid)` buộc khoá vào **đúng tài khoản** (GID). Khoá của hai người **không ghép được với nhau** → chống thông đồng.

**Mã hoá (`encapsulate`):**
1. Policy `A OR (B AND C)` được đổi thành **ma trận LSSS** (`toLsss`): mỗi lá là một hàng. Chỉ hỗ trợ cổng AND/OR.
2. Chọn bí mật s; mỗi hàng x có số ngẫu nhiên t_x và cho 4 thành phần:
   `C1 = e(g,g)^{λ_x} · e(g,g)^{α·t_x}`, `C2 = g1^{-t_x}`, `C3 = g1^{β·t_x} · g1^{ω_x}`, `C4 = F(attr_x)^{t_x}`.
3. Khoá phiên (KEM) = `SHA-256( e(g,g)^s )`.

**Giải mã (`decapsulate`):** nếu tập thuộc tính trong khoá **thoả policy** (tìm được hệ số c_x), mỗi hàng cho ra `e(g,g)^{λ_x} · e(g1,H(gid))^{ω_x}`; nhân theo c_x thì thành phần `ω` triệt tiêu và còn `e(g,g)^s` → khoá phiên. **Không thoả → trả `null`** (không có khoá, không có "lỗi quyền" để lách).

Phép triệt tiêu `ω` chỉ đúng khi mọi khoá đến từ **cùng một GID** — đó là lý do hai người không gộp khoá được.

### 3.3 Mô hình lai: ABE bọc khoá, AES mã dữ liệu

```
  plaintext ──AES-256-GCM(DEK, AAD = bệnhnhân|loại|id)──► ciphertext
  DEK (32 byte ngẫu nhiên)
      └─ AES-256-GCM(khoá phiên ABE, AAD = chuỗi policy) ──► wrappedDek
  khoá phiên ABE = SHA-256( e(g,g)^s )   ← chỉ người đủ thuộc tính tính ra được
```

- **AAD** của dữ liệu gắn bản ghi vào (bệnh nhân, loại, id) → **tráo bản mã** giữa hai bản ghi bị phát hiện.
- **AAD** của DEK là chuỗi policy → sửa policy trong header thì không mở được.
- Vì DEK tách khỏi dữ liệu nên có thể **bọc lại DEK dưới policy mới** mà không đụng dữ liệu (`rewrap`) — dùng cho thu hồi.
- **Header chung (`KeyHeader`):** nhiều bản ghi **cùng policy** dùng chung một header ABE (nhập cả công ty = 1 phép ABE); mỗi bản ghi mã bằng khoá con `HKDF(DEK, recordId)` (`encryptShared`, phong bì v3). Dùng cho mục Hành chính nhập hàng loạt. Bản ghi riêng lẻ dùng phong bì v2 (mỗi bản một header).
- **Chữ ký:** bên trong bản mã có thêm chữ ký của thiết bị tác giả (Ed25519/ECDSA) kèm chứng chỉ do registry cấp; khi mở, máy khách kiểm chữ ký, tác giả theo tài khoản, nhãn khoa, `refId` → phát hiện sửa nhãn/tráo ngữ cảnh.

### 3.4 Thuộc tính của hệ thống

Thuộc tính có tiền tố cơ quan `MED:`. Nguồn **duy nhất**: `security/storage/src/main/resources/research-policy.json` (phiên bản chính sách **2.3.0**) — vừa dùng để kiểm quyền ở máy chủ, vừa để sinh policy mã hoá.

| Vai trò | Thuộc tính ABE nhận được | Ghi chú |
|---|---|---|
| Tiếp đón `TIEP_DON` | `Role:TiepDon` | |
| Bác sĩ `BAC_SI` | `Role:BacSi` + `Khoa:<từng khoa>` | Nhiều khoa → hợp quyền các khoa |
| Bác sĩ kết luận `KET_LUAN` | `Role:KetLuan` + `Role:BacSi` + `Khoa:KSK` | Không đọc mọi khoa |
| Kỹ thuật viên `KTV` | `Role:KTV` + `Khoa:XetNghiem` | |
| Nhập liệu `NHAP_LIEU` | `Role:NhapLieu` | Chỉ đọc lại thứ **mình** nhập |
| Giám sát `GIAM_SAT` | `Role:GiamSat`, **và** `Auth:MFA` chỉ khi phiên **vừa** nhập đúng TOTP | Đọc tất cả, không ghi |
| Quản trị `QUAN_TRI` | **Không có thuộc tính nào** | Không giải mã được gì |
| Bị **hạn chế** (nghi bị chiếm) | Chỉ còn `Author:<id>` | Mất vai trò, khoa, MFA |
| Mọi tài khoản có quyền | thêm `Author:<userId>` | Chỉ của **chính** tài khoản đó |

**Họ tên/CCCD không phải thuộc tính quyền.** Biết CCCD không làm tăng quyền; CCCD chỉ dùng để tạo **chỉ mục mù** (HMAC) cho việc tra cứu. Thuộc tính do **backend** tính (`PolicyService.attributesOf`), không do máy khách tự khai.

### 3.5 Policy theo từng loại dữ liệu

Máy khách sinh chuỗi policy bằng `security/src/client/app-policy.ts`. **Máy chủ tự dựng lại policy chuẩn và so sánh theo tập nhánh** khi ghi (`LegacyBridge.checkPolicyString`) — client không thể nới policy (thêm nhánh "mọi bác sĩ", bỏ nhánh bác sĩ, mạo danh tác giả) → `403 POLICY_MISMATCH`.

| Loại | Khoa | Policy (bỏ nhãn epoch) | Ai ghi |
|---|---|---|---|
| `hanhchinh` | không | `Author OR Role:TiepDon OR Role:BacSi OR (Role:GiamSat AND Auth:MFA)` | Tiếp đón, Nhập liệu |
| `lankham`, `tiensu`, `thecuc`, `lamsang`, `canlamsang`, `ketluan` | một | `Author OR (Role:BacSi AND Khoa:k) OR (Role:GiamSat AND Auth:MFA)` | Bác sĩ / KTV / Kết luận / Nhập liệu tuỳ loại |
| `anh` (ảnh gốc) | không | `Author OR (Role:GiamSat AND Auth:MFA)` | Nhập liệu |
| `vung` (một vùng ảnh) | một hoặc nhiều (≤ 4) | `Author OR (Role:BacSi AND Khoa:k1) OR (… Khoa:k2) … OR (Role:GiamSat AND Auth:MFA)` | Nhập liệu |

Không có nhánh "mọi bác sĩ" cho mục lâm sàng, không có nhánh "kết luận đọc mọi khoa", không có nhánh "máy tạo bản ghi", không có phá-vỡ-kính trong chế độ tài khoản.

Tài liệu policy do **registry ký (Ed25519)**; máy khách kiểm chữ ký trước khi tin (`MedClient.policyDoc`).

### 3.6 Epoch và thu hồi

- Mỗi thuộc tính được **gắn phiên bản**: `MED:Khoa:Mat#2026W46.0` = *tuần ISO* + *bộ đếm thu hồi* của thuộc tính (`EpochService`). Thư mục epoch là **công khai**, không chứa bí mật (sửa nó chỉ gây từ chối dịch vụ, không tạo ra quyền).
- Khi **gỡ khoa** hoặc **hạn chế tài khoản**, máy chủ **tăng bộ đếm** của các thuộc tính liên quan. Bản mã **mới** dùng nhãn mới → khoá cũ không mở được.
- Bản mã **cũ**: được **bọc lại lười** (lazy rewrap) khi một người hợp lệ mở nó (`MedClient.openRecord` → `rewrap`/`rewrapKeyHeader`). Máy chủ **không tự bọc lại được** vì không có DEK.
- Nút cấp khoá chỉ cấp thuộc tính **còn hiệu lực** theo thư mục epoch (`isIssuable`).

### 3.7 Luồng đầy đủ: ghi, cấp khoá, đọc

**Ghi một bản ghi (`MedClient.saveRecord`):**
1. Lấy tài liệu policy đã ký + thư mục epoch → sinh chuỗi policy (`policyForProfile`).
2. Máy khách sinh DEK, ký nội dung bằng khoá thiết bị, **mã AES-GCM**, rồi **ABE bọc DEK** bằng khoá công khai `PK`.
3. Gửi **bản mã + header** lên máy chủ. Máy chủ đối chiếu policy chuẩn (`POLICY_MISMATCH`), kiểm epoch (`EPOCH_STALE`), gán `authorUserId` từ phiên.

**Xin khoá (`ResearchKeyController`):**
1. Máy khách xin **vé** `POST /api/v2/keys/ticket` với danh sách thuộc tính (đã gắn epoch). Máy chủ (PDP) tính thuộc tính **được hưởng** của tài khoản và chỉ cấp phần giao nhau; vé sống tối đa 60 giây và **không sống quá giờ đóng cửa**.
2. Máy khách đưa vé + **chữ ký chứng minh sở hữu khoá thiết bị (PoP, P-256)** cho từng nút.
3. Mỗi nút gọi `redeem` về backend; backend **đánh giá lại** phiên/tài khoản/thiết bị/giờ làm việc/thuộc tính **lúc đổi vé** (khoá tài khoản hay hết giờ có hiệu lực ngay cả với nút). Mỗi vé chỉ đổi được **một lần mỗi nút**.
4. Máy khách thu ≥ 2 phần khoá và **ghép** (`combineKey`). Khoá chỉ nằm **trong RAM** máy khách.
   - `Auth:MFA` chỉ được cấp nếu phiên vừa xác thực TOTP còn hạn (`mfaFresh`).

**Đọc (`MedClient.openRecord`):**
1. Máy chủ chỉ trả bản mã của bản ghi mà tài khoản được đọc (lớp kiểm quyền API, phòng thủ chiều sâu).
2. Máy khách `decapsulate`: không thoả policy → `null` (hiện ổ khoá 🔒); thoả → khoá phiên → DEK → AES-GCM mở.
3. Kiểm chữ ký, chứng chỉ tác giả, nhãn khoa/`refId`. Sai → cảnh báo, **không bọc lại khoá** để không củng cố bản bị sửa.
4. Nếu policy lỗi thời so với epoch → tự bọc lại.

### 3.8 ABE được ứng dụng ở những chỗ nào

| # | Chỗ ứng dụng | ABE hiện diện thế nào | Mã | Thấy trên app |
|---|---|---|---|---|
| 1 | **Phiếu khám theo khoa** | Policy `Author OR (BacSi AND Khoa:k) …`. Bác sĩ khoa khác có bản mã vẫn không mở được | `app-policy.ts`, `MedClient.saveRecord/openRecord` | Mục khám của khoa khác hiện 🔒 "Không hiển thị với tài khoản của bạn" |
| 2 | **Ảnh nhiều vùng** | Mỗi vùng là một bản mã + khoá riêng, policy theo khoa của vùng; ảnh gốc chỉ tác giả (+ giám sát MFA) | `client/imaging.ts` (`saveImage`, `openImage`) | Màn *Ảnh CT/MRI*, mục *Ảnh* trong phiếu khám: mỗi bác sĩ thấy đúng vùng của khoa mình trên nền trống |
| 3 | **Cách ly người nhập** | Thuộc tính `Author:<userId>` → cùng vai trò vẫn không thấy của nhau; đổi máy không mất quyền | `PolicyService.attributesOf` | `nhaplieu02` không thấy dữ liệu của `nhaplieu01` |
| 4 | **MFA là thuộc tính** | Nhánh giám sát = `Role:GiamSat AND Auth:MFA`; nút chỉ cấp `Auth:MFA` khi phiên vừa nhập TOTP | `ResearchKeyController`, `Totp.java` | Màn *Giám sát hồ sơ*: chưa nhập mã thì khoá, có khoá `Role:GiamSat` cũng không giải mã được |
| 5 | **Quản trị không đọc bệnh án** | Quản trị **không có thuộc tính ABE nào**; không có nhánh nào trong policy dành cho quản trị | `research-policy.json` (`QUAN_TRI.attributes = []`) | Tài khoản quản trị không có mục xem bệnh nhân |
| 6 | **Thu hồi / hạn chế tài khoản** | Tăng epoch → bản mã mới và bản mã được bọc lại không mở được bằng khoá cũ; hạn chế còn `Author` | `EpochService.bump`, `IdentityService.restrict`, `rewrap` | Tab *Tài khoản* (nút Hạn chế/Khôi phục), tab *Quyền ABE* (bảng epoch) |
| 7 | **Khoá cấp theo tài khoản** | GID ổn định theo tài khoản → đổi mật khẩu/đổi máy vẫn đọc lại hồ sơ cũ | `IdentityService`, vé khoá | Quên mật khẩu → mật khẩu tạm → vẫn đọc lại hồ sơ đã nhập |
| 8 | **Khoá ngưỡng 2/3** | Không một nút nào tự cấp được khoá; 1 nút bị hack không giả mạo được | `rw15.ts` (`dealAuthority`, `partialKey`, `combineKey`), `authority/node.ts` | Tab *Quyền ABE*, chỉ báo 3 nút; demo K4 |
| 9 | **Phiếu bọc cho phụ huynh** | Có bản bọc **riêng** khoá nội dung cho phụ huynh — nhưng **không dùng ABE** (xem 3.9) | `client/parent.ts` | App tra cứu (cổng 5174) |
| 10 | **Cổng liên thông Bộ Y tế** | Bản mã + header ABE đi qua cổng; cổng **không có khoá**. Thuộc tính `Org:SoYTe` thiết kế cho cán bộ Bộ Y tế | `byt/gateway.ts`, `MedClient.bytSubmit` | Màn *Cổng Bộ Y tế* (chỉ hiện nếu tài khoản có `Org:SoYTe`; ma trận vai trò hiện tại không cấp thuộc tính này) |
| 11 | **Đối chiếu trước/sau ABE** | Chế độ *baseline* có sẵn: máy chủ giữ KEK và tự giải mã, dùng để so sánh | `BaselineVault.java`, `/api/v2/baseline/records` | Trang đối chiếu A/B (cổng 5175) |

### 3.9 Chỗ nào KHÔNG phải ABE (để không nói quá)

| Cơ chế | Là ABE? |
|---|---|
| Đăng nhập (PBKDF2 600.000 vòng), TOTP, phiên, giờ làm việc, thiết bị đã đăng ký + PoP | **Không** |
| Máy chủ chỉ trả bản ghi tài khoản được đọc | **Không** (kiểm quyền API — lớp phụ) |
| Vé cấp khoá do PDP quyết định (cấp hay không cấp khoá) | **Không** — là quyết định cấp khoá, chưa phải mật mã ABE |
| Sinh khoá từ 3 nút, bọc DEK, mở DEK, bọc lại | **Có** |
| Mã/giải mã nội dung | **Không** (AES-256-GCM, đối xứng) |
| Chữ ký tác giả, nhãn khoa (phát hiện sửa) | **Không** (Ed25519/ECDSA) |
| Ẩn/hiện nút, tab theo vai trò trên giao diện | **Không** (chỉ giao diện, không phải bảo mật) |
| Tra cứu của phụ huynh (CCCD + họ tên, khoá suy ra bằng scrypt) | **Không** |
| Nhận diện khuôn mặt chia vùng ảnh | **Không** (chỉ *đề xuất* vùng; ABE mới là thứ khoá từng vùng) |

**Ranh giới quan trọng:** ABE **không thay TLS**. ABE bảo vệ **nội dung**; TLS bảo vệ **kết nối** (che siêu dữ liệu, chống mạo danh/sửa trên đường). Hai lớp bổ sung nhau.

### 3.10 Ví dụ cụ thể

**Hồ sơ giả "Nguyễn Văn An"** (CCCD giả đầu `999…`):

| Mục | Người nhập | Policy rút gọn |
|---|---|---|
| Hành chính | `tiepdon01` | `Author OR Role:TiepDon OR Role:BacSi OR (GiamSat AND MFA)` |
| Lâm sàng Mắt | `bsmat02` | `Author OR (BacSi AND Khoa:Mat) OR (GiamSat AND MFA)` |
| Lâm sàng Nhi | `bsnhi01` | `Author OR (BacSi AND Khoa:Nhi) OR (GiamSat AND MFA)` |
| Ảnh gốc | `nhaplieu01` | `Author OR (GiamSat AND MFA)` |
| Vùng ảnh khoa X | `nhaplieu01` | `Author OR (BacSi AND Khoa:X) OR (GiamSat AND MFA)` |

**Hai bác sĩ, cùng một bản mã lâm sàng Mắt:**

| Người | Thuộc tính trong khoá | Thoả nhánh nào | Kết quả |
|---|---|---|---|
| `bsmat01` | `Role:BacSi`, `Khoa:Mat`, `Author:<mình>` | `(BacSi AND Khoa:Mat)` ✔ | giải mã được |
| `bsnhi01` | `Role:BacSi`, `Khoa:Nhi`, `Author:<mình>` | `Role:BacSi` ✔ nhưng `Khoa:Mat` ✘; `Author` khác ✘ | `decapsulate` trả `null` → không mở được |

**Ảnh chân dung một người, bốn tài khoản:** `bsmat01` chỉ thấy dải mắt/lông mày; `bstmh01` chỉ thấy mũi và hai tai; `bsrhm01` chỉ thấy miệng và hàm (cùng phim X-quang răng nếu có); `bsnhi01` không thấy gì; `nhaplieu01` thấy ảnh gốc nguyên vẹn; `quantri02` không thấy gì. Phần ngoài quyền **không tồn tại trên máy bác sĩ** (chỉ vài phần trăm điểm ảnh được giải mã) — không phải bị che bằng CSS hay canvas, nên mở F12 cũng không thấy.

### 3.11 Giá phải trả và giới hạn cố hữu

**Chi phí đo được** (`NGHIEN_CUU_CPABE/benchmark-result.json`, 30/10/2026, Ryzen 7 6800HS, một máy, loopback, 12 mẫu mỗi ô; **không gồm độ trễ mạng thật**):

| Phép đo | Baseline (máy chủ giữ khoá) | ABE |
|---|---|---|
| Ghi một bản ghi hành chính | 22 ms | 162 ms |
| Ghi một bản ghi lâm sàng | 18 ms | 166 ms |
| Đọc (đã có khoá) | 15 ms | 136 ms |
| Đọc (chưa có khoá, gồm xin khoá) | 21 ms | 628 ms |
| Nhập 100 bản hành chính | 0,3 s | 13,3 s |
| Dung lượng lưu một bản ghi | 256 B (rõ 192 B) | **3.846 B** |

Xin khoá riêng mất ~395 ms; đăng nhập thiết bị mới ~3,4 s. Ở báo cáo đối chứng ảnh (13/11): header ABE ~8 KB so với 240 B (B1) và 120 B (B0); mở lại một vùng ~101 ms so với ~0,1 ms. Kết luận: ABE chậm hơn **2–3 bậc** ở phần mật mã nhưng vẫn dưới ~1 s mỗi lần mở với dữ liệu nhỏ. Với ảnh lớn hơn, phần ABE không đổi còn phần phụ thuộc kích thước tăng theo. **Đã đo (06/12/2026)** bằng `npx tsx security/src/research/bench-anh-lon.ts` (kết quả ở `NGHIEN_CUU_CPABE/benchmark-anh-lon.json`), qua `saveImage`/`openImage` của app thật, 5 mẫu mỗi ô, một máy, loopback, byte ảnh ngẫu nhiên, một ảnh gốc + một vùng:

| Ảnh gốc | Lưu ảnh | Mở ảnh (tác giả, có ảnh gốc) | AES-256-GCM thuần (mã + giải) |
|---|---|---|---|
| ~1 KB | 542 ms | 106 ms | 0,2 ms |
| 0,25 MiB | 596 ms | 125 ms | 0,6 ms |
| 1 MiB | 860 ms | 211 ms | 2 ms |
| 3 MiB | 1,6 s | 410 ms | 5 ms |
| 6 MiB (giới hạn của app) | 2,7 s | 747 ms | 10 ms |

Phần cố định (~0,5 s khi lưu, ~0,1 s khi mở) là ABE và gọi API; phần tăng theo kích thước khoảng 0,36 s/MiB khi lưu và 0,11 s/MiB khi mở, trong khi AES-GCM thuần chỉ ~1,7 ms/MiB. Nghĩa là phần tăng theo kích thước **không nằm ở AES-GCM**; nó nằm ở các bước còn lại của đường đi (băm SHA-256 ở JavaScript, base64, JSON, truyền qua loopback), **chưa tách riêng từng bước**. ABE chỉ bọc khoá của mỗi bản ghi nên không đắt thêm khi ảnh lớn. Số này **không gồm** giải mã PNG/JPEG, độ trễ mạng thật, và chỉ tới giới hạn 6 MiB của app (ảnh lớn hơn như DICOM nhiều lát được lưu từng lát).

**Giới hạn cố hữu của ABE (đã tái hiện bằng test):**
1. **Không rút được khoá đã cấp.** Bản mã đã sao chép trước + khoá cũ vẫn mở được ngoại tuyến. Epoch chỉ có tác dụng với bản mã **mới** hoặc **đã bọc lại**.
2. **Người được đọc có thể chép bản rõ.** ABE không truy vết người rò.
3. **2/3 nút cấp khoá bị chiếm → tạo được khoá bất kỳ** (suy ra từ thiết kế; trong demo cả 3 nút chạy chung một máy).
4. **Máy chủ thấy siêu dữ liệu** (loại mục, khoa, chỉ mục mù, thời gian) vì cần để lọc.

---

## 4. Ảnh y khoa nhiều vùng và nhận diện khuôn mặt

### 4.1 Luồng nhập ảnh (đã làm trong giai đoạn gần đây)

Trong màn **Khám sức khoẻ định kỳ**, mục **Ảnh (chân dung, X-quang, CT/MRI)**:
1. Chọn **một người** trong danh sách (bắt buộc — để ảnh gắn đúng người).
2. Chọn tệp ảnh. Với **ảnh chân dung**, app **tự nhận diện khuôn mặt** và chia vùng; chỉ cần một ảnh chân dung là chia được. Khoa nào không có vùng thì bỏ qua.
3. Người nhập xem lại/sửa vùng, tick xác nhận đồng ý của người trong ảnh, bấm **Mã hoá và lưu**. Trạng thái lưu hiện ngay tại chỗ.
4. Bác sĩ khoa tương ứng tra CCCD ở màn *Ảnh CT/MRI* sẽ thấy phần của mình.

Chia vùng mặc định (`security/src/client/face-regions.ts` hàm `faceRegionsFromMesh`, gọi từ `app/web/src/face.ts` hàm `adviseFace`): **mắt → khoa Mắt**; **mũi + hai tai → Tai-Mũi-Họng**; **miệng + hàm → Răng-Hàm-Mặt**. (Tổng cộng 5 vùng.) Các dòng "vùng tự động" được ẩn để giao diện gọn.

### 4.2 Mã hoá theo vùng (`security/src/client/imaging.ts`)

- **Ảnh gốc** (byte nguyên vẹn của tệp, ≤ 6 MB) = bản ghi `anh`, policy **chỉ tác giả** (+ giám sát có MFA).
- **Mỗi vùng** = bản ghi `vung` riêng, chứa **chỉ điểm ảnh đã cắt của vùng đó**, khoá AES riêng, DEK được ABE bọc theo policy khoa của vùng. Một vùng có thể thuộc nhiều khoa (ví dụ Mắt + TMH).
- **Phần được ký** của mỗi bản ghi: `imageId`, `regionId`, toạ độ, kích thước ảnh gốc, **SHA-256 ảnh gốc**, các khoa, thông tin lát cắt. Tráo vùng giữa các ảnh, sửa nhãn khoa/toạ độ, sửa bản mã đều bị phát hiện (`tampered`).
- **Đọc (`openImage`):** giải mã **chỉ** các vùng được phép, kiểm chữ ký, ghép lên **nền trống** (RGBA trong suốt). Giao diện cắt khung theo vùng được cấp để ảnh không bị thu nhỏ trên nền to.
- Giới hạn: ảnh 2D (PNG/JPEG) và bộ lát cắt 2D có thứ tự; tối đa 32 vùng mỗi ảnh; **không** dựng 3D hay xử lý DICOM đầy đủ.

### 4.3 Trợ lý gợi ý (`advisor.ts`)

Bộ **luật cố định**, không phải học máy, chạy trên máy người nhập. Chỉ **đề xuất**; người nhập duyệt. Nguồn không nhận ra → không đề xuất vùng, mặc định **chỉ người nhập xem được** (an toàn theo mặc định). Luật hiện có: bộ MRI não mẫu UPENN-GBM → khoa Thần kinh.

---

## 5. Các lớp bảo vệ quanh ABE

| Lớp | Cơ chế | Tham số/ghi chú |
|---|---|---|
| Đăng nhập | PBKDF2 **600.000 vòng**, thử-thách (challenge) 60 s, giới hạn tần suất | Sai 5 lần → khoá tài khoản 15 phút; 60 lượt/phút |
| Phiên | Token phiên, hết hạn sau 12 giờ hoặc 30 phút không dùng | Giám sát: 4 giờ / 10 phút |
| Thiết bị | Mỗi trình duyệt có khoá thiết bị (IndexedDB); mỗi yêu cầu nhạy cảm cần thiết bị đã đăng ký | Tối đa **5 thiết bị/tài khoản**; Giám sát **1 thiết bị** |
| Giờ làm việc | Cổng đánh giá lại **ở từng yêu cầu** theo giờ máy chủ; ngoài giờ khoá đọc/ghi/xin khoá | Chỉ vài hành động được phép ngoài giờ; đổi đồng hồ máy khách không vượt được |
| MFA (TOTP) | Bắt buộc cho Giám sát và Quản trị; với Giám sát còn là **thuộc tính ABE** | MFA có hiệu lực 10 phút |
| Giám sát | 1 thiết bị, mật khẩu ≥ 14 ký tự, không truy cập từ xa, **nêu lý do** mỗi lần đọc, tài khoản phải do **quản trị khác** duyệt | Đọc dồn dập bị cảnh báo |
| Quản trị | TOTP trước mọi thao tác; không có thuộc tính ABE; không tự khoá chính mình; cấp mật khẩu tạm chỉ hiện **một lần** | |
| Quên mật khẩu | Nhân viên gửi yêu cầu → quản trị xác minh → **mật khẩu tạm** → buộc đổi khi đăng nhập | Hồ sơ cũ vẫn đọc được (khoá cấp theo tài khoản) |
| Nhật ký | **Băm chuỗi** (sửa/xoá một dòng làm gãy chuỗi); có kiểm tra toàn vẹn | Ghi `v2.*`: đăng nhập, cấp vé, từ chối, hạn chế, khôi phục… |
| Truyền tải | HTTPS TLS 1.3 tới máy chủ; cổng Bộ Y tế cũng HTTPS; chữ ký ECDSA từng yêu cầu chống phát lại/sửa thân | Máy chủ tải app: máy khác tự chuyển sang HTTPS cổng 5443 |
| Mã chạy trong trình duyệt | **CSP** + headers bảo mật, **SRI** cho JS/CSS vào đầu | Không gửi HSTS (sẽ ảnh hưởng mọi cổng localhost) |

---

## 6. Các ứng dụng và màn hình

**App nhân viên** (`app/web`, React) — menu chính:
- **Khám sức khoẻ định kỳ**: danh sách theo đơn vị + phiếu khám nhiều mục (Hành chính, Lần khám, Tiền sử, Thể lực, Lâm sàng theo khoa, Cận lâm sàng, **Ảnh**, Kết luận). Mỗi mục là một bản ghi mã hoá riêng.
- **Import Excel** (nhập hàng loạt hành chính, dùng header chung), **Danh mục**, **Quản lý hồ sơ**, **Ảnh CT/MRI**, **Báo cáo**, **Cổng Bộ Y tế**, **Cập nhật**.
- **Giám sát hồ sơ** (vai trò Giám sát): MFA → lý do → tra cứu.
- **Quản trị tài khoản** (vai trò Quản trị, sau MFA), đã được sắp lại thành **các tab**: *Tài khoản · Cảnh báo · Máy (thiết bị) · Quyền ABE · Giờ làm việc · Truy cập từ xa · Nhật ký*.
- Ẩn/hiện menu theo vai trò **chỉ là giao diện**, không phải bảo mật.

**Các ứng dụng khác:**

| Ứng dụng | Vai trò |
|---|---|
| `app/parent` (cổng 5174) | Tra cứu cho phụ huynh/người khám bằng CCCD + họ tên; chỉ đọc; có bản di động |
| `app/research` (cổng 5175) | Trang đối chiếu A/B: trước ABE (baseline) và sau ABE |
| `app/desktop` | Đóng gói Electron cho nhân viên/quản trị (bản `release/` đóng gói ngày 05/11/2026, **chưa có các thay đổi mới**) |
| `app/mobile` | Khung Capacitor (Android/iOS) cho app tra cứu |
| Cổng liên thông Bộ Y tế | Mô phỏng: nhận bản mã, trả **biên nhận ký Ed25519**; trạng thái "Đã liên thông" lấy từ biên nhận chứ không phải cờ tự đặt |

---

## 7. Quản trị và phát hiện tấn công

Câu hỏi: *"Làm sao biết hệ thống đang bị tấn công, có cảnh báo hay thông báo gì không?"* Đã làm trong màn quản trị:

- **Đèn trạng thái ở đầu trang**: xanh / vàng / **đỏ "NGHI BỊ TẤN CÔNG — cần xem ngay"**, tính từ nhật ký 24 giờ qua; kèm trạng thái toàn vẹn chuỗi nhật ký.
- **Thanh cảnh báo mới** hiện **không cần tải lại trang** (thăm dò 20 giây): ví dụ "Tài khoản bị khoá tạm do nhập sai quá nhiều lần".
- **Tab Cảnh báo**: 5 thẻ số (đăng nhập sai, tài khoản bị khoá tạm, lần bị từ chối quyền, dấu hiệu lạm dụng, dấu hiệu can thiệp) và bảng sự kiện lọc theo mức.
- **Kịch bản K8** mô phỏng tấn công dò mật khẩu: 5 lần đăng nhập sai vào một tài khoản tạm → tài khoản bị khoá 15 phút → đèn chuyển đỏ và thanh cảnh báo hiện. **Đã chạy lại trên máy chủ thật và đạt** (ảnh `.test-runs/kich-ban/k8-2-phat-hien.png`).
- Một lỗi đã tìm ra trong lúc làm: điểm cuối nhật ký trả về **rỗng** khi nhật ký lớn (cắt theo tổng số dòng thay vì theo dòng `v2.*`). Đã sửa ở `ResearchAdminController.audit()` và dựng lại jar.

**Agent chống tấn công web (thêm 07/12/2026).** `guard/WebGuardService.java` (API) và `security/src/network/web-guard.ts` (ba cổng giao diện và cổng truy cập từ xa), dùng chung bộ luật `web-guard-rules.json`:

1. **Phát hiện** theo mẫu (chèn SQL, XSS, đọc tệp ngoài thư mục, chèn lệnh, Log4Shell, Spring4Shell, dò tệp bí mật, công cụ quét) và theo hành vi trên từng IP (dò mật khẩu, bị từ chối dồn dập, quét đường dẫn, gửi quá nhanh).
2. **Bảo vệ**: từ chối yêu cầu, khoá IP 15 phút → 60 phút → 24 giờ. Loopback, danh sách cho phép và thành phần có token không bao giờ bị khoá.
3. **Báo khẩn**: cửa sổ trên máy chủ, Telegram (tới điện thoại) hoặc webhook, tệp `canh-bao.log`, nhật ký chuỗi băm (đèn đỏ ở màn quản trị). Tin ra ngoài chỉ có loại sự cố, IP, giờ.

Tab **Bảo vệ web** cho quản trị xem và mở khoá. Công cụ: `npm run canhbao:cauhinh`, `npm run thu:tancong`. Kiểm thử: `WebGuardTest.java`, `web-guard.test.ts`, `web-guard.e2e.test.ts` (Spring thật), `public-gateway.test.ts`, và một lần chạy máy chủ nghiên cứu thật ở cổng phụ với Telegram giả.

**Giới hạn:** agent theo luật nên không bắt được mọi tấn công; chỉ xét các ô chữ tự do trong thân JSON (tối đa 64 KB, không xét ảnh/bản mã); không chống DoS tầng mạng; người chung IP có thể bị khoá chung; chưa gửi Telegram thật và chưa thử từ máy thứ hai thật. **Chưa có** email/SMS. Báo khẩn ra ngoài hiện gắn với sự kiện mức CRITICAL; các cảnh báo tính từ nhật ký (như khoá tài khoản) vẫn chỉ hiện trong màn quản trị.

**Hệ nhiều agent (thêm 08/12/2026).** Gói `com.medabe.storage.agent`. Mọi thao tác của agent đi qua một cửa kiểm soát (`AgentGovernor`): kiểm quyền → trạng thái tắt/dừng khẩn cấp → giới hạn số lượt → ghi nhật ký.

| Agent | Tác vụ | Quyền | Ai phê duyệt | Giới hạn và điều kiện dừng |
|---|---|---|---|---|
| Điều phối | Gom dấu hiệu thành sự cố, báo khẩn, đề xuất | Đọc sự kiện/nhật ký, ghi sự cố, cảnh báo, đề xuất | Không đổi gì | 60 sự cố, 20 đề xuất/giờ |
| Canh gác web | Chặn tấn công web | Từ chối yêu cầu, khoá IP ≤ 24 giờ | Tự động; quản trị mở được | Ngừng khoá thêm khi quá 50 IP/10 phút |
| Bảo vệ thiết bị (`SecurityAgentService`) | Chặn thiết bị bất thường | Khoá thiết bị, tắt đăng ký tự do | Tự động; quản trị mở lại | 20 lượt khoá/giờ |
| Giám sát toàn vẹn khoá | Lần ra người vừa bọc lại khoá khi có người không giải mã được | Đọc lịch sử bọc lại, đề xuất (không đọc được bệnh án) | Không tự sửa | Đề xuất hạn chế tài khoản chỉ khi ≥ 2 người cùng báo |
| Phân tích | Giải thích sự cố, gợi ý một hành động trong danh sách | Gửi dữ liệu đã che cho AI (nếu bật), đề xuất | Chỉ gợi ý | 20 lượt/giờ, 100/ngày, 200 000 token/ngày; 3 lỗi liên tiếp nghỉ 15 phút |
| Ứng phó | Thực thi việc đã duyệt | 5 việc: khoá IP 7 ngày, hạn chế tài khoản, khôi phục khoá header/bản ghi, tắt truy cập từ xa | Quản trị duyệt từng việc, kèm lý do | 10 việc/giờ; đề xuất hết hạn sau 24 giờ; đối tượng đã đổi thì từ chối |

Không agent nào được đọc/giải mã bệnh án, đổi chính sách ABE, cấp khoá, xoá dữ liệu, tạo tài khoản hay chạy lệnh hệ điều hành. Đối tượng của mỗi đề xuất do mã ấn định, mô hình AI không chọn được. Màn **Quản trị → Agent** để duyệt, bật/tắt, dừng khẩn cấp, xem nhật ký và tải bản khai báo agent (sinh từ giới hạn đang chạy và số đo trong CSDL); dòng lệnh: `npm run agent:baocao | agent:dung | agent:chay`. Kiểm thử: `AgentSystemTest.java` (13 test), `abe-pha-hoai-header.e2e.test.ts` (W4b), và một lần chạy máy chủ thật ở cổng phụ để duyệt đề xuất trên giao diện. **Chưa** chạy với mô hình AI thật.

Ở máy chủ còn có **agent bảo vệ** `SecurityAgentService` (bật mặc định): dựa trên **luật**, tự khoá thiết bị khi giải mã thất bại liên tiếp, bị từ chối quyền nhiều lần, đăng ký nhiều thiết bị cùng phần cứng, hoặc lạm dụng phá-vỡ-kính; và `NetSensorService` phát hiện dấu hiệu ARP spoofing bằng cách so IP↔MAC với mốc đã duyệt. Hai thành phần này đến từ giai đoạn chế độ thiết bị; mình chưa kiểm riêng mức độ chúng tham gia trong chế độ tài khoản. Từ 08/12/2026 `SecurityAgentService` phải xin phép cửa kiểm soát trước khi khoá.

---

## 8. AI trong đồ án ở đâu

| Phần | AI? | Chi tiết |
|---|---|---|
| Chia ảnh chân dung theo khoa | **Có (học máy thật)** | BlazeFace + FaceMesh qua `@vladmandic/human`, mô hình nằm trong app, **chạy trên máy người nhập, không gọi mạng**; từ các điểm mốc khuôn mặt suy ra 5 vùng. Kết quả chỉ là **đề xuất**, người nhập sửa. |
| Gợi ý vùng X-quang/CT/MRI | Không | Bộ luật cố định cho nguồn đã biết |
| Cảnh báo tấn công (màn quản trị) | Không | Quy tắc đếm ngưỡng trên nhật ký |
| Agent chống tấn công web (`WebGuardService`) | Không | Luật mẫu + ngưỡng hành vi, chạy trong máy chủ, không gọi mạng để phân tích |
| Các agent điều phối, giám sát toàn vẹn khoá, ứng phó | Không | Chương trình theo luật; việc đáng kể phải có người duyệt |
| Agent phân tích (`AnalystAgent`) | Có thể (mô hình ngôn ngữ), **tắt mặc định** | Bật AI thì mô hình viết phần giải thích và chọn một hành động trong danh sách cho phép; chưa bật thì dùng luật viết sẵn. Mọi lượt gọi lưu câu lệnh, câu trả lời, số token |
| `SecurityAgentService`, `NetSensorService` | Không | Mã ghi rõ "không gọi mô hình ngôn ngữ nào / không gọi AI" |
| `AiAnalysisService` + `GeminiClient` | Có, **nhưng tắt** | Gọi Google Gemini để giải thích cảnh báo bằng tiếng Việt. Chỉ bật khi đặt `MEDABE_AI_ENABLED=true` và có `GEMINI_API_KEY`. Chỉ gửi **sự kiện bảo mật đã che bí mật** (không gửi hồ sơ, tên, CCCD, nội dung khám). Đi qua cửa AI chung của hệ agent (20 lượt/giờ, 100/ngày, 200 000 token/ngày), có timeout, cache, backoff khi hết quota; khoá API gửi trong tiêu đề, không nằm trong URL; hệ thống chạy bình thường nếu AI lỗi. Giao diện gọi nó (`Monitor.tsx`) hiện **không được import ở đâu** trong app. |

Đáng nói với thầy: AI **không nằm trong phần bảo mật cốt lõi**; phần bảo mật dùng luật và mật mã vì cần chạy chắc chắn, giải thích được, không phụ thuộc Internet.

---

## 9. Dữ liệu demo

| Đơn vị | Nội dung |
|---|---|
| **10 – Công ty CNM Longwell** | **102 người**, ai cũng có **ảnh mặt + X-quang răng** (đã lọc người không có ảnh; đã thay phim có niềng/kim loại nặng cho khớp ảnh mặt, còn khoảng 70 phim có răng thiếu chưa thay). Chứa **tên thật** của nhân viên → chỉ tra bằng CCCD, **không chiếu danh sách**. |
| **03 – Công ty TNHH Mẫu C** | 50 người, CCCD `999000100001`…`999000100050`, có ảnh mặt + X-quang |
| Bệnh nhân giả | `999000000101`, `…102`, `…103` (có lâm sàng 4 khoa; ảnh 4 vùng, vùng 2 khoa, bộ 2 lát cắt) |

- Ảnh mặt và X-quang là của **người lạ** (nguồn công khai, gán ngẫu nhiên): London Face Lab (DeBruine & Jones 2017, CC BY 4.0); Panoramic radiography database (Román et al. 2021, CC BY 4.0). Chỉ để minh hoạ.
- Dữ liệu chạy `data-research/` và bản đóng gói `release/` **không đưa lên git**. Mật khẩu tài khoản mẫu ở `TAI_KHOAN_NHAN_VIEN_DEMO.md` (đã `.gitignore`) và trong `security/src/deploy/research-stack.ts` — **chỉ để chạy thử**.
- Tài khoản mẫu: `tiepdon01`, `nhaplieu01/02`, `bsnhi01`, `bsmat01`, `bstmh01`, `bsrhm01`, `bsthankinh01`, `bsnhimat01`, `bsksk01`, `ketluan01`, `ktv01`, `giamsat01`, `quantri01/02`.

---

## 10. Kịch bản trình diễn

Mỗi kịch bản có **một lệnh** tự mở trình duyệt, tự đăng nhập, tự demo và **hiện kết quả ngay trên app** (không đọc từ terminal): `npm run k1` … `npm run k8`, hoặc `Demo-Kich-Ban.cmd` (menu 0–8). Thêm `--an` để chạy ẩn, `--chup` để lưu ảnh chụp vào `.test-runs/kich-ban/`.

| # | Nội dung | Điều chứng minh |
|---|---|---|
| K1 | Một ảnh mặt, năm vùng, mỗi khoa thấy một phần ★ | Mỗi vùng là bản mã riêng; phần ngoài quyền không tồn tại trên máy bác sĩ |
| K2 | Bác sĩ chỉ thấy phiếu khám khoa mình | *Khoa* là thuộc tính ABE; "không thấy" ≠ "bình thường" |
| K3 | Người nhập cách ly | Quyền theo `Author:<tài khoản>`, không theo vai trò chung hay máy |
| K4 | Máy chủ chỉ giữ bản mã ("mù") | Lộ CSDL vẫn không đọc được; tra theo CCCD chỉ qua chỉ mục mù |
| K5 | Quản trị không đọc được bệnh án | Quyền quản trị và quyền đọc tách rời; quản trị không có thuộc tính ABE |
| K6 | Giám sát: MFA + lý do | `Auth:MFA` là thuộc tính ABE; thiếu thì có khoá Giám sát cũng không giải mã |
| K7 | Thu hồi quyền ngay; đổi mật khẩu không mất dữ liệu | Quyền gắn thuộc tính theo thời điểm; khoá cấp theo tài khoản |
| K8 | Mô phỏng bị tấn công | Màn quản trị tự phát hiện và báo đỏ |

Trọng tâm khi trình bày: **K4, K5, K7**. Bản chạy tự động 12 kịch bản chứng minh có ✓/✗: `npx tsx app/test-ui/demo-chung-minh-abe.ts`.
Trạng thái kiểm lại lần cuối: **K1, K4, K5, K7, K8 đã chạy lại**; K2, K3, K6 chưa chạy lại sau các lần sửa runner gần đây.

---

## 11. Kiểm thử và thực nghiệm

**Bộ kiểm thử:** 33 tệp test TypeScript (`security/src/**`, `app/web/src`) và 16 tệp test Java (`security/storage/src/test`). Mỗi test e2e tự dựng **máy chủ tạm** (Spring HTTPS + 3 nút, cổng ngẫu nhiên, dữ liệu tạm) nên không đụng `data-research/`. Nên chạy **từng tệp**.

**Thực nghiệm ABE (báo cáo 13/11/2026, mỗi nhận định ghi "đã tái hiện" hay "suy ra"):**

| Thực nghiệm | Tệp test | Kết quả chính |
|---|---|---|
| Policy "động" | `abe-chinh-sach-dong.e2e.test.ts` | Phiên đang mở bị chặn **ngay yêu cầu kế tiếp** (~13 ms loopback); bản mã mới không mở được bằng khoá cũ; **bản mã đã sao chép + khoá cũ vẫn mở được** (giới hạn ABE) |
| Ảnh đối chứng ABE/B0/B1 | `abe-doi-chung-anh.e2e.test.ts` | Kẻ có CSDL + khoá máy chủ: B0 lộ **6/6**, ABE **0/6**; B1 giống ABE về quyền đọc nhưng lộ 6/6 nếu chiếm KMS |
| Truyền tải HTTP/HTTPS từng chặng | `abe-truyen-tai.e2e.test.ts` | Proxy nghe lén không thấy họ tên/CCCD ở mọi chặng; cổng Bộ Y tế HTTP từng lộ **siêu dữ liệu** |
| Phá hoại header | `abe-pha-hoai-header.e2e.test.ts` | Tìm ra 2 lỗi riêng của app (xem mục 12) |
| Quyền theo tác giả/khoa/ảnh | `authorship.e2e.test.ts` | Bác sĩ khoa khác và Quản trị đều không mở được; sửa 1 byte/tráo bản mã bị phát hiện |
| Giám sát + MFA | `giamsat.e2e.test.ts` | Bỏ `Auth:MFA` thì không giải mã dù có `Role:GiamSat` |
| Khoá ngưỡng | `rw15.test.ts` | Bất kỳ 2/3 nút tạo khoá dùng được; 1 nút không đủ |

**Kết quả đã ghi nhận** (báo cáo 13/11): chạy tuần tự 57/57 và 98/98 test đạt ở các nhóm chính; giao diện quản lý thuộc tính 10/10. Gần đây: `static-server.test.ts` 7/7 (cổng HTTPS, chuyển hướng, CSP/SRI). **Ngày 08/12/2026** (sau khi thêm hệ agent): toàn bộ TypeScript chạy tuần tự đạt **272/272** (33/33 tệp), Java đạt **95/95**; `abe-pha-hoai-header` chạy lại sau bản vá cuối đạt 8/8. Chạy song song cả bộ trên máy yếu có thể làm vài test hết giờ (không phải lỗi chức năng) — dùng `--no-file-parallelism`.

---

## 12. Điểm yếu đã tìm và tình trạng

| # | Điểm yếu | Loại | Tình trạng |
|---|---|---|---|
| W1 | Người đọc hợp lệ bọc lại header chung sang policy của mục khác → cả lô mất khả năng giải mã | Lỗi riêng của app | **Đã vá** (`validateHeaderRewrap`, `403 POLICY_MISMATCH`) |
| W2 | Cổng Bộ Y tế chạy HTTP → lộ siêu dữ liệu (không lộ nội dung) | Cấu hình | **Đã vá** ở `research-server.ts` (HTTPS). Luồng cũ (`demo.ts`, chưa có TLS): cổng giờ **chỉ nghe loopback** nên không lộ ra mạng (đặt `MEDABE_BYT_BIND_ALL=1` nếu cố ý mở) |
| W3 | App web qua HTTP, không SRI → kẻ ở giữa sửa JS | Chung cho app mã hoá phía trình duyệt | **Đã vá phần vá được**: HTTPS + chuyển hướng 308 + SRI + CSP. Còn: SRI chỉ phủ JS/CSS vào đầu; truy cập từ chính máy chủ vẫn HTTP loopback; chưa thử trên máy thứ hai thật |
| W4 | Không thu hồi được khoá đã cấp / bản mã đã sao chép | **Cố hữu ABE** | Giảm bằng epoch + bọc lại, không xoá được |
| W5 | 2/3 nút cấp khoá bị chiếm | Suy ra từ thiết kế | Chưa tấn công thử; cả 3 nút chạy chung máy trong demo (có `tach-nut.ts`, `node-server.ts` để tách) |
| W6 | Người được đọc chép bản rõ | Cố hữu | Giảm: Giám sát cần MFA + lý do, cảnh báo đọc dồn dập |
| W7 | Máy chủ thấy siêu dữ liệu | Cố hữu theo thiết kế | — |
| W8 | Ghi đè header bằng **khoá bọc rác** làm người khác không mở được | Lỗi riêng của app (máy chủ không có DEK để kiểm) | **Thu hẹp (08/12/2026)**: chỉ nhận bọc lại khi khoá đang lưu đã lỗi thời (`409 REWRAP_NOT_NEEDED`/`EPOCH_STALE`); luôn giữ khoá gốc + 4 bản gần nhất; agent lần ra người ghi và đề xuất khôi phục chờ quản trị duyệt. **Còn khe**: ngay sau khi epoch đổi, người đầu tiên bọc lại vẫn ghi được khoá rác |
| W9 | **Nút cấp khoá tin đánh giá của backend** (luồng nghiên cứu): khi đổi vé, nút cấp đúng danh sách thuộc tính backend trả về cho GID đó (`node.ts` → `/v2/partials`, `ResearchKeyController.redeem`) | Suy ra từ thiết kế (đọc mã) | **Giảm thiểu bằng chế độ tùy chọn "nút độc lập" (`strictGrants`, `NODE_STRICT_GRANTS=1`, mặc định TẮT).** Mặc định kẻ chiếm backend vẫn khai được GID/thuộc tính bất kỳ. Khi bật, mỗi nút tự kiểm chữ ký thiết bị đã ghim trên vé, chống dùng lại vé, và chỉ cấp theo sổ riêng do quản trị nút duyệt (`nut-duyet.ts`: danh-sach / duyet / so / thu-hoi). Đã kiểm bằng test đơn vị (`node-strict.test.ts`) và e2e Spring thật (`strict-grants.e2e.test.ts`); chưa thử trên nhiều máy thật, và vẫn cần quản trị nút xác minh người thật bằng kênh ngoài |
| W10 | Một yêu cầu có địa chỉ dị dạng (`GET /%`, `//[`) làm **sập tiến trình** máy chủ giao diện (kéo theo 3 nút cấp khoá chạy cùng tiến trình) và cổng truy cập từ xa | Lỗi riêng của app (từ chối dịch vụ) | **Đã vá** (bắt lỗi, trả `400`); có test `static-server.test.ts`, `public-gateway.test.ts` |

**Còn lại, nói thẳng:** 3 nút mặc định chạy chung một máy (đã có công cụ tách nút + bản Linux, `tach-nut.ts`; **chưa kiểm chứng trên nhiều máy thật**; máy ảo cùng máy vật lý không tính là máy riêng); thông báo ra ngoài mới có Telegram/webhook/cửa sổ Windows cho sự cố mức CRITICAL (chưa có email/SMS); bản đóng gói `release/` (05/11) chưa có các thay đổi mới; mô phỏng B0/B1 trong tiến trình (không có KMS/mạng thật); biểu mẫu chưa đối chiếu đầy đủ với quy định hiện hành (Thông tư 25/2026) — **chưa xác minh**.

---

## 13. Quá trình thực hiện (theo mốc có bằng chứng)

| Giai đoạn | Nội dung |
|---|---|
| 1. Lõi ABE | CP-ABE RW15 (BLS12-381), LSSS, khoá ngưỡng 2/3, lai AES-GCM, header chung, bọc lại; 3 nút cấp khoá; máy chủ lưu trữ Spring; chế độ thiết bị |
| 2. Chế độ tài khoản | Đăng nhập, phiên, thiết bị, PoP, vé cấp khoá, PDP, giờ làm việc, thuộc tính `Author`, bác sĩ nhiều khoa |
| 3. Dữ liệu y tế | Phiếu khám nhiều mục, import Excel, chỉ mục mù, báo cáo, cổng Bộ Y tế, app phụ huynh |
| 4. Ảnh theo vùng | Mã hoá từng vùng, trợ lý gợi ý, ảnh gốc chỉ tác giả, kiểm toàn vẹn |
| 5. Giám sát và MFA | Vai trò Giám sát, TOTP, `Auth:MFA` là thuộc tính ABE, duyệt bởi quản trị khác |
| 6. Quản trị an toàn | MFA quản trị, quên mật khẩu có xác minh, giới hạn thiết bị |
| 7. Nghiên cứu ABE (13/11) | Đối chứng B0/B1, policy động, hạn chế/khôi phục tài khoản, truyền tải HTTP/HTTPS, phá hoại header; vá W1, W2; giảm thiểu W8 |
| 8. Ảnh chân dung và demo (gần đây) | Nhận diện khuôn mặt chia vùng, mục *Ảnh* trong phiếu khám, dữ liệu Longwell 102 người, kịch bản K1–K8 chạy bằng một lệnh |
| 9. Quản trị gọn + cảnh báo + W3 | Giao diện quản trị chia tab, đèn trạng thái và thanh cảnh báo, sửa lỗi nhật ký rỗng, HTTPS + SRI + CSP |
| 10. Agent chống tấn công web (07/12) | Phát hiện, chặn, khoá IP, báo khẩn; vá W10 |
| 11. Hệ nhiều agent có kiểm soát (08/12) | 6 agent, quyền, phê duyệt, giới hạn, điều kiện dừng, bản khai báo; thu hẹp W8 |

Lịch sử git: commit đầu 25/10/2026; ba commit ngày 14/11/2026 (báo cáo ABE, đưa `app/web/src/data/` lên, ảnh chữ ký minh hoạ).

---

## 14. Cách chạy

```powershell
# Lần đầu (cần mạng): cài thư viện, build máy chủ và giao diện
npm install
cd security\storage; .\mvnw.cmd -DskipTests package; cd ..\..
npm run web:build

# Chạy máy chủ demo (bấm là chạy) rồi mở http://localhost:5180
Chay-Demo-KSK-Moi.cmd            # hoặc: launcher\restart-demo.ps1 -Yes

# Kịch bản trình diễn (một lệnh mỗi kịch bản)
npm run k1   ...   npm run k8

# Thực nghiệm ABE (mỗi lệnh dựng máy chủ tạm; chạy từng tệp)
npx vitest run security/src/client/abe-chinh-sach-dong.e2e.test.ts
npx vitest run security/src/client/abe-doi-chung-anh.e2e.test.ts
npx vitest run security/src/client/abe-truyen-tai.e2e.test.ts
npx vitest run security/src/client/abe-pha-hoai-header.e2e.test.ts
```

Lưu ý trên Windows: chạy từ PowerShell với ổ đĩa **viết hoa** (`Set-Location E:\TLCN\medabe`), nếu không vitest báo "failed to find the current suite". Cần Node 24 và JDK 25.

---

## 15. Bản đồ mã nguồn (đọc theo thứ tự này)

| Muốn hiểu | Đọc |
|---|---|
| Mật mã ABE | `security/src/abe/rw15.ts` (đầu tệp có mô tả lược đồ), `lsss.ts`, `policy.ts` |
| Nút cấp khoá | `security/src/authority/node.ts` |
| Phía máy khách: ghi/đọc/xin khoá | `security/src/client/medclient.ts` (`saveRecord`, `ensureKeys`, `openRecord`) |
| Sinh policy từ ma trận | `security/src/client/app-policy.ts`, `security/storage/src/main/resources/research-policy.json` |
| Ảnh theo vùng | `security/src/client/imaging.ts`, `face-regions.ts`, `advisor.ts`, `app/web/src/ImagesPage.tsx`, `app/web/src/face.ts` |
| Máy chủ: kiểm quyền, thuộc tính, vé | `research/PolicyService.java`, `ResearchKeyController.java`, `ResearchGateFilter.java`, `IdentityService.java`, `LegacyBridge.java` |
| Epoch | `service/EpochService.java` |
| Quản trị, hạn chế, nhật ký | `research/ResearchAdminController.java`, `app/web/src/Accounts.tsx`, `Alerts.tsx` |
| Cổng Bộ Y tế, phụ huynh | `security/src/byt/gateway.ts`, `security/src/client/parent.ts` |
| Dựng máy chủ demo | `security/src/deploy/research-server.ts`, `research-stack.ts`, `static-server.ts`, `web-headers.ts` |
| Kịch bản demo | `app/test-ui/kich-ban.ts`, `app/test-ui/demo-chung-minh-abe.ts` |

Tài liệu đi kèm: `README.md`, `BAO_CAO_THUC_NGHIEM_ABE.md` (báo cáo đầy đủ, mục 3–9 là lõi), `KICH_BAN_ABE_TIEU_BIEU.md`, `TAI_KHOAN_NHAN_VIEN_DEMO.md`.

---

## 16. Nói với thầy thế nào

> Trong hệ thống thông thường, dữ liệu mã hoá khi lưu nhưng **máy chủ giữ khoá và tự giải mã** sau khi kiểm quyền; chiếm được máy chủ hay khoá của nó là đọc được tất cả. Với CP-ABE, **máy chủ chỉ giữ bản mã**. Mỗi hồ sơ, thậm chí từng **vùng ảnh**, được khoá bằng một **chính sách thuộc tính** như "người nhập, hoặc bác sĩ **và** khoa Mắt, hoặc giám sát **và** vừa xác thực MFA". Khoá giải mã được cấp theo thuộc tính của tài khoản bởi **3 nút, cần 2 nút đồng thuận**, và giải mã ở **máy người dùng**. Em thử với ảnh nhiều vùng: hai bác sĩ cùng cầm bản mã nhưng chỉ bác sĩ đúng khoa mở được vùng của mình; khi kẻ tấn công có khoá phía máy chủ, cách thông thường lộ 6/6 mảnh còn ABE là 0/6. Em cũng so với phương án khoá nhóm do KMS giữ: **quyền đọc giống hệt**, khác là ABE không có một chỗ giữ khoá của mọi khoa — đổi lại chậm hơn 2–3 bậc và header lớn hơn nhiều. Khi nghi tài khoản bị chiếm, quản trị **hạn chế** quyền: phiên đang mở bị chặn ngay, dữ liệu mới không mở được bằng khoá cũ, nhưng **bản mã đã sao chép kèm khoá cũ vẫn mở được dữ liệu cũ — đó là giới hạn cố hữu của ABE**. ABE bảo vệ **nội dung**, TLS bảo vệ **kết nối**; hai lớp bổ sung nhau.

**Câu hỏi dễ gặp:**

| Câu hỏi | Trả lời |
|---|---|
| ABE có an toàn hơn mọi cách thường không? | Không. Với khoá nhóm do KMS giữ thì quyền đọc giống nhau; ABE khác ở chỗ phải tin ai và cách quản khoá. Cách thường đủ khi một tổ chức tin hoàn toàn quản trị máy chủ/KMS. |
| Sao không cho ABE mã luôn dữ liệu? | ABE rất chậm với dữ liệu lớn; nên dùng lai: ABE bọc DEK 32 byte, AES-GCM mã dữ liệu. Nhờ vậy còn bọc lại DEK được mà không đụng dữ liệu. |
| Thu hồi quyền có hiệu lực ngay không? | **Quyền truy cập** (máy chủ chặn) có hiệu lực ngay. **Khả năng giải mã** chỉ đổi cho bản mã mới hoặc đã bọc lại; bản đã sao chép thì không rút được. |
| Hai người gộp khoá lại thì sao? | Không được: khoá gắn `H(gid)` của từng tài khoản nên ghép khoá hai người không cho ra khoá phiên (chống thông đồng). |
| 3 nút để làm gì? | Chia bí mật gốc theo Shamir 2/3: một nút bị hack không giả mạo được khoá. Trong demo 3 nút chung một máy nên chưa tách quyền thật. |
| Quản trị viên có đọc được bệnh án không? | Không. Quản trị không có thuộc tính ABE nào và policy không có nhánh dành cho quản trị. |
| Đồ án dùng AI ở đâu? | Chỉ nhận diện khuôn mặt (học máy, chạy trong trình duyệt) để đề xuất vùng; bảo mật và cảnh báo dùng luật/mật mã. Lớp Gemini có sẵn nhưng tắt. |

---

## 17. Tài liệu tham khảo

1. V. Goyal, O. Pandey, A. Sahai, B. Waters. *Attribute-Based Encryption for Fine-Grained Access Control of Encrypted Data.* ACM CCS 2006. (KP-ABE)
2. J. Bethencourt, A. Sahai, B. Waters. *Ciphertext-Policy Attribute-Based Encryption.* IEEE S&P 2007. (CP-ABE)
3. Y. Rouselakis, B. Waters. *Efficient Statically-Secure Large-Universe Multi-Authority Attribute-Based Encryption.* Financial Cryptography 2015; ePrint 2015/016. (**lược đồ dự án dùng**)
4. A. Sahai, H. Seyalioglu, B. Waters. *Dynamic Credentials and Ciphertext Delegation for Attribute-Based Encryption.* CRYPTO 2012. (thu hồi bằng cập nhật bản mã)
5. M. Pirretti, P. Traynor, P. McDaniel, B. Waters. *Secure Attribute-Based Systems.* ACM CCS 2006. (hết hạn thuộc tính/rekey — tương ứng epoch)
6. E. Rescorla. *TLS 1.3.* RFC 8446 (2018).
7. NIST SP 800-38D (AES-GCM); NIST SP 800-57 (quản lý khoá); NIST SP 800-162 (ABAC).

*Các nguồn 1, 5, 7 là từ kiến thức, chưa tra lại toàn văn.*
