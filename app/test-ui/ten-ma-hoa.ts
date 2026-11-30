// CHỨNG MINH TÊN BỆNH NHÂN ĐƯỢC MÃ HOÁ trên máy chủ demo đang chạy (chỉ đọc). Bản NGẮN GỌN (không in họ tên người thật):
//   npx tsx app/test-ui/ten-ma-hoa.ts <CCCD 12 số | họ tên một phần>
// (Muốn xem trên giao diện trình duyệt thay vì cửa sổ lệnh: npm run k4)
import { cleanupDevices, loginDemo, resolvePatients } from './demo-util.js';
import type { RecordRow } from '../../security/src/client/medclient.js';

const arg = process.argv.slice(2).join(' ').trim();
if (!arg) throw new Error('Cú pháp: npx tsx app/test-ui/ten-ma-hoa.ts <CCCD 12 số | họ tên>');
const cccd = (await resolvePatients([arg]))[0];
if (!cccd) { await cleanupDevices(); throw new Error('Không tìm thấy bệnh nhân'); }

const td = await loginDemo('tiepdon01');
const row = (await td.listRecords(cccd)).find((r) => r.type === 'hanhchinh') as (RecordRow & { envelope: { v?: number; headerId?: string; abe?: { policy: string; rows: unknown[] }; ciphertext?: string; wrappedDek?: string } }) | undefined;
if (!row) { await cleanupDevices(); throw new Error('Bệnh nhân này chưa có hồ sơ hành chính'); }
const plain = (await td.openMany([row]))[0]?.data as { hoTen?: string; cccd?: string } | undefined;
// Hồ sơ dùng "khoá chung" (v3): chính sách + khoá AES bị bọc nằm ở TIÊU ĐỀ khoá do máy chủ lưu; bản ghi chỉ có bản mã.
const hdr = row.envelope.v === 3 && row.envelope.headerId ? (await td.api<{ policy: string; wrappedDek: string; abe: { rows: unknown[] } }[]>('GET', `/api/headers?ids=${row.envelope.headerId}`))[0] : undefined;
const policy = (hdr?.policy ?? row.envelope.abe?.policy ?? '').replace(/#\d{4}W\d{2}\.\d+/g, '').replace(/MED:Author:\S+/g, 'Tác giả').replace(/MED:/g, '');
// Chỉ kiểm tra phần MÃ HOÁ (bản mã + tiêu đề khoá), không kiểm các trường nhãn như loại bản ghi ("hanhchinh" chứa chữ "chi" — không phải tên).
const stored = JSON.stringify({ envelope: row.envelope, header: hdr ?? null });
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const parts = (plain?.hoTen ?? '').replace(/\(gia\)/i, '').trim().split(/\s+/).filter((x) => x.length > 2);
const leaks = [plain?.cccd ?? '', ...parts].filter((t) => t && fold(stored).includes(fold(t)));

// Mỗi tài khoản mẫu đăng nhập thật, giải mã thật: thấy tên hay không (giamsat01 chỉ được 1 máy và cần MFA nên không thử ở đây — xem K6).
const accounts = ['tiepdon01', 'bsnhi01', 'bsmat01', 'bsthankinh01', 'bsksk01', 'nhaplieu01', 'nhaplieu02'];
const thay: string[] = [], khong: string[] = ['quantri02 (không có thuộc tính ABE nào)'];      // quản trị không đăng nhập thêm ở đây: tài khoản quản trị còn phải dùng để dọn máy demo
for (const u of accounts) {
  try {
    const c = u === 'tiepdon01' ? td : await loginDemo(u);      // dùng lại phiên Tiếp đón đã đăng nhập (không tạo thêm máy)
    const mine = (await c.listRecords(cccd)).filter((r) => r.type === 'hanhchinh');
    const name = mine.length ? ((await c.openMany(mine))[0]?.data as { hoTen?: string } | undefined)?.hoTen : undefined;
    (name ? thay : khong).push(u);
  } catch (e) { khong.push(u + (/chỉ mục/.test((e as Error).message) ? ' (không có khoá tra cứu)' : '')); }
}
await cleanupDevices();

console.log(`\nK4 — MÁY CHỦ CHỈ GIỮ BẢN MÃ   (hồ sơ CCCD ${cccd})`);
console.log(`  Máy chủ lưu : bản mã ${(row.envelope.ciphertext?.length ?? 0) / 2} byte + khoá bị bọc + chính sách "${policy || '?'}"`);
console.log(leaks.length ? `  Kiểm tra    : ✗ CÓ chứa dạng rõ: ${leaks.join(', ')}` : '  Kiểm tra    : ✓ KHÔNG chứa họ tên / CCCD dạng rõ');
console.log(`  THẤY tên    : ${thay.join(', ') || '(không ai)'}`);
console.log(`  🔒 không thấy: ${khong.join(', ')}  ·  giamsat01 (cần MFA, xem K6)`);
