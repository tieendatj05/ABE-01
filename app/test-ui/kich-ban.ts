// DEMO CÓ GIAO DIỆN cho từng kịch bản K1–K8 (KICH_BAN_ABE_TIEU_BIEU.md), chạy trên MÁY CHỦ DEMO đang chạy:
//   tự bật máy chủ demo nếu chưa chạy -> tự mở trình duyệt (nhiều cửa sổ xếp cạnh nhau) -> TỰ ĐĂNG NHẬP, tự thao tác, có chú thích trên màn hình.
//   npx tsx app/test-ui/kich-ban.ts <k1|k2|k3|k4|k5|k6|k7|k8> [--cccd=<12 số>] [--an] [--chup]
//     --cccd : người dùng để demo (mặc định: người đầu tiên trong E:\TLCN\du-lieu-anh\_ANH_MAT_THAT\CCCD-CO-ANH-LONGWELL.txt, nếu không có thì 999000100001)
//     --an   : chạy ẨN (không hiện cửa sổ) để kiểm tra nhanh;  --chup : lưu ảnh chụp từng cửa sổ vào .test-runs/kich-ban/
// Thiết bị mà các lần đăng nhập demo tạo ra được THU HỒI khi demo kết thúc (mỗi tài khoản chỉ được 5 máy; không dọn thì lần đăng nhập thật của bạn sẽ bị DEVICE_LIMIT).
import { spawn } from 'node:child_process';
import { X509Certificate, createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { MedClient } from '../../security/src/client/medclient.js';
import { DEMO_USERS } from '../../security/src/deploy/research-stack.js';
import { MemoryDeviceKeyStore } from '../../security/src/research/keys.js';
import { totpCode } from '../../security/src/research/totp.js';
import { UNITS } from '../web/src/data/catalog.js';
import { blank } from '../web/src/model.js';
import { cleanupDevices, DEMO_URL, demoFetch, loginDemo } from './demo-util.js';

const ROOT = resolve('.');
const WEB = process.env.DEMO_WEB ?? 'http://localhost:5180';
const which = (process.argv[2] ?? '').toLowerCase();
const HIDDEN = process.argv.includes('--an');
const SHOT = process.argv.includes('--chup');
const val = (n: string) => process.argv.find((a) => a.startsWith(n + '='))?.slice(n.length + 1);
const pw = (u: string): string => DEMO_USERS.find((x) => x.username === u)!.password;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const beat = (ms = 3500) => sleep(HIDDEN ? 400 : ms);                 // nghỉ cho người xem kịp đọc
const shotDir = resolve('.test-runs/kich-ban'); if (SHOT) mkdirSync(shotDir, { recursive: true });

// ---------- dữ liệu dùng để demo ----------
function defaultCccd(): string {
  const a = val('--cccd'); if (a) return a;
  const f = 'E:/TLCN/du-lieu-anh/_ANH_MAT_THAT/CCCD-CO-ANH-LONGWELL.txt';
  if (existsSync(f)) { const c = readFileSync(f, 'utf8').split(/\r?\n/).map((l) => l.trim().split(/\s+/)[0]).find((x) => /^\d{12}$/.test(x)); if (c) return c; }
  return '999000100001';
}
const CCCD = defaultCccd();
const UNIT_RX = /^9990001/.test(CCCD) ? /MẪU C/i : /LONGWELL/i;          // công ty chứa người này (để chọn ô "Công ty" ở thanh xanh)
const mfaSecret = (user: string): string | undefined => { try { return (JSON.parse(readFileSync('.demo-mfa.json', 'utf8')) as Record<string, Record<string, string>>)[DEMO_URL]?.[user]; } catch { return undefined; } };

// ---------- máy chủ + trình duyệt ----------
async function webUp(): Promise<boolean> { try { return (await fetch(WEB, { signal: AbortSignal.timeout(3000) })).ok; } catch { return false; } }
async function ensureServer(): Promise<void> {
  if (await webUp()) return;
  console.log('Máy chủ demo chưa chạy → tự bật (một cửa sổ đen sẽ hiện ra, đừng đóng nó), chờ khoảng 20–40 giây…');
  spawn('cmd.exe', ['/c', 'start', '', 'Chay-Demo-KSK-Moi.cmd'], { cwd: ROOT, detached: true, stdio: 'ignore' }).unref();
  for (let i = 0; i < 60; i++) { await sleep(3000); if (await webUp()) { await sleep(6000); return; } }
  throw new Error('Máy chủ demo không lên sau 3 phút. Hãy chạy Chay-Demo-KSK-Moi.cmd và xem lỗi trong cửa sổ đó.');
}

let browser: Browser;
const browsers: Browser[] = [];
/**
 * Mở một trình duyệt với HỒ SƠ CỐ ĐỊNH (%LOCALAPPDATA%\medabe-kich-ban\profile-<tên>): khoá thiết bị của app nằm trong IndexedDB theo từng tên đăng nhập,
 * nên các lần demo sau dùng lại đúng máy đã đăng ký — mỗi tài khoản chỉ chiếm 1 máy (tối đa 5) chứ không tăng thêm sau mỗi lần chạy.
 */
async function launch(profile = 'A'): Promise<Browser> {
  const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  if (!exe) throw new Error('Không thấy Chrome hoặc Edge');
  const spki = createHash('sha256').update(new X509Certificate(readFileSync('data-research/tls/server.pem')).publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
  // Hồ sơ bị một cửa sổ demo CŨ (còn mở) giữ → tự dùng hồ sơ kế tiếp thay vì báo lỗi. Chạy ẨN dùng hồ sơ riêng.
  let lastErr = '';
  for (const suffix of ['', '-2', '-3', '-4']) {
    const userDataDir = join(process.env.LOCALAPPDATA ?? tmpdir(), 'medabe-kich-ban', 'profile-' + profile + suffix + (HIDDEN ? '-an' : ''));
    mkdirSync(userDataDir, { recursive: true });
    try {
      const b = await puppeteer.launch({
        executablePath: exe, headless: HIDDEN, userDataDir, defaultViewport: null, ignoreDefaultArgs: ['--enable-automation'],
        args: ['--no-first-run', '--no-default-browser-check', '--disable-infobars', '--window-size=1280,800', `--ignore-certificate-errors-spki-list=${spki}`, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
      });
      browsers.push(b);
      return b;
    } catch (e) { lastErr = (e as Error).message; if (!/already running|userDataDir/i.test(lastErr)) break; }
  }
  throw new Error(`Không mở được trình duyệt demo: ${lastErr.slice(0, 140)}`);
}

/** Xếp cửa sổ thứ idx (trong total) vào lưới trên màn hình; trả về mức thu nhỏ trang cho vừa ô. */
async function place(page: Page, idx: number, total: number): Promise<number> {
  if (HIDDEN) { await page.setViewport({ width: 1366, height: 900 }); return 1; }
  const scr = await page.evaluate(() => ({ w: screen.availWidth, h: screen.availHeight, x: (screen as unknown as { availLeft?: number }).availLeft ?? 0, y: (screen as unknown as { availTop?: number }).availTop ?? 0 }));
  const cols = total <= 1 ? 1 : total <= 4 ? 2 : 3, rows = Math.ceil(total / cols);
  const w = Math.floor(scr.w / cols), h = Math.floor(scr.h / rows);
  const cdp = await page.createCDPSession();
  const { windowId } = await cdp.send('Browser.getWindowForTarget');
  await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
  await cdp.send('Browser.setWindowBounds', { windowId, bounds: { left: scr.x + (idx % cols) * w, top: scr.y + Math.floor(idx / cols) * h, width: w, height: h } });
  return total <= 1 ? 1 : cols === 2 ? 0.78 : 0.62;
}

// ---------- một phiên (một cửa sổ, một tài khoản) ----------
interface S {
  page: Page; user: string;
  text(): Promise<string>;
  waitText(t: string, ms?: number): Promise<void>;
  waitAny(ts: string[], ms?: number): Promise<string>;
  click(sel: string, label: string, within?: string): Promise<void>;
  type(sel: string, v: string): Promise<void>;
  cap(t: string): Promise<void>;
  shot(name: string): Promise<void>;
}
const zoomOf = new WeakMap<Page, number>();
function mk(page: Page, user: string): S {
  const s: S = {
    page, user,
    text: () => page.evaluate(() => document.body.innerText),
    waitText: async (t, ms = 60_000) => { await page.waitForFunction((x) => document.body.innerText.includes(x), { timeout: ms, polling: 500 }, t); },
    waitAny: async (ts, ms = 60_000) => {
      const h = await page.waitForFunction((xs) => (xs as string[]).find((x) => document.body.innerText.includes(x)) ?? false, { timeout: ms, polling: 500 }, ts);
      return (await h.jsonValue()) as string;
    },
    click: async (sel, label, within) => { await page.evaluate((s2, l, w) => {
      const root = w ? Array.from(document.querySelectorAll('tr')).find((r) => r.textContent?.includes(w)) ?? document : document;
      const el = Array.from(root.querySelectorAll(s2)).find((e) => e.textContent?.includes(l)) as HTMLElement | undefined;
      if (!el) throw new Error(`không thấy "${l}" (${s2})`);
      el.click();
    }, sel, label, within); },
    type: async (sel, v) => { await page.waitForSelector(sel, { timeout: 60_000, polling: 500 }); await page.focus(sel); await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control'); await page.keyboard.press('Backspace'); await page.type(sel, v, { delay: HIDDEN ? 0 : 35 }); },
    cap: async (t) => { await caption(page, t, zoomOf.get(page) ?? 1); },
    shot: async (name) => { if (SHOT) await page.screenshot({ path: resolve(shotDir, `${which}-${name}.png`) }); },
  };
  return s;
}
/** Chú thích nổi ở đầu cửa sổ (không chặn thao tác chuột). */
async function caption(page: Page, text: string, zoom: number): Promise<void> {
  await page.evaluate((t, z) => {
    document.body.style.zoom = String(z);
    let d = document.getElementById('kb-cap');
    if (!d) { d = document.createElement('div'); d.id = 'kb-cap'; d.style.cssText = 'position:fixed;left:50%;bottom:42px;transform:translateX(-50%);white-space:pre-line;z-index:2147483647;background:rgba(18,42,76,.94);color:#fff;padding:7px 16px;border-radius:9px;font:600 15px/1.35 Segoe UI,Arial,sans-serif;pointer-events:none;box-shadow:0 2px 12px #0007;max-width:92vw;text-align:center'; document.documentElement.appendChild(d); }
    d.textContent = t;
  }, text, zoom).catch(() => undefined);
}

/** Làm MỜ họ tên, ngày sinh, điện thoại, người giám hộ của người thật hiện trong danh sách và phiếu hành chính (tắt bằng --hien-ten). */
const BLUR_CSS = '.exam .listbox .grid td:nth-child(5),.exam .listbox .grid td:nth-child(7),.exam .listbox .grid td:nth-child(9),.exam .listbox .grid td:nth-child(11),'
  + '#sec-hanhchinh input,#sec-hanhchinh select,#sec-hanhchinh textarea{filter:blur(6px)}';

let adminC: MedClient | undefined;
/** Đăng nhập quản trị (qua API) để thu hồi máy cũ khi một tài khoản đã đủ 5 máy. */
async function freeSlot(user: string): Promise<void> {
  adminC ??= await loginDemo('quantri02');
  const users = await adminC.api<{ userId: string; username: string }[]>('GET', '/api/v2/admin/users');
  const uid = users.find((u) => u.username === user)?.userId;
  const devs = (await adminC.api<{ deviceId: string; userId: string; status: string; createdAt: string }[]>('GET', '/api/v2/admin/devices'))
    .filter((d) => d.userId === uid && d.status === 'ACTIVE').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (!devs.length) throw new Error(`${user} báo đủ số máy nhưng không thấy máy nào để thu hồi`);
  await adminC.api('POST', `/api/v2/admin/devices/${devs[0].deviceId}/revoke`, {});
  console.log(`  (${user} đã đủ 5 máy → tự thu hồi máy cũ nhất ${devs[0].deviceId.slice(0, 8)}, đăng ký ${devs[0].createdAt.slice(0, 10)}, để demo đăng nhập được)`);
}

/** Mỗi tài khoản chỉ được 5 máy: trước khi demo, giữ tối đa `keep` máy MỚI NHẤT cho các tài khoản mẫu, thu hồi máy cũ hơn (tránh DEVICE_LIMIT cho demo và cho các script khác). */
async function trimDevices(keep = 2): Promise<void> {
  adminC ??= await loginDemo('quantri02');
  const demo = new Set<string>(DEMO_USERS.map((u) => u.username).filter((u) => u !== 'giamsat01'));   // giamsat01 chỉ được 1 máy: không dọn, kẻo thu hồi nhầm máy của hồ sơ trình duyệt demo
  const users = await adminC.api<{ userId: string; username: string }[]>('GET', '/api/v2/admin/users');
  const name = new Map(users.filter((u) => demo.has(u.username)).map((u) => [u.userId, u.username]));
  const devs = (await adminC.api<{ deviceId: string; userId: string; status: string; createdAt: string }[]>('GET', '/api/v2/admin/devices'))
    .filter((d) => d.status === 'ACTIVE' && name.has(d.userId) && d.deviceId !== adminC!.s.deviceId);
  const by = new Map<string, typeof devs>();
  for (const d of devs) (by.get(d.userId) ?? by.set(d.userId, []).get(d.userId)!).push(d);
  const done: string[] = [];
  for (const [uid, ds] of by) {
    ds.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const old = ds.slice(0, Math.max(0, ds.length - keep));
    for (const d of old) await adminC.api('POST', `/api/v2/admin/devices/${d.deviceId}/revoke`, {}).catch(() => undefined);
    if (old.length) done.push(`${name.get(uid)} −${old.length}`);
  }
  if (done.length) console.log(`  (dọn máy cũ của tài khoản mẫu, giữ ${keep} máy mới nhất mỗi tài khoản: ${done.join(', ')})`);
}

async function open(user: string, idx: number, total: number, b: Browser = browser, password?: string, blur = true): Promise<S> {
  const page = HIDDEN ? await b.newPage() : await b.newPage({ type: 'window' });
  for (const p of await b.pages()) if (p !== page && p.url() === 'about:blank') await p.close().catch(() => undefined);     // bỏ tab trắng lúc mở trình duyệt
  zoomOf.set(page, await place(page, idx, total));
  await page.evaluateOnNewDocument((u: string) => localStorage.setItem('medabe.storage', u), DEMO_URL);
  page.on('dialog', (d) => void (d.type() === 'prompt' ? d.accept('Demo kich ban ABE') : d.accept()));
  await page.goto(WEB, { waitUntil: 'networkidle0', timeout: 120_000 });
  if (blur && !process.argv.includes('--hien-ten')) await page.addStyleTag({ content: BLUR_CSS });
  const s = mk(page, user);
  await s.cap(`${user}: đang đăng nhập…`);
  await s.type('input[autocomplete="username"]', user);
  await s.type('input[autocomplete="current-password"]', password ?? pw(user));
  for (let attempt = 0; attempt < 2; attempt++) {
    await s.click('button', 'Đăng nhập');
    const r = await page.waitForFunction(() => {
      if (!document.querySelector('input[autocomplete="username"]') || document.querySelector('input[autocomplete="new-password"]')) return 'ok';
      const t = document.body.innerText;
      return /đã đăng ký đủ số máy tối đa/.test(t) ? 'limit' : /Sai email hoặc mật khẩu/.test(t) ? 'bad' : false;
    }, { timeout: 90_000, polling: 500 }).then((h) => h.jsonValue()) as string;
    if (r === 'ok') return s;
    if (r === 'limit') { await freeSlot(user); continue; }
    throw new Error(`Sai email hoặc mật khẩu của ${user} (tài khoản mẫu đã bị đổi mật khẩu?)`);
  }
  throw new Error(`Không đăng nhập được ${user}`);
}
/** Bấm một mục trên thanh menu (thử lại vài lần vì app có thể còn đang nạp). */
async function goTab(s: S, label: string, expect: string): Promise<void> {
  for (let i = 0; ; i++) {
    await s.click('a', label).catch(() => undefined);
    try { await s.waitText(expect, 10_000); return; } catch { if (i >= 6) throw new Error(`${s.user}: bấm "${label}" nhưng không thấy "${expect}"`); }
  }
}
async function selectUnit(s: S, unitRx: RegExp = UNIT_RX): Promise<void> {
  const ok = await s.page.evaluate((src) => {
    const rx = new RegExp(src, 'i');
    for (const sel of Array.from(document.querySelectorAll('select')) as HTMLSelectElement[]) {
      const o = Array.from(sel.options).find((x) => rx.test(x.textContent ?? ''));
      if (o) { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(sel, o.value); sel.dispatchEvent(new Event('change', { bubbles: true })); return true; }
    }
    return false;
  }, unitRx.source);
  if (!ok) throw new Error('Không thấy công ty ' + unitRx + ' trong ô "Công ty"');
  await sleep(1500);
}
/** Vượt qua màn xác thực hai lớp bằng mã TOTP tính từ bí mật đã lưu trong .demo-mfa.json. */
async function passMfa(s: S, success: string): Promise<void> {
  const secret = mfaSecret(s.user);
  if (!secret) throw new Error(`Chưa có bí mật MFA của ${s.user} trong .demo-mfa.json: hãy chạy một lần "npx tsx app/test-ui/demo-chung-minh-abe.ts --chi=S4,S10" để tạo, hoặc đăng ký thủ công trên giao diện.`);
  const box = 'input[aria-label="Mã MFA 6 số"]';
  const first = await Promise.race([
    s.page.waitForSelector(box, { timeout: 90_000, polling: 500 }).then(() => 'box').catch(() => 'none'),
    s.waitText(success, 90_000).then(() => 'in').catch(() => 'none'),
  ]);
  if (first === 'in') return;                                          // máy này đã nhập mã trong 8 giờ qua: máy chủ không đòi mã nữa
  if (first !== 'box') throw new Error(`${s.user}: không thấy màn nhập mã MFA, cũng không vào được màn quản trị`);
  await s.cap(`${s.user}: máy chủ đòi MÃ 6 SỐ (xác thực hai lớp) trước khi cho vào`); await s.shot('mfa'); await beat(2500);
  for (const [off, wait] of [[0, 0], [1, 0], [0, 31_000], [1, 0]] as const) {         // như completeMfa (demo-util): mã vừa dùng rồi thì chờ sang bước 30 giây kế
    if (wait) await sleep(wait);
    await s.type(box, totpCode(secret, Math.floor(Date.now() / 1000), off));
    await s.click('button', 'Xác nhận');
    try { await s.waitText(success, 15_000); return; } catch { /* mã vừa dùng rồi (mỗi mã một lần): thử mã của bước kế */ }
  }
  throw new Error('Không vượt được MFA cho ' + s.user);
}

// ---------- các hàm dùng chung ----------
/** Mở phiếu khám của một người: menu Khám → chọn công ty → tìm CCCD → bấm dòng. */
let stage = '';
const at = (name: string) => { stage = name; };
async function openPatient(s: S, cccd: string = CCCD, unitRx: RegExp = UNIT_RX): Promise<void> {
  at(`${s.user}: mở màn Khám`); await goTab(s, 'Khám sức khỏe định kỳ', 'Thông tin Hành chính');
  at(`${s.user}: chọn công ty`); await selectUnit(s, unitRx);
  at(`${s.user}: bấm tab danh sách`); await s.click('.tabsrow a', 'Import excel');
  at(`${s.user}: gõ CCCD vào ô tìm`); await s.type('.tabsrow input.search', cccd);
  at(`${s.user}: chờ dòng ${cccd} hiện ra`);
  await s.page.waitForFunction((c) => Array.from(document.querySelectorAll('.grid tbody tr')).some((r) => r.textContent?.includes(c)), { timeout: 90_000, polling: 500 }, cccd);
  await s.page.evaluate((c) => (Array.from(document.querySelectorAll('.grid tbody tr')).find((r) => r.textContent?.includes(c)) as HTMLElement).click(), cccd);
  await sleep(2500);
}
const tabCounts = (s: S) => s.page.evaluate(() => Object.fromEntries(Array.from(document.querySelectorAll('.tabsrow a')).map((a) => { const m = /^(.*?)\s*\((\d+)\)\s*$/.exec(a.textContent?.trim() ?? ''); return [m?.[1] ?? '?', Number(m?.[2] ?? -1)]; })));

// ---------- K1: một ảnh, năm vùng, mỗi khoa thấy một phần ----------
async function k1(): Promise<void> {
  const who: [string, string][] = [
    ['nhaplieu01', 'NGƯỜI NHẬP: thấy ẢNH GỐC đầy đủ'],
    ['bsmat01', 'BÁC SĨ MẮT: chỉ thấy dải mắt + lông mày'],
    ['bstmh01', 'BÁC SĨ TAI-MŨI-HỌNG: chỉ thấy mũi và hai tai'],
    ['bsrhm01', 'BÁC SĨ RĂNG-HÀM-MẶT: chỉ thấy miệng + hàm, và phim X-quang răng'],
    ['bsnhi01', 'BÁC SĨ NHI: không có ảnh nào thuộc quyền'],
  ];
  const sess: S[] = [];
  for (const [i, [u, line]] of who.entries()) {
    const s = await open(u, i, who.length); sess.push(s);
    await goTab(s, 'Ảnh CT/MRI', 'Ảnh CT/MRI theo vùng');
    await selectUnit(s);
    await s.type('input[placeholder^="Họ tên hoặc số CCCD"]', CCCD);
    await s.click('button', 'Tra cứu ảnh');
    await s.waitText('Ảnh bạn được phép xem (', 120_000);
    await sleep(2500);                                                   // chờ giải mã + vẽ ảnh
    const regions = await s.page.evaluate(() => Array.from(document.querySelectorAll('small')).map((e) => e.textContent ?? '').filter((t) => t.startsWith('Vùng đọc được')).join(' | '));
    await s.cap(`${line}${regions ? '\n' + regions.slice(0, 160) : ''}`);
    await s.shot(u);
  }
  void sess;
}

// ---------- K2: bác sĩ chỉ thấy phiếu khám của khoa mình ----------
async function k2(): Promise<void> {
  const who: [string, string][] = [['bsmat01', 'BÁC SĨ MẮT'], ['bstmh01', 'BÁC SĨ TAI-MŨI-HỌNG'], ['bsrhm01', 'BÁC SĨ RĂNG-HÀM-MẶT']];
  for (const [i, [u, name]] of who.entries()) {
    const s = await open(u, i, who.length);
    await openPatient(s);
    await s.click('.side nav a', 'Khám lâm sàng');
    await sleep(1500);
    const nav = await s.page.evaluate(() => Array.from(document.querySelectorAll('.side nav a')).map((a) => a.textContent?.trim() ?? '').filter((t) => /lâm sàng/.test(t)).join(''));
    await s.cap(`${name}: xem ĐẦY ĐỦ khối khám của khoa mình; khối khoa khác hiện 🔒 "không hiển thị" (không suy ra là bình thường)\nMenu: ${nav}`);
    await s.shot(u);
  }
}

// ---------- K3: người nhập cách ly ----------
async function k3(): Promise<void> {
  const plan: [string, string][] = [['nhaplieu01', 'NGƯỜI NHẬP 01 (máy A)'], ['nhaplieu02', 'NGƯỜI NHẬP 02 (cùng vai trò Nhập liệu)'], ['nhaplieu01', 'NGƯỜI NHẬP 01 ở MÁY/TRÌNH DUYỆT KHÁC'], ['tiepdon01', 'TIẾP ĐÓN 01']];
  const out: string[] = [];
  for (const [i, [u, name]] of plan.entries()) {
    const s = await open(u, i, plan.length, i === 2 ? await launch('B') : browser);      // cửa sổ thứ 3 = một TRÌNH DUYỆT KHÁC (hồ sơ riêng → thiết bị khác)
    await goTab(s, 'Khám sức khỏe định kỳ', 'Thông tin Hành chính');
    await selectUnit(s);
    await s.page.waitForFunction(() => /Đang giải mã|Đang tải/.test(document.body.innerText) === false, { timeout: 120_000, polling: 500 }).catch(() => undefined);
    await sleep(4000);
    const c = await tabCounts(s); const n = c['Import excel'] ?? -1;
    const line = u === 'nhaplieu02' ? `${name}: ${n === 0 ? 'CHƯA CÓ HỒ SƠ NÀO (0)' : n + ' hồ sơ'} — không phải tác giả nên không thấy` : u === 'tiepdon01' ? `${name}: thấy mục Hành chính của cả đơn vị (${n} hồ sơ)` : `${name}: thấy ${n} hồ sơ do chính mình nhập`;
    await s.cap(line); out.push(line); await s.shot(`${i}-${u}`);
  }
}

// ---------- K4: máy chủ chỉ giữ bản mã — hiện trên cửa sổ trình duyệt + hai cửa sổ app thật ----------
const K4_FAKE = '048212604711', K4_NAME = 'NGUYEN THI BANG CHUNG (gia)';           // bệnh nhân GIẢ riêng: hiện họ tên rõ ràng được mà không lộ người thật
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
async function k4(): Promise<void> {
  const cccd = val('--cccd') ?? K4_FAKE;
  const fake = cccd === K4_FAKE;
  const unitRx = fake ? /TÂN TIẾN/i : UNIT_RX;
  const td = await loginDemo('tiepdon01');
  let rows = await td.listRecords(cccd);
  if (fake && !rows.some((r) => r.type === 'hanhchinh')) {                         // lần đầu: tạo bệnh nhân giả (do Tiếp đón nhập)
    await td.saveRecord({ patientCode: cccd, type: 'hanhchinh', khoa: 'KSK', group: UNITS[0].ma, name: K4_NAME, data: { ...blank.hanhchinh(), hoTen: K4_NAME, cccd, ngaySinh: '2013-06-21', gioiTinh: 'nu', lop: '6A', nguonChiTra: 'BHYT' } });
    rows = await td.listRecords(cccd);
  }
  type Row = (typeof rows)[number] & { envelope: { v?: number; headerId?: string; abe?: { policy: string; rows: unknown[] }; ciphertext?: string; wrappedDek?: string } };
  const row = rows.find((r) => r.type === 'hanhchinh') as Row | undefined;
  if (!row) throw new Error(`Người CCCD ${cccd} chưa có hồ sơ hành chính`);
  const plain = (await td.openMany([row]))[0]?.data as { hoTen?: string; cccd?: string } | undefined;
  const hdr = row.envelope.v === 3 && row.envelope.headerId ? (await td.api<{ policy: string; wrappedDek: string; abe: { rows: unknown[] } }[]>('GET', `/api/headers?ids=${row.envelope.headerId}`))[0] : undefined;
  const policy = (hdr?.policy ?? row.envelope.abe?.policy ?? '').replace(/#\d{4}W\d{2}\.\d+/g, '');
  const stored = JSON.stringify({ envelope: row.envelope, header: hdr ?? null });
  const shown = fake || process.argv.includes('--hien-ten') ? plain?.hoTen ?? '' : '(tên đã ẩn)';
  const parts = (plain?.hoTen ?? '').replace(/\(gia\)/i, '').trim().split(/\s+/).filter((x) => x.length > 2);
  const leaks = [plain?.cccd ?? '', ...parts].filter((t) => t && fold(stored).includes(fold(t)));
  // ai thấy được tên: mỗi tài khoản đăng nhập thật, giải mã thật
  const accounts: [string, string][] = [['tiepdon01', 'Tiếp đón'], ['bsnhi01', 'Bác sĩ Nhi'], ['bsmat01', 'Bác sĩ Mắt'], ['bsthankinh01', 'Bác sĩ Thần kinh'], ['bsksk01', 'Bác sĩ Khám chung'], ['nhaplieu01', 'Nhập liệu 1'], ['nhaplieu02', 'Nhập liệu 2'], ['quantri02', 'Quản trị']];
  const table: { u: string; label: string; ok: boolean; text: string }[] = [];
  for (const [u, label] of accounts) {
    try {
      const c = u === 'tiepdon01' ? td : u === 'quantri02' ? adminC! : await loginDemo(u);      // dùng lại phiên đã đăng nhập: không tạo thêm máy
      const mine = (await c.listRecords(cccd)).filter((r) => r.type === 'hanhchinh');
      const nm = mine.length ? ((await c.openMany(mine))[0]?.data as { hoTen?: string } | undefined)?.hoTen : undefined;
      table.push(nm ? { u, label, ok: true, text: `THẤY TÊN: ${fake || process.argv.includes('--hien-ten') ? nm : '(tên đã ẩn)'}` } : { u, label, ok: false, text: mine.length ? '🔒 có bản mã nhưng không giải mã được' : '🔒 máy chủ KHÔNG trả hồ sơ nào (không thuộc quyền)' });
    } catch (e) {
      const m = (e as Error).message;
      table.push({ u, label, ok: false, text: /chỉ mục/.test(m) ? '🔒 không có khoá chỉ mục: không tra được hồ sơ' : '🔒 ' + m.slice(0, 60) });
    }
  }
  table.push({ u: 'giamsat01', label: 'Giám sát', ok: false, text: '🔒 chỉ đọc được SAU khi nhập mã MFA 6 số + lý do (thuộc tính ABE Auth:MFA) — xem kịch bản K6' });
  const html = `<!doctype html><meta charset="utf-8"><title>Máy chủ lưu gì?</title><style>
  body{margin:0;background:#0f1722;color:#dbe7f5;font:15px/1.5 'Segoe UI',Arial,sans-serif;padding:22px 30px}
  h1{margin:0 0 4px;font-size:26px;color:#fff} h2{margin:22px 0 8px;font-size:19px;color:#9fd0ff}
  .k{color:#7fb2e8;display:inline-block;min-width:150px} pre{background:#0a1018;border:1px solid #27384d;border-radius:8px;padding:12px 14px;white-space:pre-wrap;word-break:break-all;font:13px/1.55 Consolas,monospace}
  .hex{color:#f2c46d} .ok{background:#12351f;border:1px solid #2e8b57;color:#b8f5cc;padding:9px 14px;border-radius:8px;font-weight:600}
  .bad{background:#3a1717;border:1px solid #b34a4a;color:#ffc9c9;padding:9px 14px;border-radius:8px;font-weight:600}
  table{border-collapse:collapse;width:100%} td,th{padding:6px 10px;border-bottom:1px solid #27384d;text-align:left} .y{color:#8ff0a8;font-weight:700} .n{color:#ffb4b4}</style>
  <h1>🖥️ MÁY CHỦ LƯU GÌ cho hồ sơ này?</h1>
  <div>Hồ sơ hành chính của <b>${esc(shown)}</b> · CCCD ${esc(cccd)}. Đây là <b>toàn bộ</b> những gì máy chủ giữ:</div>
  <pre><span class="k">chính sách ABE</span>${esc(policy || '(không đọc được)')}
<span class="k">bản mã AES-GCM</span>${(row.envelope.ciphertext?.length ?? 0) / 2} byte
<span class="hex">${esc((row.envelope.ciphertext ?? '').slice(0, 192))}…</span>
<span class="k">khoá AES bị bọc</span><span class="hex">${esc((hdr?.wrappedDek ?? row.envelope.wrappedDek ?? '').slice(0, 96))}…</span> ${hdr ? `(+ ${hdr.abe.rows.length} hàng ABE: chỉ người thoả chính sách mới mở được)` : ''}
<span class="k">chỉ mục tra cứu</span>${esc(String((row as { patientIdx?: string }).patientIdx ?? ''))}  (HMAC của CCCD — "chỉ mục mù", không suy ngược ra CCCD)</pre>
  ${leaks.length ? `<div class="bad">✗ BẢN LƯU CÓ CHỨA DẠNG RÕ: ${esc(leaks.join(', '))}</div>` : `<div class="ok">✓ Bản lưu KHÔNG chứa họ tên hay CCCD dạng rõ (đã tìm: ${esc([plain?.cccd, ...parts].map((x) => (fake || process.argv.includes('--hien-ten') ? x : '•••')).join(', '))}) — lộ cả tệp CSDL cũng không đọc được nội dung</div>`}
  <h2>Ai thấy được tên? (mỗi tài khoản đăng nhập thật, giải mã thật trên máy của họ)</h2>
  <table><tr><th>Tài khoản</th><th>Vai trò</th><th>Kết quả</th></tr>${table.map((t) => `<tr><td>${t.u}</td><td>${t.label}</td><td class="${t.ok ? 'y' : 'n'}">${esc(t.text)}</td></tr>`).join('')}</table>`;
  const srv = HIDDEN ? await browser.newPage() : await browser.newPage({ type: 'window' });
  for (const p of await browser.pages()) if (p !== srv && p.url() === 'about:blank') await p.close().catch(() => undefined);
  await place(srv, 0, 3);
  await srv.setContent(html);
  if (SHOT) await srv.screenshot({ path: resolve(shotDir, 'k4-may-chu.png') });
  // hai cửa sổ app thật: Tiếp đón thấy tên; Nhập liệu 02 không thấy gì
  const a = await open('tiepdon01', 1, 3, browser, undefined, false);
  await openPatient(a, cccd, unitRx);
  await a.cap(`TIẾP ĐÓN: có khoá phù hợp chính sách → GIẢI MÃ ngay trên máy này → thấy họ tên`); await a.shot('tiepdon01');
  const b = await open('nhaplieu02', 2, 3, browser, undefined, false);
  await goTab(b, 'Khám sức khỏe định kỳ', 'Thông tin Hành chính'); await selectUnit(b, unitRx);
  await b.click('.tabsrow a', 'Import excel'); await b.type('.tabsrow input.search', cccd); await sleep(3000);
  await b.cap(`NHẬP LIỆU 02: máy chủ KHÔNG trả hồ sơ nào cho tài khoản này → không có gì để giải mã 🔒`); await b.shot('nhaplieu02');
}

// ---------- K5: quản trị rất mạnh nhưng không đọc được bệnh án ----------
async function k5(): Promise<void> {
  const s = await open('quantri02', 0, 1);
  await passMfa(s, 'Cấp tài khoản cho nhân viên mới');
  await s.cap('QUẢN TRỊ: tạo tài khoản, đặt lịch giờ làm việc, xem nhật ký, thu hồi máy…'); await beat(4000);
  const menu = await s.page.evaluate(() => Array.from(document.querySelectorAll('.menubar a')).map((a) => a.textContent?.trim()).filter(Boolean).join(' · '));
  await s.cap(`Menu của quản trị: ${menu}\n→ KHÔNG có mục nào để xem bệnh nhân`); await s.shot('menu'); await beat(5000);
  await s.page.evaluate(() => { const h = Array.from(document.querySelectorAll('*')).find((e) => e.children.length === 0 && /^Tài khoản \(\d+\)$/.test(e.textContent?.trim() ?? '')); h?.scrollIntoView({ block: 'start' }); });
  await sleep(800); await s.shot('bang-tai-khoan');                       // bảng Tài khoản với cột Thuộc tính ABE
  // thử đọc hồ sơ bằng đúng tài khoản quản trị qua API
  const qt = adminC!; let verdict = '';                                  // dùng lại phiên quản trị đã đăng nhập sẵn (mỗi tài khoản chỉ được 5 máy)
  try { const rows = await qt.listRecords(CCCD); verdict = rows.length ? `đọc được ${rows.length} bản ghi (BẤT THƯỜNG!)` : 'không nhận được bản ghi nào'; } catch (e) { verdict = 'BỊ TỪ CHỐI: ' + (e as Error).message.slice(0, 80); }
  await s.cap(`Thử ĐỌC hồ sơ ${CCCD} bằng chính tài khoản quản trị: ${verdict}`); await s.shot('doc-ho-so');
}

// ---------- K6: giám sát — MFA + lý do ----------
async function k6(): Promise<void> {
  const s = await open('giamsat01', 0, 1);
  await s.waitText('Giám sát hồ sơ', 90_000);
  await s.waitText('Xác thực hai lớp', 60_000);
  const locked = await s.page.$eval('input[aria-label="Lý do truy cập"]', (e) => (e as HTMLInputElement).disabled).catch(() => true);
  await s.cap(`GIÁM SÁT: chưa nhập mã MFA → ô lý do và ô tra cứu ${locked ? 'BỊ KHOÁ' : '(chưa khoá?)'} (MFA là một thuộc tính ABE)`); await s.shot('truoc-mfa'); await beat(4500);
  await passMfa(s, 'Đã xác thực');
  await s.cap('Đã nhập đúng mã → phiên nhận thuộc tính MFA, ô lý do được mở'); await beat(2500);
  await s.type('input[aria-label="Lý do truy cập"]', 'Kiểm tra tuân thủ quý 4 theo yêu cầu thanh tra');
  await s.cap('Nhập LÝ DO (≥ 8 ký tự) → mở ô tra cứu. Mỗi lần tra cứu được ghi nhật ký kèm lý do'); await beat(3000);
  await s.type('input[aria-label="Tra cứu bệnh nhân"]', CCCD);
  await s.click('button', 'Tra cứu hồ sơ');
  await s.waitAny(['✔ Ảnh gốc đầy đủ', 'Không có ảnh', 'Thông tin Hành chính', 'Hành chính'], 120_000);
  await s.page.evaluate((blur) => {
    document.querySelectorAll('details').forEach((d) => ((d as HTMLDetailsElement).open = true));
    // dòng Hành chính chứa họ tên / ngày sinh / điện thoại thật: làm mờ trên màn hình (bật lại bằng --hien-ten)
    if (blur) document.querySelectorAll('tr').forEach((r) => { if (/^Hành chính/.test(r.firstElementChild?.textContent?.trim() ?? '')) (r.lastElementChild as HTMLElement).style.filter = 'blur(6px)'; });
  }, !process.argv.includes('--hien-ten'));
  await sleep(2500);
  const full = /✔ Ảnh gốc đầy đủ/.test(await s.text());
  await s.cap(`Giám sát đọc ĐƯỢC TẤT CẢ các mục${full ? ', kể cả ẢNH GỐC đầy đủ' : ''} — vì có vai trò Giám sát VÀ thuộc tính MFA`); await s.shot('thay-tat-ca');
  if (full) {                                                            // cuộn tới nhãn "✔ Ảnh gốc đầy đủ" để chụp cả ảnh gốc (nằm dưới màn hình đầu)
    await s.page.evaluate(() => { const el = Array.from(document.querySelectorAll('*')).find((e) => e.children.length === 0 && /✔ Ảnh gốc đầy đủ/.test(e.textContent ?? '')); el?.scrollIntoView({ block: 'start' }); window.scrollBy(0, -70); });
    await sleep(1200); await s.shot('anh-goc');
  }
}

// ---------- K7: thu hồi quyền; đổi mật khẩu không mất dữ liệu ----------
async function k7(): Promise<void> {
  const qt = adminC!;
  const user = `bs.k7.${Date.now()}@congty.vn`, t1 = 'Tam-thoi-2026-ab', p1 = 'Mat-khau-rieng-2026', p2 = 'Mat-khau-moi-2026-x';
  await qt.api('POST', '/api/v2/admin/users', { username: user, role: 'BAC_SI', khoa: 'Mat', displayName: 'BS demo K7 (tam)', password: t1 });
  console.log(`Đã tạo tài khoản bác sĩ TẠM ${user} (khoa Mắt); sẽ bị khoá khi demo xong.`);
  const doc = await open(user, 0, 2, browser, t1);
  const newPw = async (s: S, pass: string) => {
    at('bác sĩ: chờ form đặt mật khẩu mới'); await s.page.waitForSelector('input[autocomplete="new-password"]', { timeout: 90_000, polling: 500 });
    const ins = await s.page.$$('input[autocomplete="new-password"]'); await ins[0].type(pass); await ins[1].type(pass);
    at('bác sĩ: gửi mật khẩu mới'); await s.click('button', 'Đặt mật khẩu mới và đăng nhập');
    at('bác sĩ: chờ vào app sau khi đặt mật khẩu mới'); await s.waitText('Đã kết nối', 90_000);
  };
  await doc.cap('BÁC SĨ MỚI: đăng nhập bằng mật khẩu TẠM → bị buộc đặt mật khẩu riêng'); await beat(2500);
  await newPw(doc, p1);
  await openPatient(doc); await doc.click('.side nav a', 'Khám lâm sàng'); await sleep(1500);
  await doc.cap('Bác sĩ khoa Mắt ĐỌC được khối khám Mắt của bệnh nhân'); await doc.shot('1-doc-duoc');
  await beat(4000);

  // (b) quên mật khẩu → quản trị cấp mật khẩu tạm → vẫn đọc lại được dữ liệu
  await doc.click('a', 'đăng xuất'); await doc.page.waitForSelector('input[autocomplete="username"]', { timeout: 60_000, polling: 500 });
  await doc.cap('(b) Bác sĩ QUÊN MẬT KHẨU → bấm "Quên mật khẩu?" gửi yêu cầu cho quản trị'); await beat(2000);
  await doc.click('a', 'Quên mật khẩu?'); await doc.waitText('Hệ thống không tự gửi mật khẩu qua email');
  await doc.type('input[type=email]', user); await doc.click('button', 'Gửi yêu cầu cấp lại mật khẩu'); await doc.waitText('Đã gửi yêu cầu tới quản trị');
  await doc.shot('2-gui-yeu-cau'); await beat(2500);
  const adm = await open('quantri02', 1, 2);
  await passMfa(adm, 'Cấp tài khoản cho nhân viên mới');
  await adm.waitText('Yêu cầu cấp lại mật khẩu (', 90_000);
  await adm.cap('QUẢN TRỊ thấy yêu cầu → (sau khi xác minh đúng người) bấm "Cấp mật khẩu tạm"'); await beat(3500);
  await adm.click('button', 'Cấp mật khẩu tạm', user); await adm.waitText('Mật khẩu tạm của');
  const temp = await adm.page.evaluate(() => (document.querySelector('.warnbar code') as HTMLElement | null)?.textContent ?? '');
  await adm.cap(`Mật khẩu tạm (hiện MỘT lần): ${temp}`); await adm.shot('3-cap-mat-khau'); await beat(3500);
  await doc.click('a', 'Quay lại đăng nhập').catch(() => undefined);
  await doc.type('input[autocomplete="username"]', user); await doc.type('input[autocomplete="current-password"]', temp); await doc.click('button', 'Đăng nhập');
  await newPw(doc, p2);
  await openPatient(doc); await doc.click('.side nav a', 'Khám lâm sàng'); await sleep(1500);
  await doc.cap('Đổi mật khẩu xong → VẪN đọc lại được dữ liệu cũ (khoá giải mã cấp theo TÀI KHOẢN, mật khẩu chỉ để xác thực)'); await doc.shot('4-van-doc-duoc');
  await beat(4500);

  // (a) thu hồi: quản trị khoá tài khoản → phiên bị thu hồi ngay
  await adm.click('a', 'Quản trị tài khoản').catch(() => undefined);
  await adm.page.waitForFunction((u) => Array.from(document.querySelectorAll('tbody tr')).some((r) => r.textContent?.includes(u)), { timeout: 60_000, polling: 500 }, user);
  await adm.cap('(a) QUẢN TRỊ bấm "Khóa" tài khoản bác sĩ → hiệu lực NGAY'); await beat(2500);
  await adm.click('button', 'Khóa', user);
  await adm.page.waitForFunction((u) => Array.from(document.querySelectorAll('tbody tr')).some((r) => r.textContent?.includes(u) && /Đã khóa/.test(r.textContent ?? '')), { timeout: 60_000, polling: 500 }, user);
  await adm.page.evaluate((u) => { Array.from(document.querySelectorAll('tbody tr')).find((r) => r.textContent?.includes(u) && /Đã khóa/.test(r.textContent ?? ''))?.scrollIntoView({ block: 'center' }); }, user);
  await sleep(800); await adm.shot('5-da-khoa');                          // cuộn tới dòng "Đã khóa" của bác sĩ tạm (nằm cuối bảng 30 tài khoản)
  const after = await doc.waitAny(['Chưa kết nối máy chủ', 'Không tải được hồ sơ', 'Lỗi:', 'hết hạn', 'thu hồi'], 25_000).catch(() => '');
  await doc.cap(after ? `Phiên của bác sĩ BỊ THU HỒI NGAY: màn hình bác sĩ mất kết nối ("${after}…")` : 'Quản trị đã khoá: mọi thao tác tiếp theo của bác sĩ sẽ bị máy chủ từ chối'); await doc.shot('6-bi-thu-hoi');
}

// ---------- K8: mô phỏng BỊ TẤN CÔNG → màn quản trị tự báo ----------
async function k8(): Promise<void> {
  const qt = adminC!;
  const user = `bs.k8.${Date.now()}@congty.vn`, temp = 'Tam-thoi-2026-ab';
  const created = await qt.api<{ userId: string }>('POST', '/api/v2/admin/users', { username: user, role: 'BAC_SI', khoa: 'Mat', displayName: 'BS demo K8 (tam)', password: temp });
  try {
    const adm = await open('quantri02', 0, 1);
    await passMfa(adm, 'Cấp tài khoản cho nhân viên mới');
    await adm.click('.adm-tabs button', 'Cảnh báo');
    await adm.waitText('Sự kiện bảo mật gần đây', 30_000);
    const before = await adm.page.$eval('.adm-pill', (e) => e.textContent ?? '').catch(() => '');
    await adm.cap(`QUẢN TRỊ đang theo dõi tab Cảnh báo. Trạng thái hiện tại: ${before.trim()}`); await adm.shot('1-truoc'); await beat(5000);
    await adm.cap('KẺ TẤN CÔNG bắt đầu DÒ MẬT KHẨU một tài khoản bác sĩ (7 lần sai liên tiếp)…'); await beat(3000);
    for (let i = 0; i < 7; i++) {
      await MedClient.signIn(DEMO_URL, user, 'doan-mat-khau-sai-' + i, new MemoryDeviceKeyStore(), { fetch: demoFetch }).catch(() => undefined);
      await adm.cap(`Kẻ tấn công thử mật khẩu sai lần ${i + 1}/7…`); await sleep(HIDDEN ? 200 : 700);
    }
    at('K8: chờ màn quản trị tự phát hiện (không tải lại trang)');
    await adm.page.waitForSelector('.adm-fresh', { timeout: 60_000 });
    const pill = await adm.page.$eval('.adm-pill', (e) => e.textContent ?? '');
    await adm.cap(`MÁY CHỦ TỰ PHÁT HIỆN, không cần tải lại trang → ${pill.trim()}. Tài khoản bị dò đã bị KHOÁ TẠM.`); await adm.shot('2-phat-hien');
  } finally { await qt.api('PUT', `/api/v2/admin/users/${created.userId}`, { status: 'DISABLED' }).catch(() => undefined); }
}

// ---------- dọn dẹp + điều khiển ----------
/** Thu hồi các máy do CHÍNH TIẾN TRÌNH này tạo qua API (K4, K5, K7, thu hồi máy cũ). Máy của hồ sơ trình duyệt demo được GIỮ để lần sau dùng lại. */
async function cleanup(): Promise<void> {
  try { await cleanupDevices(adminC); } catch (e) { console.log('(không dọn được thiết bị demo:', (e as Error).message + ')'); }      // dùng lại phiên quản trị đã đăng nhập (không đăng nhập thêm máy)
}
async function waitUserClose(): Promise<void> {
  if (HIDDEN) return;
  console.log('\n✔ Demo xong. Các cửa sổ vẫn MỞ để bạn trình bày. Đóng cửa sổ trình duyệt (hoặc nhấn Ctrl+C ở đây) để kết thúc.');
  await new Promise<void>((res) => { let left = browsers.length; for (const b of browsers) b.on('disconnected', () => { if (--left <= 0) res(); }); process.once('SIGINT', () => res()); });
}

const SC: Record<string, { title: string; run: () => Promise<void> | void }> = {
  k1: { title: 'Một ảnh, năm vùng, mỗi khoa thấy một phần', run: k1 },
  k2: { title: 'Bác sĩ chỉ thấy phiếu khám của khoa mình', run: k2 },
  k3: { title: 'Người nhập cách ly: cùng vai trò vẫn không thấy của nhau', run: k3 },
  k4: { title: 'Máy chủ chỉ giữ bản mã — "mù"', run: k4 },
  k5: { title: 'Quản trị rất mạnh nhưng không đọc được bệnh án', run: k5 },
  k6: { title: 'Giám sát: đọc tất cả nhưng phải có MFA và nêu lý do', run: k6 },
  k7: { title: 'Thu hồi quyền có hiệu lực ngay; đổi mật khẩu không mất dữ liệu', run: k7 },
  k8: { title: 'Mô phỏng bị tấn công dò mật khẩu → màn quản trị tự báo', run: k8 },
};
if (!SC[which]) {
  console.log('Cú pháp: npx tsx app/test-ui/kich-ban.ts <k1..k7> [--cccd=<12 số>] [--an] [--chup]\n');
  for (const [k, v] of Object.entries(SC)) console.log(`  ${k}  ${v.title}`);
  process.exit(which ? 1 : 0);
}
try {
  console.log(`\n▶ ${which.toUpperCase()} — ${SC[which].title}${HIDDEN ? '  (chạy ẨN)' : ''}\n  Kết quả hiện trên cửa sổ trình duyệt vừa mở.`);
  await ensureServer();
  await trimDevices();
  browser = await launch('A');
  await SC[which].run();
  await waitUserClose();
} catch (e) {
  console.error('\n✗ LỖI:', (e as Error).message.split('\n')[0], stage ? `\n  (đang ở bước: ${stage})` : '');
  process.exitCode = 1;
  if (SHOT) { mkdirSync(shotDir, { recursive: true }); let n = 0; for (const b of browsers) for (const p of await b.pages().catch(() => [])) await p.screenshot({ path: resolve(shotDir, `${which}-LOI-${n++}.png`) }).catch(() => undefined); }
} finally {
  for (const b of browsers) await b.close().catch(() => undefined);
  await cleanup();
  process.exit(process.exitCode ?? 0);
}
