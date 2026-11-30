// In MÃ 6 SỐ hiện tại (TOTP) của một tài khoản MẪU đã có bí mật trong .demo-mfa.json (ví dụ quantri02, giamsat01).
//   npx tsx app/test-ui/ma-mfa.ts quantri02
// Chỉ dùng cho tài khoản demo trên máy chủ demo của bạn. Tài khoản thật (quantri01…) dùng ứng dụng xác thực trên điện thoại.
// Mã đổi mỗi 30 giây và mỗi mã chỉ dùng được MỘT lần: chạy lệnh rồi nhập ngay.
import { readFileSync } from 'node:fs';
import { totpCode } from '../../security/src/research/totp.js';

const user = process.argv[2];
if (!user) { console.log('Cú pháp: npx tsx app/test-ui/ma-mfa.ts <tên đăng nhập, ví dụ quantri02>'); process.exit(1); }
let all: Record<string, Record<string, string>>;
try { all = JSON.parse(readFileSync('.demo-mfa.json', 'utf8')); } catch { console.log('Không đọc được .demo-mfa.json (chạy trong thư mục dự án; tệp tạo ra khi chạy kịch bản S4/S10).'); process.exit(1); }
const hits = Object.entries(all).filter(([, u]) => u[user]);
if (!hits.length) { console.log(`Chưa có bí mật MFA của ${user} trong .demo-mfa.json.`); process.exit(1); }
const now = Math.floor(Date.now() / 1000);
for (const [url, u] of hits) console.log(`${user} @ ${url}: ${totpCode(u[user], now)}   (còn ~${30 - (now % 30)} giây)`);
