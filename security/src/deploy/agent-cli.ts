// Công cụ cho người vận hành, chạy NGAY TRÊN MÁY CHỦ (đọc token quản trị trong thư mục dữ liệu):
//   npm run agent:baocao                 → ghi bản khai báo agent (tác vụ, quyền, phê duyệt, giới hạn, điều kiện dừng, số liệu) ra tệp .md
//   npm run agent:dung                   → DỪNG KHẨN CẤP mọi agent khi không vào được giao diện
//   npm run agent:chay -- "lý do"        → cho các agent chạy lại
// Biến tuỳ chọn: RESEARCH_DATA_DIR (mặc định data-research), RESEARCH_PORT (8443).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:https';
import { join, resolve } from 'node:path';

const dir = resolve(process.env.RESEARCH_DATA_DIR ?? 'data-research');
const secretsFile = join(dir, 'secrets.json');
const caFile = join(dir, 'tls', 'ca.pem');
if (!existsSync(secretsFile) || !existsSync(caFile)) {
  console.error(`Không thấy ${secretsFile} hoặc ${caFile}. Hãy chạy máy chủ nghiên cứu một lần trước.`);
  process.exit(2);
}
const { adminToken } = JSON.parse(readFileSync(secretsFile, 'utf8')) as { adminToken: string };
const ca = readFileSync(caFile, 'utf8');

const call = <T>(method: string, path: string, body?: unknown) => new Promise<T>((done, fail) => {
  const data = body === undefined ? undefined : JSON.stringify(body);
  const req = request({
    host: 'localhost', port: Number(process.env.RESEARCH_PORT ?? 8443), path, method, ca, timeout: 10_000,
    headers: { 'x-admin-token': adminToken, ...(data ? { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(data)) } : {}) },
  }, (res) => {
    let text = '';
    res.on('data', (c) => (text += c));
    res.on('end', () => (res.statusCode === 200 ? done(JSON.parse(text) as T) : fail(new Error(`HTTP ${res.statusCode} ${text.slice(0, 200)}`))));
  });
  req.on('timeout', () => req.destroy(new Error('quá thời gian')));
  req.on('error', fail);
  req.end(data);
});

const [cmd = 'baocao', ...rest] = process.argv.slice(2);
try {
  if (cmd === 'baocao') {
    const file = join(dir, 'khai-bao-agent.md');
    writeFileSync(file, (await call<{ markdown: string }>('GET', '/api/admin/agents/report')).markdown, 'utf8');
    console.log(`Đã ghi ${file}`);
  } else if (cmd === 'dung') {
    await call('POST', '/api/admin/agents/stop', { stopped: true, reason: rest.join(' ') || 'dừng khẩn cấp từ dòng lệnh' });
    console.log('ĐÃ DỪNG KHẨN CẤP: các agent chỉ còn theo dõi và cảnh báo. Cho chạy lại: npm run agent:chay -- "lý do"');
  } else if (cmd === 'chay') {
    const reason = rest.join(' ').trim();
    if (reason.length < 8) { console.error('Cần lý do ít nhất 8 ký tự: npm run agent:chay -- "đã xử lý xong sự cố"'); process.exit(2); }
    await call('POST', '/api/admin/agents/stop', { stopped: false, reason });
    console.log('Các agent đã chạy lại.');
  } else {
    console.error('Lệnh: baocao | dung | chay "<lý do>"');
    process.exit(2);
  }
} catch (e) {
  console.error(`Không gọi được máy chủ (đã chạy Chay-MayChu-NghienCuu chưa?): ${(e as Error).message}`);
  process.exit(1);
}
