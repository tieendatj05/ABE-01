// KIỂM TRA CẢNH BÁO TẤN CÔNG trên màn Quản trị (app thật, máy chủ thử, tài khoản giả): MÔ PHỎNG kẻ tấn công thử sai mật khẩu nhiều lần,
// rồi xem màn quản trị có chuyển sang cảnh báo không.
//  - lúc bình thường: dải trạng thái XANH; - kẻ tấn công dò mật khẩu 7 lần: tài khoản bị khoá tạm → dải ĐỎ "NGHI BỊ TẤN CÔNG",
//    có thẻ "cảnh báo mới" ở đầu trang (không cần tải lại), bộ đếm tăng, danh sách sự kiện nêu đúng tài khoản bị dò;
//  - tab "Cảnh báo" có giải thích cách hệ thống nhận biết và nói thẳng việc CHƯA có email/SMS.
// Cần: npm run web:build, jar Spring đã build.   npx tsx app/test-ui/canh-bao-ui-check.ts      Ảnh chụp: .test-runs/canh-bao-ui/
import { X509Certificate, createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import { MedClient } from '../../security/src/client/medclient.js';
import { DEMO_USERS, startResearchStack } from '../../security/src/deploy/research-stack.js';
import { MemoryDeviceKeyStore } from '../../security/src/research/keys.js';

const dist = resolve('app/web/dist');
if (!existsSync(join(dist, 'index.html'))) throw new Error('Chưa build app: npm run web:build');
const shots = resolve('.test-runs/canh-bao-ui');
mkdirSync(shots, { recursive: true });
const exe = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
if (!exe) throw new Error('Không thấy Edge/Chrome');
const pw = (u: string): string => DEMO_USERS.find((x) => x.username === u)!.password;

const stack = await startResearchStack({ passwordIterations: 20000, legacyBridge: true, env: { MEDABE_RESEARCH_ADMIN_MFA: 'false' } });
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const web = createServer((req, res) => {
  const p = decodeURIComponent((req.url ?? '/').split('?')[0]);
  const f = join(dist, p === '/' ? 'index.html' : p);
  if (!f.startsWith(dist) || !existsSync(f)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': MIME[extname(f)] ?? 'application/octet-stream' }).end(readFileSync(f));
}).listen(5195, '127.0.0.1');
const spki = createHash('sha256').update(new X509Certificate(readFileSync(join(stack.tlsDir, 'server.pem'))).publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
const browser = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', `--ignore-certificate-errors-spki-list=${spki}`] });
let failed = 0;
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? '✓' : '✗ FAIL'} ${name}${extra ? ' — ' + extra : ''}`); if (!ok) failed++; };

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1500, height: 1000 });
  await page.evaluateOnNewDocument((url: string) => localStorage.setItem('medabe.storage', url), stack.baseUrl);
  page.on('pageerror', (e) => console.log('pageerror:', String(e)));
  page.on('dialog', (d) => void d.accept());
  const text = () => page.evaluate(() => document.body.innerText);
  const waitText = (s: string, ms = 60_000) => page.waitForFunction((t) => document.body.innerText.includes(t), { timeout: ms, polling: 500 }, s);
  const clickText = (sel: string, label: string) => page.evaluate((s, l) => (Array.from(document.querySelectorAll(s)).find((e) => e.textContent?.includes(l)) as HTMLElement).click(), sel, label);
  const typeInto = async (sel: string, value: string) => { await page.focus(sel); await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control'); await page.keyboard.press('Backspace'); await page.type(sel, value); };

  await page.goto('http://127.0.0.1:5195/', { waitUntil: 'networkidle0' });
  await page.waitForSelector('input[autocomplete="username"]', { timeout: 30_000 });
  await typeInto('input[autocomplete="username"]', 'quantri01'); await typeInto('input[autocomplete="current-password"]', pw('quantri01'));
  await clickText('button', 'Đăng nhập');
  await waitText('Quản trị hệ thống', 90_000);
  await waitText('Thuộc tính ABE', 30_000);

  // 1) Bình thường: dải trạng thái xanh
  let pill = await page.$eval('.adm-pill', (e) => e.textContent ?? '');
  check('lúc bình thường: dải trạng thái XANH "Bình thường"', /🟢/.test(pill) && /Bình thường/.test(pill), pill);
  await page.screenshot({ path: join(shots, '1-binh-thuong.png') });

  // 2) Kẻ tấn công dò mật khẩu bsnhi01 (7 lần sai) → tài khoản bị khoá tạm
  let rejected = 0;
  for (let i = 0; i < 7; i++) { try { await MedClient.signIn(stack.baseUrl, 'bsnhi01', 'doan-mat-khau-sai-' + i, new MemoryDeviceKeyStore(), { fetch: stack.fetch }); } catch { rejected++; } }
  check('kẻ tấn công thử sai 7 lần: máy chủ từ chối cả 7 lần', rejected === 7, `${rejected}/7`);

  // 3) Không tải lại trang: trong ≤ 30 giây màn quản trị tự phát hiện và hiện thẻ "Cảnh báo mới"
  await page.waitForSelector('.adm-fresh', { timeout: 40_000 });
  const fresh = await page.$eval('.adm-fresh', (e) => e.textContent ?? '');
  check('tự hiện thẻ "Cảnh báo mới" ở đầu trang (không cần tải lại)', /Cảnh báo mới/.test(fresh) && /khoá tạm/.test(fresh), fresh.slice(0, 120));
  pill = await page.$eval('.adm-pill', (e) => e.textContent ?? '');
  check('dải trạng thái chuyển ĐỎ "NGHI BỊ TẤN CÔNG"', /🔴/.test(pill) && /NGHI BỊ TẤN CÔNG/.test(pill), pill);
  await page.screenshot({ path: join(shots, '2-bi-tan-cong.png') });

  // 4) Tab Cảnh báo: bộ đếm, danh sách, nêu đúng tài khoản bị dò, giải thích + nói thẳng giới hạn
  await clickText('.adm-tabs button', 'Cảnh báo');
  await waitText('Sự kiện bảo mật gần đây', 20_000);
  const t = await text();
  check('tab Cảnh báo: kết luận "NGHI BỊ TẤN CÔNG" kèm lý do', /NGHI BỊ TẤN CÔNG — cần xem ngay/.test(t) && /mức CAO/.test(t));
  const counts = await page.evaluate(() => Array.from(document.querySelectorAll('.adm-card')).map((c) => ({ n: Number(c.querySelector('b')?.textContent ?? 0), label: c.querySelector('span')?.textContent ?? '' })));
  const fail = counts.find((c) => c.label.includes('đăng nhập sai'))?.n ?? 0, lock = counts.find((c) => c.label.includes('khoá tạm'))?.n ?? 0;
  check('bộ đếm 24 giờ: ≥ 5 lần đăng nhập sai và ≥ 1 tài khoản bị khoá tạm', fail >= 5 && lock >= 1, JSON.stringify(counts.map((c) => c.n)));
  const rows = await page.evaluate(() => Array.from(document.querySelectorAll('table.small tbody tr')).map((r) => r.textContent ?? ''));
  check('danh sách sự kiện có "Tài khoản bị khoá tạm…" và "Đăng nhập sai"', rows.some((r) => /bị khoá tạm/.test(r)) && rows.some((r) => /Đăng nhập sai/.test(r)), `${rows.length} dòng`);
  check('nêu đúng tài khoản bị dò (bsnhi01)', rows.some((r) => /bsnhi01/.test(r) && /khoá tạm/.test(r)));
  check('nói thẳng giới hạn: chưa có email/SMS tự động; có thông báo trình duyệt', /Chưa có.*email\/SMS/.test(t) && /thông báo của trình duyệt/.test(t));
  await page.screenshot({ path: join(shots, '3-tab-canh-bao.png') });
} catch (e) {
  console.error('LỖI:', e); failed++;
  try { const pg = (await browser.pages()).at(-1); await pg?.screenshot({ path: join(shots, 'error.png') }); } catch { /* ignore */ }
} finally {
  await browser.close(); web.close(); await stack.stop();
  console.log(failed ? `\n${failed} kiểm tra THẤT BẠI` : '\nCẢNH BÁO TẤN CÔNG (giao diện): tất cả kiểm tra đạt');
  process.exit(failed ? 1 : 0);
}
