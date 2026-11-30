# Ảnh mẫu để chạy thử MedABE (10 người mỗi loại)

Đây là **bộ ảnh mẫu nhỏ** (khoảng 260 MB) để ai tải repo về cũng chạy thử được phần **ảnh y khoa mã hoá theo vùng**, không cần tải bộ dữ liệu gốc (hàng chục GB).
Toàn bộ là **ảnh công khai, giấy phép CC BY 4.0**, của **người lạ**. Ảnh chỉ để minh hoạ phân quyền ABE, **không** phải ảnh của người trong hồ sơ demo và **không dùng để chẩn đoán**.

| Thư mục | Nội dung | Số lượng | Nguồn |
|---|---|---|---|
| `UPENN-GBM-00001` … `UPENN-GBM-00010` | MRI não DICOM, mỗi bệnh nhân 2 chuỗi: `flair` và `t1-sau-tiem` (khoảng 252 lát mỗi người) | 10 bệnh nhân | UPENN-GBM, TCIA |
| `anh-mat/` | Ảnh mặt chính diện (PNG 800×800 px) tên `001.png` … `009.png`, `016.png`; tuổi/giới/sắc tộc ở `thong-tin-london.csv` | 10 người | Face Research Lab London Set |
| `xquang-rang/` | X-quang răng toàn hàm (PNG) `xq-1.png`, `xq-3.png`, `xq-9.png` … | 10 phim | Panoramic radiography database |

## Cách dùng

### 1. MRI não: nạp tự động vào máy chủ demo

Các thư mục `UPENN-GBM-*` nằm ngay trong thư mục này, đúng cấu trúc script mong đợi. Chỉ cần trỏ `UPENN_OUT` về đây (chạy ở gốc repo):

```bash
# PowerShell:  $env:UPENN_OUT = "du-lieu-anh-mau"
# bash / Git Bash:
export UPENN_OUT=du-lieu-anh-mau

npx tsx app/test-ui/anh-upenn-demo.ts --ke-hoach   # chỉ in kế hoạch, không cần máy chủ
npx tsx app/test-ui/anh-upenn-demo.ts              # nạp thật (cần máy chủ demo đang chạy, xem README gốc)
```

Script gán ngẫu nhiên (hạt giống cố định, kết quả lặp lại được) các chuỗi ảnh cho **10 bệnh nhân giả** có tên và CCCD giả. Ảnh được mã hoá ABE theo vùng: bác sĩ khoa nào chỉ ghép được vùng của khoa mình.
Muốn thêm bệnh nhân khác từ bộ gốc: `npx tsx app/test-ui/tai-upenn.ts UPENN-GBM-00011 UPENN-GBM-00012` (tải từ API công khai của TCIA, không cần tải cả bộ).

### 2. Ảnh mặt và X-quang răng: tải lên bằng giao diện

Đăng nhập tài khoản nhập liệu → **Ảnh CT/MRI** → ô **Tải ảnh mới từ hồ sơ giấy** → **Choose Files** → chọn một file trong `anh-mat/` hoặc `xquang-rang/`.
App tự nhận ra khuôn mặt và chia vùng gán cho từng khoa (mắt / mũi + hai tai / miệng + hàm). Bác sĩ khoa nào đăng nhập chỉ thấy phần của khoa đó.
Mật khẩu tài khoản mẫu: xem `security/src/deploy/research-stack.ts` (chỉ để chạy thử).

Kiểm tra giao diện tự động dùng `016.png` mặc định; đổi ảnh bằng biến môi trường `ANH_MAT`:

```bash
ANH_MAT=du-lieu-anh-mau/anh-mat/001.png npx tsx app/test-ui/anh-mat-ui-check.ts
```

> Các script `anh-mat-that-demo.ts`, `anh-xquang-rang-demo.ts` nạp hàng loạt cho cả một công ty và cần danh sách người thật (kèm họ tên) **không nằm trong repo**, nên không chạy được với bộ mẫu này. Hãy dùng cách tải lên ở trên.

## Lấy đủ bộ dữ liệu gốc

- **UPENN-GBM**: https://doi.org/10.7937/TCIA.709X-DN49 (TCIA, khoảng 139 GB; hoặc tải từng bệnh nhân bằng `tai-upenn.ts`).
- **Face Research Lab London Set** (102 người): https://doi.org/10.6084/m9.figshare.5047666.v5
- **Panoramic radiography database** (598 phim): https://doi.org/10.5281/zenodo.4457648

## Ghi nguồn (bắt buộc theo CC BY 4.0)

- Bakas S. et al., *Multi-parametric magnetic resonance imaging (mpMRI) scans for de novo Glioblastoma (GBM) patients from the University of Pennsylvania Health System (UPENN-GBM)*, The Cancer Imaging Archive, 2021. DOI 10.7937/TCIA.709X-DN49. Giấy phép CC BY 4.0. Dữ liệu người thật **đã ẩn danh**: không tìm cách nhận dạng lại.
- DeBruine L., Jones B. (2017), *Face Research Lab London Set*, figshare. DOI 10.6084/m9.figshare.5047666.v5. CC BY 4.0.
- Román J.C.M. et al. (2021), *Panoramic radiography database*, Zenodo, DOI 10.5281/zenodo.4457648; bài báo: Sensors 21, 3110, https://doi.org/10.3390/s21093110. CC BY 4.0.

Ảnh đã được chỉnh kích thước cho app: ảnh mặt cắt vuông và thu nhỏ còn 800×800 px, X-quang đổi từ JPEG gốc (khoảng 2041×1024) sang PNG 1200 px chiều rộng; MRI giữ nguyên DICOM. Tác giả gốc không bảo trợ cho dự án này.
