// AGENT CHỐNG TẤN CÔNG WEB trên Spring thật: tấn công qua cổng tin cậy ⇒ chặn + khoá ĐÚNG IP khách + cảnh báo khẩn ra ngoài; chỉ Quản trị xem/mở khoá.
// "IP khách" được giả lập đúng như public-gateway làm: kết nối từ loopback kèm header X-Medabe-Client-IP.
// Cần jar: (cd security/storage && ./mvnw -DskipTests package).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_USERS, startResearchStack, type ResearchStack } from '../deploy/research-stack.js';
import { ResearchClient } from './client.js';
import { MemoryDeviceKeyStore } from './keys.js';

const JAR = existsSync(resolve('security/storage/target')) && readdirSync(resolve('security/storage/target')).some((f) => /^medabe-storage-.*\.jar$/.test(f));
const pw = (u: string) => DEMO_USERS.find((x) => x.username === u)!.password;

let S: ResearchStack;
let hook: Server;
const alerts: string[] = [];

beforeAll(async () => {
  if (!JAR) return;
  hook = createServer((req, res) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { alerts.push(b); res.end(); }); });
  await new Promise<void>((r) => hook.listen(0, '127.0.0.1', r));
  S = await startResearchStack({
    passwordIterations: 20000, noNodes: true,
    env: { MEDABE_PROXY_CLIENT_HEADER: 'X-Medabe-Client-IP', MEDABE_ALERT_WEBHOOK: `http://127.0.0.1:${(hook.address() as { port: number }).port}/hook`, MEDABE_GUARD_LOGIN_FAIL: '4' },
  });
}, 300_000);
afterAll(async () => { await S?.stop(); hook?.close(); });

const from = (ip: string): typeof fetch => (async (i: RequestInfo | URL, init?: RequestInit) => {
  const headers = new Headers(init?.headers);
  headers.set('x-medabe-client-ip', ip);
  return S.fetch(i, { ...init, headers: Object.fromEntries(headers) });
}) as typeof fetch;
const get = async (ip: string, path: string) => { const r = await from(ip)(S.baseUrl + path); return { status: r.status, body: (await r.json().catch(() => ({}))) as { error?: string; retryAfterSeconds?: number } }; };
const client = (f: typeof fetch) => new ResearchClient({ baseUrl: S.baseUrl, fetch: f, store: new MemoryDeviceKeyStore(), pin: { registryPk: S.registryPk } });
const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 50)); };

describe.skipIf(!JAR)('agent chống tấn công web (Spring thật)', () => {
  const kxau = '192.168.50.5', khac = '192.168.50.6';

  it('tấn công SQL injection bị chặn, IP bị khoá ngay; người khác vẫn dùng bình thường', async () => {
    expect((await get(kxau, '/api/config')).status).toBe(200);
    const a = await get(kxau, '/api/records?patientIdx=1%27%20UNION%20SELECT%20password%20FROM%20users--');
    expect(a.status).toBe(403);
    expect(a.body.error).toBe('REQUEST_BLOCKED');
    expect(a.body.retryAfterSeconds).toBeGreaterThan(800);
    const sau = await get(kxau, '/api/config');
    expect(sau).toMatchObject({ status: 403, body: { error: 'IP_BLOCKED' } });
    expect((await get(khac, '/api/config')).status).toBe(200);
  });

  it('cảnh báo khẩn đi ra ngoài: có IP nguồn, KHÔNG chứa câu lệnh/đường dẫn tấn công; nhật ký tại máy chủ có chi tiết', async () => {
    await until(() => alerts.length > 0);
    await new Promise((r) => setTimeout(r, 300));
    expect(alerts).toHaveLength(1);                       // phát hiện + khoá = MỘT cảnh báo
    expect(alerts[0]).toContain(kxau);
    expect(alerts[0]).not.toMatch(/UNION|patientIdx|api\/records/);
    expect(readFileSync(join(S.dataDir, 'canh-bao.log'), 'utf8')).toContain(kxau);
  });

  it('chỉ Quản trị xem được trạng thái; mở khoá xong IP dùng lại được', async () => {
    const bs = client(from(khac)), qt = client(from(khac));
    await bs.signIn('bsnhi01', pw('bsnhi01'));
    await qt.signIn('quantri01', pw('quantri01'));
    await expect(bs.call('GET', '/api/v2/admin/guard')).rejects.toMatchObject({ status: 403 });
    await expect(bs.call('POST', '/api/v2/admin/guard/unblock', { ip: kxau })).rejects.toMatchObject({ status: 403 });

    const st = await qt.call<{ mode: string; bans: { ip: string; rule: string }[]; recent: { ip: string; rule: string; request: string }[]; channels: { webhook: boolean } }>('GET', '/api/v2/admin/guard');
    expect(st.mode).toBe('block');
    expect(st.channels.webhook).toBe(true);
    expect(st.bans).toContainEqual(expect.objectContaining({ ip: kxau, rule: 'SQLI' }));
    expect(st.recent.some((r) => r.ip === kxau && r.request.includes('/api/records'))).toBe(true);

    const nk = await qt.call<{ chain: { ok: boolean }; records: { action: string; detail: string }[] }>('GET', '/api/v2/admin/audit?limit=200');
    expect(nk.chain.ok).toBe(true);                       // màn "Cảnh báo" đọc từ đây để báo đỏ trong ứng dụng
    for (const action of ['v2.web.block', 'v2.web.attack.high']) expect(nk.records.some((r) => r.action === action && r.detail.includes(`ip=${kxau}`)), action).toBe(true);

    const thu = await qt.call<{ ketQua: { kenh: string; ok: boolean }[] }>('POST', '/api/v2/admin/guard/test-alert');
    expect(thu.ketQua).toEqual(expect.arrayContaining([{ kenh: 'nhatky', ok: true }, { kenh: 'webhook', ok: true }]));

    await qt.call('POST', '/api/v2/admin/guard/unblock', { ip: kxau });
    expect((await get(kxau, '/api/config')).status).toBe(200);
  });

  it('dò mật khẩu: sai liên tiếp thì địa chỉ đó bị khoá', async () => {
    const ip = '192.168.50.7';
    const c = client(from(ip));
    for (let i = 0; i < 4; i++) await expect(c.signIn('bsmat01', `mat-khau-sai-${i}`)).rejects.toMatchObject({ status: 401 });
    await expect(c.signIn('bsmat01', pw('bsmat01'))).rejects.toMatchObject({ status: 403, code: 'IP_BLOCKED' });
  });

  it('máy chủ không tự khoá chính nó: yêu cầu độc hại từ loopback vẫn bị từ chối nhưng loopback không bị khoá', async () => {
    expect((await S.fetch(`${S.baseUrl}/.env`)).status).toBe(403);
    expect((await S.fetch(`${S.baseUrl}/api/config`)).status).toBe(200);
  });
});
