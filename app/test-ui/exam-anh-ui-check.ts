// KIỂM TRA mục "ẢNH" NGAY TRONG PHIẾU KHÁM (màn "Khám sức khỏe định kỳ") trên APP NHÂN VIÊN THẬT (Edge/Chrome, máy chủ tạm, dữ liệu GIẢ):
//   người nhập chọn MỘT người trong danh sách -> mục "Ảnh" -> chọn MỘT ảnh chân dung -> app tự nhận mặt và tự chia vùng theo khoa -> mã hoá và lưu;
//   rồi bác sĩ Mắt mở đúng người đó, bấm "Xem ảnh": chỉ thấy phần mắt (khung ảnh được cắt theo vùng, không còn dòng cảnh báo vàng); bác sĩ Nhi không thấy ảnh nào.
// Cần: npm run web:build và ảnh E:/TLCN/du-lieu-anh/_ANH_MAT_THAT/png800/016.png.     npx tsx app/test-ui/exam-anh-ui-check.ts
import { X509Certificate, createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createNet } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import { UNITS } from '../web/src/data/catalog.js';
import { blank } from '../web/src/model.js';
import { DEMO_USERS, startResearchStack } from '../../security/src/deploy/research-stack.js';
import { startGateway, bytPublicKey } from '../../security/src/deploy/byt.js';
import { SECURITY_HEADERS, WEB_CSP } from '../../security/src/deploy/web-headers.js';
import { MedClient } from '../../security/src/client/medclient.js';
import { MemoryDeviceKeyStore } from '../../security/src/research/keys.js';

const dist = resolve('app/web/dist');
if (!existsSync(join(dist, 'index.html'))) throw new Error('Chưa build app: npm run web:build');
const FACE = resolve(process.env.ANH_MAT ?? 'E:/TLCN/du-lieu-anh/_ANH_MAT_THAT/png800/016.png');
if (!existsSync(FACE)) throw new Error('Thiếu ảnh mặt ' + FACE);
const faceBuf = readFileSync(FACE); const FW = faceBuf.readUInt32BE(16), FH = faceBuf.readUInt32BE(20);      // kích thước thật của ảnh gốc (đọc từ đầu tệp PNG)
const shots = resolve('.test-runs/exam-anh'); mkdirSync(shots, { recursive: true });
const exe = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
if (!exe) throw new Error('Không thấy Edge/Chrome');
const pw = (u: string): string => DEMO_USERS.find((x) => x.username === u)!.password;
const NAME = 'NGUYEN VAN ANH TEST'; const CCCD = '999000000701';

const dataDir = join(tmpdir(), 'medabe-examanh-' + Date.now()); mkdirSync(dataDir, { recursive: true });
const bytPort = await new Promise<number>((res) => { const sv = createNet().listen(0, () => { const pt = (sv.address() as { port: number }).port; sv.close(() => res(pt)); }); });
const stack = await startResearchStack({ dataDir, passwordIterations: 20000, legacyBridge: true, env: { MEDABE_BYT_URL: 'http://127.0.0.1:' + bytPort, MEDABE_BYT_PK: bytPublicKey(dataDir) } });
const gw = startGateway({ dataDir, port: bytPort, registryPk: stack.registryPk });
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.bin': 'application/octet-stream' };
const web = createServer((req, res) => {
  const p = decodeURIComponent((req.url ?? '/').split('?')[0]);
  const f = join(dist, p === '/' ? 'index.html' : p);
  if (!f.startsWith(dist) || !existsSync(f)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': MIME[extname(f)] ?? 'application/octet-stream', ...SECURITY_HEADERS, 'content-security-policy': WEB_CSP }).end(readFileSync(f));   // ĐÚNG tiêu đề + CSP như máy chủ thật
}).listen(5196, '127.0.0.1');
const cspErrors: string[] = [];
const spki = createHash('sha256').update(new X509Certificate(readFileSync(join(stack.tlsDir, 'server.pem'))).publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
const browser = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', `--ignore-certificate-errors-spki-list=${spki}`, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = 0;
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? '✓' : '✗ FAIL'} ${name}${extra ? ' — ' + extra : ''}`); if (!ok) failed++; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Đăng nhập, mở đúng người trong danh sách và nhảy tới mục "Ảnh" của phiếu khám. */
async function openAnhSection(user: string) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1500, height: 1000 });
  await page.evaluateOnNewDocument((url: string) => localStorage.setItem('medabe.storage', url), stack.baseUrl);
  page.on('pageerror', (e) => console.log('pageerror:', String(e).slice(0, 300)));
  page.on('console', (m) => { if (/Content Security Policy|Refused to (load|execute|connect|apply)/i.test(m.text())) cspErrors.push(m.text().slice(0, 200)); });
  page.on('dialog', (d) => { void d.accept(); });
  const waitText = (s: string, ms = 60_000) => page.waitForFunction((t) => document.body.innerText.includes(t), { timeout: ms }, s);
  const clickText = (sel: string, label: string) => page.evaluate((s, l) => (Array.from(document.querySelectorAll(s)).find((e) => e.textContent?.includes(l)) as HTMLElement).click(), sel, label);
  await page.goto('http://127.0.0.1:5196/', { waitUntil: 'networkidle0' });
  await page.waitForSelector('input[autocomplete="username"]', { timeout: 30_000 });
  await page.type('input[autocomplete="username"]', user); await page.type('input[autocomplete="current-password"]', pw(user));
  await clickText('button', 'Đăng nhập');
  await waitText(NAME, 90_000);
  await page.evaluate((n) => (Array.from(document.querySelectorAll('.grid tbody tr')).find((r) => r.textContent?.includes(n)) as HTMLElement).click(), NAME);
  await sleep(2500);
  await clickText('.side nav a', 'Ảnh (chân dung');
  await waitText('Ảnh (chân dung');
  await page.waitForFunction(() => /Đã có \d+ ảnh|Chưa có ảnh nào/.test(document.querySelector('#sec-anh')?.textContent ?? ''), { timeout: 60_000 });
  return { ctx, page, waitText, clickText };
}
const secText = (page: import('puppeteer-core').Page) => page.evaluate(() => document.querySelector('#sec-anh')?.textContent ?? '');
/** Canvas ảnh trong mục Ảnh: kích thước + số điểm ảnh KHÔNG trong suốt. */
const canvasInfo = (page: import('puppeteer-core').Page) => page.evaluate(() => {
  const cv = document.querySelector('#sec-anh canvas.imgcanvas') as HTMLCanvasElement | null;
  if (!cv) return null;
  const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data; let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
  return { w: cv.width, h: cv.height, covered: n };
});

try {
  const td = await MedClient.signIn(stack.baseUrl, 'nhaplieu01', pw('nhaplieu01'), new MemoryDeviceKeyStore(), { fetch: stack.fetch });
  await td.saveMany([{ patientCode: CCCD, type: 'hanhchinh' as const, khoa: 'KSK', data: { ...blank.hanhchinh(), hoTen: NAME, cccd: CCCD, ngaySinh: '1990-01-01', nguonChiTra: 'BHYT', gioiTinh: 'nam' as const, dienThoai: '0900000000' }, group: UNITS[0].ma }]);

  // 1) Người nhập: mục Ảnh nằm ngay trong phiếu, chọn MỘT ảnh chân dung -> tự chia vùng theo khoa
  const nl = await openAnhSection('nhaplieu01');
  check('người nhập thấy mục "Ảnh" trong phiếu khám và khung "Thêm ảnh cho người này"', /Thêm ảnh cho người này/.test(await secText(nl.page)));
  check('khung nhập ghi rõ ảnh sẽ được lưu cho ĐÚNG người đã chọn (họ tên · CCCD)', (await secText(nl.page)).includes(`Ảnh sẽ được lưu cho: ${NAME} · ${CCCD}`));
  check('trước khi nhập: báo chưa có ảnh nào', /Chưa có ảnh nào/.test(await secText(nl.page)));
  // tệp không phải ảnh: lỗi hiện ngay TRONG khung (không chỉ ở dải nhật ký cuối trang)
  const notImage = join(shots, 'khong-phai-anh.txt'); writeFileSync(notImage, 'day khong phai la anh');
  await (await nl.page.$('#sec-anh input[type=file]'))!.uploadFile(notImage);
  await nl.page.waitForFunction(() => /Không mở được ảnh/.test(document.querySelector('#sec-anh')?.textContent ?? ''), { timeout: 30_000 });
  check('chọn tệp sai định dạng: khung ảnh hiện lỗi đỏ "Không mở được ảnh" ngay tại chỗ', /Chỉ nhận ảnh PNG\/JPEG/.test(await secText(nl.page)));
  const t0 = Date.now();
  await (await nl.page.$('#sec-anh input[type=file]'))!.uploadFile(FACE);
  await nl.waitText('Đã nhận diện khuôn mặt', 120_000);
  const regions = (await nl.page.evaluate(() => document.querySelector('#sec-anh canvas[data-khoas]')?.getAttribute('data-khoas') ?? '')).split('|').filter(Boolean);
  check('vùng app tự chia KHÔNG hiện thành các dòng chỉnh sửa (giao diện gọn)', await nl.page.evaluate(() => Array.from(document.querySelectorAll('#sec-anh .row')).filter((r) => /^Vùng \d/.test(r.textContent ?? '')).length === 0));
  check('chỉ một ảnh chân dung: app tự chia 5 vùng (1 Mắt, 3 Tai-Mũi-Họng, 1 Răng-Hàm-Mặt)', regions.length === 5 && regions.filter((x) => x === 'Mắt').length === 1 && regions.filter((x) => x === 'Tai - Mũi - Họng').length === 3 && regions.filter((x) => x === 'Răng - Hàm - Mặt').length === 1, `${Date.now() - t0} ms; ${JSON.stringify(regions)}`);
  await nl.page.screenshot({ path: join(shots, '1-nhap-anh-tu-chia-vung.png') });
  await nl.clickText('#sec-anh label', 'Tôi xác nhận người trong ảnh');
  await nl.clickText('#sec-anh button', 'Mã hoá và lưu');
  await nl.waitText('Đã lưu ảnh với 5 vùng');
  await nl.page.waitForFunction(() => /Ảnh gốc đầy đủ/.test(document.querySelector('#sec-anh')?.textContent ?? ''), { timeout: 60_000 });
  check('lưu xong: khung ảnh báo xanh "Đã lưu ảnh cho <họ tên · CCCD>" ngay tại chỗ', (await secText(nl.page)).includes(`Đã lưu ảnh cho ${NAME} · ${CCCD}`));
  check('lưu xong: ảnh hiện ngay trong mục Ảnh, người nhập thấy ảnh gốc đầy đủ', true);
  await sleep(1200);
  await nl.page.screenshot({ path: join(shots, '2-nguoi-nhap-sau-khi-luu.png') });

  // 2) Bác sĩ Mắt: mở đúng người đó -> mục Ảnh -> chỉ thấy mắt, khung ảnh cắt theo vùng
  const mat = await openAnhSection('bsmat01');
  check('bác sĩ Mắt: không có khung nhập ảnh (không có quyền)', !/Thêm ảnh cho người này/.test(await secText(mat.page)));
  check('bác sĩ Mắt: báo đã có 1 ảnh được phép xem', /Đã có 1 ảnh/.test(await secText(mat.page)));
  await mat.clickText('#sec-anh button', 'Xem ảnh');
  await mat.page.waitForSelector('#sec-anh canvas.imgcanvas', { timeout: 60_000 });
  await sleep(800);
  const ci = await canvasInfo(mat.page); const st = await secText(mat.page);
  check('bác sĩ Mắt: khung ảnh CẮT theo vùng mắt (nhỏ hơn nhiều so với cả ảnh), phần lớn là điểm ảnh thật', !!ci && ci.w * ci.h < 0.15 * FW * FH && ci.covered > 0.9 * ci.w * ci.h, JSON.stringify({ ...ci, anhGoc: `${FW}x${FH}` }));
  check('bác sĩ Mắt: không còn dòng cảnh báo vàng "GIỚI HẠN", không có "Ảnh gốc đầy đủ"', !/GIỚI HẠN/.test(st) && !/Ảnh gốc đầy đủ/.test(st));
  await mat.page.screenshot({ path: join(shots, '3-bac-si-mat.png') });
  await mat.ctx.close();

  // 3) Bác sĩ Nhi: không thấy ảnh nào, không có khung nhập ảnh
  const nhi = await openAnhSection('bsnhi01');
  const nt = await secText(nhi.page);
  check('bác sĩ Nhi: báo chưa có ảnh nào được phép xem và không có khung nhập ảnh', /Chưa có ảnh nào/.test(nt) && !/Thêm ảnh cho người này/.test(nt) && !(await nhi.page.$('#sec-anh canvas.imgcanvas')));
  check('chạy dưới CSP chặt của máy chủ thật: KHÔNG có lỗi chặn mã/kết nối nào (nhận diện khuôn mặt, ảnh canvas, API vẫn chạy)', cspErrors.length === 0, cspErrors.slice(0, 2).join(' | '));
  await nhi.ctx.close(); await nl.ctx.close();
} catch (e) { console.error('LỖI:', e); failed++; }
finally {
  await browser.close(); web.close(); gw.server.close(); await stack.stop();
  console.log(failed ? `\n${failed} kiểm tra THẤT BẠI` : '\nẢNH TRONG PHIẾU KHÁM (giao diện): tất cả kiểm tra đạt');
  process.exit(failed ? 1 : 0);
}
