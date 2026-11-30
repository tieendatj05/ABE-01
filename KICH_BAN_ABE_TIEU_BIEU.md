# Kịch bản ABE tiêu biểu: hướng dẫn thực hiện và ảnh minh chứng cho tiểu luận

Ý chính cả bộ: **cùng một hồ sơ, mỗi người mở ra một phần khác nhau. Không phải do giao diện che, mà do máy của họ không có khoá để giải mã phần kia.** Quyền nằm trong chính bản mã (CP-ABE), máy chủ không thể "lỡ tay" cho xem.

Tiểu luận trình bày **6 kịch bản chạy tay** (K1, K2, K4, K5, K6, K7) và **1 lần chạy tự động** (S1–S12). File này cho biết với mỗi kịch bản: chạy lệnh nào, màn hình sẽ hiện gì, và **ảnh minh chứng nào được lấy**.

Mọi ảnh đều là **màn hình app trong trình duyệt** (cùng kiểu ảnh K1 và K2), không phải ảnh terminal.

---

## 1. Tình trạng và số ảnh

| Kịch bản | Chứng minh | Lệnh | Số ảnh | Tình trạng |
|---|---|---|---|---|
| K1 | Một ảnh mặt, năm vùng, mỗi khoa thấy một phần | `npm run k1` | 6 | Xong, đã vào Word (Hình 4.1–4.4) và slide 15 |
| K2 | Bác sĩ chỉ thấy khối khám của khoa mình | `npm run k2` | 1 | Xong, đã vào Word (Hình 4.5) |
| K4 | Máy chủ chỉ giữ bản mã ("mù") | `npm run k4 -- --an --chup` | 1 | Cần làm |
| K5 | Quản trị mạnh nhưng không đọc được bệnh án | `npm run k5 -- --an --chup` | 2 | Cần làm |
| K6 | Giám sát phải có MFA và nêu lý do | `npm run k6 -- --an --chup` | 2 | Cần làm |
| K7 | Thu hồi quyền có hiệu lực ngay | `npm run k7 -- --an --chup` | 2 | Cần làm |
| S1–S12 | 12 kịch bản chứng minh chạy tự động | `npx tsx app/test-ui/demo-chung-minh-abe.ts` | 1 | Cần làm |

**Thứ tự chạy** (S1–S12 phải chạy trước K6, vì `giamsat01` chỉ được 1 máy; K5 phải chạy trước K7 để màn nhập mã MFA còn hiện). Mở PowerShell ở `E:\TLCN\medabe` và dán:

```
npx tsx app/test-ui/demo-chung-minh-abe.ts 2>&1 | Tee-Object -FilePath .test-runs\s1-s12-ket-qua.txt
npm run k4 -- --an --chup
npm run k5 -- --an --chup
npm run k6 -- --an --chup
npm run k7 -- --an --chup
```

Mỗi lệnh chạy khoảng 1–3 phút; K7 lâu nhất. Lệnh nào báo `✗ LỖI` thì dừng lại và gửi dòng lỗi.

---

## 2. Chuẩn bị chung

1. **Máy chủ demo đang chạy.** Kiểm tra: mở http://localhost:5180 thấy màn đăng nhập. Nếu chưa chạy, lệnh `npm run kN` tự bật máy chủ (hiện một cửa sổ đen, đừng đóng nó, chờ 20–40 giây).
2. Mở terminal ở thư mục dự án `E:\TLCN\medabe`.
3. **Mỗi lần chỉ chạy một kịch bản.** Đừng mở app bằng các tài khoản mẫu ở nơi khác trong lúc kịch bản đang chạy.
4. **Ảnh được chương trình tự chụp.** `--chup` lưu ảnh từng cửa sổ vào `E:\TLCN\medabe\.test-runs\kich-ban\` (tên dạng `kN-...png`); `--an` chạy ẩn (không hiện cửa sổ) và cho khung ảnh đồng đều 1366×900. Không cần chụp tay. Dải chú thích xanh đậm ở đáy mỗi ảnh là do chương trình vẽ; khi đưa vào Word, phần đó được cắt bỏ.
5. **Riêng tư.** Các kịch bản dùng mã tạm (không phải CCCD thật). Họ tên, ngày sinh, điện thoại của người thật trong danh sách và phiếu hành chính được làm mờ sẵn (đừng thêm `--hien-ten`). Ảnh mặt là ảnh người lạ (London Face Lab, CC BY 4.0). Bệnh nhân của K4 là người giả.

### Lỗi thường gặp
- **`Chưa có bí mật MFA của ... trong .demo-mfa.json`**: chạy một lần `npx tsx app/test-ui/demo-chung-minh-abe.ts --chi=S4,S10` rồi chạy lại kịch bản.
- **`Không vượt được MFA`**: bí mật MFA trong `.demo-mfa.json` không còn khớp với máy chủ; cần đặt lại MFA của tài khoản đó.
- **`Navigation timeout of ... exceeded`**: máy chủ nạp chậm; chạy lại.
- **`DEVICE_LIMIT`** (đủ 5 máy): kịch bản tự thu hồi máy cũ. Nếu vẫn lỗi, chạy `npx tsx app/test-ui/demo-don-thiet-bi.ts`.
- **Báo lỗi ở một bước**: chương trình lưu ảnh lúc lỗi (`kN-LOI-*.png`) cạnh các ảnh kia.
- **`giamsat01` chỉ được 1 máy**: chạy K6 ở chế độ ẩn (`--an`) đăng ký một máy riêng và thu hồi máy cũ nhất; lần chạy K6 có cửa sổ kế tiếp sẽ tự thu hồi lại như vậy.

---

## 3. Dữ liệu dùng để trình diễn

| Đơn vị | Có gì |
|---|---|
| **10 - CÔNG TY CNM LONGWELL** | 102 người, ai cũng có ảnh mặt và X-quang răng. Danh sách mã tạm: `E:\TLCN\du-lieu-anh\_ANH_MAT_THAT\CCCD-CO-ANH-LONGWELL.txt` (mở bằng Notepad; đừng dùng file `da-gan-CNM-LONGWELL.csv`, Excel đã làm tròn mã thành `7.70021E+11`). K1, K2, K6 mặc định dùng người đầu danh sách. |
| **03 - CÔNG TY TNHH MẪU C** | 50 người, CCCD `999000100001` … `999000100050`, mỗi người có ảnh mặt và X-quang |

Tài khoản và mật khẩu mẫu: xem `TAI_KHOAN_NHAN_VIEN_DEMO.md`. Đơn vị LONGWELL chứa **tên thật** của nhân viên: tra bằng mã, đừng mở cả danh sách trên màn chiếu. Nguồn ảnh: London Face Lab (DeBruine & Jones 2017, CC BY 4.0) và Panoramic radiography database (Román et al. 2021, CC BY 4.0).

---

## 4. Từng kịch bản

### K1. Một ảnh mặt, năm vùng, mỗi khoa thấy một phần (đã xong, 6 ảnh)

**Chứng minh:** mỗi vùng ảnh là một bản mã riêng, khoá riêng. Phần ngoài quyền không hề tồn tại trên máy bác sĩ, không có chuyện "mở F12 là thấy".

Ảnh đã dùng: màn nhập ảnh với năm khung vùng (`k1form`); `nhaplieu01` thấy ảnh gốc và `bsmat01` chỉ thấy vùng mắt (`k1ab`); `bstmh01` thấy mũi và hai tai, `bsrhm01` thấy miệng, hàm và phim X-quang (`k1cd`); `bsnhi01` không có ảnh nào thuộc quyền (`k1e`).

Làm lại nếu cần: `npm run k1` (5 cửa sổ, mỗi cửa sổ một tài khoản).

### K2. Bác sĩ chỉ thấy khối khám của khoa mình (đã xong, 1 ảnh)

**Chứng minh:** *khoa* là một thuộc tính ABE. Khối khoa khác hiện ổ khoá "Không hiển thị với tài khoản của bạn… Không suy ra là bình thường" (an toàn chẩn đoán).

Ảnh đã dùng: mục Khám lâm sàng nhìn từ `bsrhm01` (chỉ khối Răng–Hàm–Mặt mở, ba khối khác khoá). Ảnh `bsmat01` giữ lại cho slide.

Làm lại nếu cần: `npm run k2`.

---

### K4. Máy chủ chỉ giữ bản mã ("mù"): 1 ảnh

**Lệnh:** `npm run k4 -- --an --chup`

Chương trình tự đăng nhập nhiều tài khoản, dựng trang "MÁY CHỦ LƯU GÌ cho hồ sơ này?" (nền tối) và mở hai cửa sổ app: `tiepdon01` thấy họ tên, `nhaplieu02` không thấy gì.

**Ảnh dùng:** `k4-may-chu.png`, thấy đủ ba khối:
1. Khối chữ mã: dòng chính sách ABE, chuỗi hex bản mã AES-GCM, khoá AES bị bọc, chỉ mục tra cứu (HMAC).
2. Dải xanh: "✓ Bản lưu KHÔNG chứa họ tên hay CCCD dạng rõ".
3. Bảng "Ai thấy được tên?": `tiepdon01` và các bác sĩ thấy tên; `nhaplieu01`, `nhaplieu02`, `quantri02` hiện ổ khoá; `giamsat01` ghi "chỉ đọc được sau khi nhập mã MFA".

Ảnh dự phòng cho slide: `k4-tiepdon01.png` (tiếp đón thấy tên), `k4-nhaplieu02.png` (nhập liệu 02 không thấy gì).

Bệnh nhân là người giả (`NGUYEN THI BANG CHUNG (gia)`, CCCD `048212604711`), không cần che.

**Chứng minh:** mã hoá ngay trên máy nhân viên; lộ cả tệp CSDL vẫn không đọc được nội dung. Muốn tra theo CCCD, máy chủ chỉ có *chỉ mục mù* (HMAC), không suy ngược ra CCCD.

Bản chữ gọn trong terminal (không dùng làm ảnh): `npx tsx app/test-ui/ten-ma-hoa.ts 999000100001`

---

### K5. Quản trị mạnh nhưng không đọc được bệnh án: 2 ảnh

**Lệnh:** `npm run k5 -- --an --chup`

Chương trình tự đăng nhập `quantri02` và **tự nhập mã 6 số** (bí mật lưu trong `.demo-mfa.json`), nên **không cần điện thoại**. Sau khi vào, nó liệt kê menu quản trị rồi thử đọc hồ sơ bằng chính tài khoản quản trị.

**Ảnh dùng:**

| # | File | Phải thấy |
|---|---|---|
| 1 | `k5-mfa.png` | Màn "xác thực hai lớp": máy chủ đòi mã 6 số trước khi cho vào |
| 2 | `k5-menu.png` | Menu chỉ có Quản trị tài khoản, Trang chủ, Cập nhật, Khoá của tôi, Thoát (không có mục xem bệnh nhân); bảng Tài khoản có cột **Thuộc tính ABE** (`bsmat01`: Role:BacSi, Khoa:Mat; `quantri01`: "không có") |

Ảnh số 2 dùng luôn cho hình "Màn Quản trị tài khoản" ở Chương 3. Ảnh dự phòng cho slide: `k5-doc-ho-so.png` (kết quả khi quản trị thử đọc hồ sơ).

**Chứng minh:** quyền *quản trị hệ thống* và quyền *đọc dữ liệu* là hai thứ tách rời. Quản trị không có thuộc tính ABE nào; chiếm được tài khoản quản trị cũng không đọc được bệnh án.

---

### K6. Giám sát: đọc tất cả nhưng phải có MFA và nêu lý do: 2 ảnh

**Lệnh:** `npm run k6 -- --an --chup`

Chương trình tự đăng nhập `giamsat01`, dừng ở trạng thái chưa nhập mã, rồi tự nhập mã 6 số, nhập lý do, tra cứu một mã tạm và mở hết các mục. **Không cần điện thoại.**

**Ảnh dùng:**

| # | File | Phải thấy |
|---|---|---|
| 1 | `k6-truoc-mfa.png` | Chưa nhập mã: hộp "Xác thực hai lớp (MFA)", ô lý do và ô tra cứu bị khoá |
| 2 | `k6-thay-tat-ca.png` | Sau khi nhập mã và lý do: thấy mọi mục, kể cả "✔ Ảnh gốc đầy đủ"; dòng Hành chính đã làm mờ |

**Chứng minh:** MFA là **một thuộc tính ABE** (`Auth:MFA`). Chính sách của Giám sát là *Role:GiamSat VÀ Auth:MFA*; thiếu thuộc tính thì có khoá Giám sát cũng không giải mã được. Mỗi lần tra cứu được ghi nhật ký kèm lý do; sau 10 phút MFA hết hạn.

---

### K7. Thu hồi quyền có hiệu lực ngay: 2 ảnh

**Lệnh:** `npm run k7 -- --an --chup`

Chương trình tạo một tài khoản bác sĩ **tạm** (`bs.k7.<số>@congty.vn`, khoa Mắt), cho bác sĩ đăng nhập và đọc khối Mắt, chạy qua luồng quên mật khẩu, rồi quản trị bấm **Khoá** tài khoản. Chạy khoảng vài phút.

**Ảnh dùng:**

| # | File | Phải thấy |
|---|---|---|
| 1 | `k7-5-da-khoa.png` | Cửa sổ quản trị: dòng tài khoản bác sĩ ghi "Đã khóa" |
| 2 | `k7-6-bi-thu-hoi.png` | Cửa sổ bác sĩ ngay sau đó: mất kết nối, mọi thao tác bị máy chủ từ chối |

Ảnh dự phòng cho slide: `k7-1-doc-duoc.png` (trước khi bị khoá: bác sĩ Mắt đọc được khối Mắt).

Ghi chú: ảnh này minh hoạ thu hồi bằng cách **khoá tài khoản**. Tài khoản tạm không tự bị khoá nếu kịch bản dừng giữa chừng; nếu gặp lỗi, khoá nó trong Quản trị tài khoản.

**Chứng minh:** quyền gắn với thuộc tính và được cấp theo thời điểm, nên thu hồi có tác dụng ngay ở máy chủ.

---

### S1–S12. Chạy tự động 12 kịch bản chứng minh: 1 ảnh

**Lệnh:** `npx tsx app/test-ui/demo-chung-minh-abe.ts 2>&1 | Tee-Object -FilePath .test-runs\s1-s12-ket-qua.txt` (chạy đủ 12 kịch bản, không thêm `--bo-qua-gio`; S8 chỉ đóng cửa hệ thống khoảng 2 giây rồi trả lịch cũ). Phần `Tee-Object` lưu đầu ra vào `.test-runs\s1-s12-ket-qua.txt` để dựng bảng kết quả.

Mỗi kịch bản in các dòng bằng chứng với dấu ✓ (đạt) hoặc ✗ (không đạt); dòng cuối: `══════════ KẾT QUẢ: N đạt, M không đạt ══════════`.

**Ảnh dùng:** một **bảng kết quả** trong trình duyệt, mỗi dòng là một kịch bản (mã, tên, số kiểm tra đạt trên tổng), kèm dòng tổng. Bảng được dựng từ đầu ra thật của lần chạy; không dùng ảnh terminal vì đầu ra dài hàng chục dòng, không đọc được khi in.

Tác dụng phụ (nói trước): tạo vài tài khoản tạm rồi khoá chúng; S7 gỡ khoa Xét nghiệm của một tài khoản tạm; S10 tạo một tài khoản Giám sát ở trạng thái chờ duyệt rồi khoá nó. Dùng bệnh nhân giả riêng (CCCD `048212604711`), chạy lại an toàn. Chạy một phần: `--chi=S2,S5`.

---

## 5. Bảng đối chiếu: muốn chứng minh gì thì xem kịch bản nào

| Muốn chứng minh | Kịch bản tay | Tự động |
|---|---|---|
| Quyền theo vùng ảnh | K1 | S5 |
| Quyền theo khoa (lâm sàng) | K2 | S2 |
| Cách ly người nhập | K3 | S9 |
| Máy chủ mù / có bản mã cũng vô dụng | K4 | S1, S3, S11 |
| Quản trị không đọc dữ liệu | K5 | S4 |
| Giám sát + MFA | K6 | S10, S12 |
| Thu hồi quyền / chống giả mạo | K7 | S7, S6 |

---

## 6. Hai kịch bản không đưa vào tiểu luận (vẫn dùng để trình diễn)

**K3. Người nhập cách ly** (`npm run k3`; tự động tương ứng: S9). Đăng nhập `nhaplieu01`, đơn vị CNM LONGWELL: thấy toàn bộ danh sách (người này đã nhập). Đăng nhập `nhaplieu02` (cùng vai trò Nhập liệu): "Chưa có hồ sơ". Đăng nhập `nhaplieu01` ở trình duyệt khác: vẫn thấy đủ. `tiepdon01` thấy mục Hành chính của cả đơn vị. Chứng minh: quyền đọc theo tác giả (`Author:<tài khoản>`), không theo vai trò chung hay máy.

**K8. Mô phỏng dò mật khẩu** (`npm run k8`). Quản trị mở tab Cảnh báo; chương trình thử 7 lần mật khẩu sai vào một tài khoản tạm; màn quản trị tự báo đỏ không cần tải lại và tài khoản bị khoá tạm. Đây là giám sát đăng nhập chứ không phải tính chất của ABE, nên không đưa vào tiểu luận.
