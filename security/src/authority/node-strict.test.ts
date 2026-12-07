// W9 — "nút cấp khoá tin đánh giá của backend". Backend GIẢ (bị chiếm) khai gid/thiết bị/thuộc tính tuỳ ý:
//   - hành vi cũ (mặc định): nút cấp khoá cho đúng điều backend khai  => TÁI HIỆN lỗ hổng;
//   - strictGrants: nút tự kiểm chữ ký thiết bị, ghim thiết bị, chỉ cấp theo sổ do QUẢN TRỊ NÚT duyệt, không nhận lại vé => backend bị chiếm không mạo danh/nâng quyền được.
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { dealAuthority } from '../abe/rw15.js';
import { createNode } from './node.js';

const TAG = '2026W49';
const ADMIN = 'a'.repeat(32);
const BACSI = `MED:Role:BacSi#${TAG}.0`, GIAMSAT = `MED:Role:GiamSat#${TAG}.0`;
const hex = (b: ArrayBuffer | Uint8Array) => Buffer.from(b instanceof Uint8Array ? b : new Uint8Array(b)).toString('hex');
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });

interface Dev { pub: string; sign(msg: string): Promise<string> }
async function newDevice(): Promise<Dev> {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pub = hex(await crypto.subtle.exportKey('raw', k.publicKey));
  return { pub, sign: async (m) => hex(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k.privateKey, new TextEncoder().encode(m))) };
}

/** Backend giả: `reply(req)` quyết định trả gì cho yêu cầu đổi vé (mô phỏng backend trung thực hoặc ĐÃ BỊ CHIẾM). */
let reply: (req: { jti: string; org: string }) => Record<string, unknown> = () => ({});
const cleanup: (() => void)[] = [];
afterEach(() => { cleanup.splice(0).forEach((f) => f()); });

// Cổng mà fetch() từ chối kết nối (WHATWG "bad port") nằm trong dải cổng động của Windows.
const FETCH_BLOCKED = new Set([1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080]);
const listen = (app: { listen: (port: number, host: string, cb: () => void) => import('node:http').Server }) => new Promise<import('node:http').Server>((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });

async function startNode(strictGrants: boolean) {
  const dir = mkdtempSync(join(tmpdir(), 'node-strict-'));
  const { shares } = dealAuthority('MED', 3, 2);
  const mock = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/api/epochs')) return json({ tag: TAG, retention: [TAG], counters: {} });
    if (url.endsWith('/api/v2/internal/tickets/redeem')) return json(reply(JSON.parse(String(init?.body))));
    if (url.endsWith('/api/events')) return json({ ok: true });
    return new Response('nf', { status: 404 });
  }) as typeof fetch;
  const { app } = createNode({
    dir, org: 'SoYTe', share: shares[1], adminToken: ADMIN, registryPk: '00'.repeat(32), storageBase: 'http://backend.test', serviceToken: 'svc', indexKey: 'k'.repeat(64),
    research: { backendBase: 'http://backend.test' }, fetchFn: mock, strictGrants,
  });
  let server = await listen(app);
  while (FETCH_BLOCKED.has((server.address() as AddressInfo).port)) { server.close(); server = await listen(app); }   // cổng 0 có thể rơi vào cổng fetch cấm ("bad port")
  cleanup.push(() => { server.close(); server.closeAllConnections?.(); rmSync(dir, { recursive: true, force: true }); });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const admin = (path: string, method = 'GET', body?: unknown) => fetch(url + path, { method, headers: { 'x-admin-token': ADMIN, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, body: (await r.json()) as Record<string, any> }));
  /** Một lần xin khoá: thiết bị `signer` ký vé; backend (qua `reply`) khai gid/devicePub/attrs. Mỗi lần dùng jti MỚI trừ khi truyền jti. */
  const ask = async (signer: Dev, attrs: string[], jti = randomBytes(16).toString('hex')) => {
    const sig = await signer.sign(`medabe/ticket/v1|${jti}|SoYTe`);
    const r = await fetch(url + '/v2/partials', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jti, sig, attrs }) });
    return { status: r.status, body: (await r.json()) as { error?: string; pending?: string; partials?: Record<string, unknown>; denied?: Record<string, string>; indexKey?: string }, jti };
  };
  return { ask, admin, url };
}

const GID = 'g'.repeat(64);

describe('W9 — nút cấp khoá tin backend', () => {
  it('HÀNH VI CŨ (mặc định): backend bị chiếm khai gid + thuộc tính tuỳ ý (kể cả GiamSat) thì nút CẤP — tái hiện lỗ hổng', async () => {
    const n = await startNode(false);
    const attacker = await newDevice();
    reply = () => ({ userId: 'u-nan-nhan', gid: GID, devicePub: attacker.pub, attrs: ['MED:Role:BacSi', 'MED:Role:GiamSat'], indexKey: true });
    const r = await n.ask(attacker, [BACSI, GIAMSAT]);
    expect(r.status).toBe(200);
    expect(Object.keys(r.body.partials ?? {}).sort()).toEqual([BACSI, GIAMSAT].sort());      // cả hai thuộc tính được cấp, không ai duyệt
    expect(r.body.indexKey).toBeTruthy();
  });

  describe('strictGrants (nút độc lập)', () => {
    it('backend bị chiếm khai người MỚI (chữ ký của kẻ tấn công, gid nạn nhân) → không cấp gì, chờ quản trị nút duyệt', async () => {
      const n = await startNode(true);
      const attacker = await newDevice();
      reply = () => ({ userId: 'u-nan-nhan', gid: GID, devicePub: attacker.pub, attrs: ['MED:Role:BacSi', 'MED:Role:GiamSat'], indexKey: true });
      const r = await n.ask(attacker, [BACSI, GIAMSAT]);
      expect(r.status).toBe(403);
      expect(r.body.error).toBe('NODE_APPROVAL_PENDING');
      expect(r.body.partials).toBeUndefined();
      expect(r.body.indexKey).toBeUndefined();
      const p = await n.admin('/admin/pending');
      expect(p.body.pending).toHaveLength(1);
      expect(p.body.pending[0].why).toContain('NEW_IDENTITY');
    });

    it('quản trị nút duyệt đúng người/thiết bị/thuộc tính → chỉ cấp phần ĐÃ DUYỆT; backend tự thêm thuộc tính (leo thang) không được cấp', async () => {
      const n = await startNode(true);
      const dev = await newDevice();
      reply = () => ({ userId: 'u-bacsi', gid: GID, devicePub: dev.pub, attrs: ['MED:Role:BacSi'], indexKey: true });
      const first = await n.ask(dev, [BACSI]);
      expect(first.status).toBe(403);
      const ok = await n.admin(`/admin/pending/${first.body.pending}/approve`, 'POST', {});
      expect(ok.status).toBe(200);
      expect(ok.body.attrs).toEqual(['Role:BacSi']);
      const second = await n.ask(dev, [BACSI]);
      expect(second.status).toBe(200);
      expect(Object.keys(second.body.partials ?? {})).toEqual([BACSI]);
      expect(second.body.indexKey).toBeTruthy();
      // backend bị chiếm nâng quyền cho CHÍNH người này: khai thêm GiamSat
      reply = () => ({ userId: 'u-bacsi', gid: GID, devicePub: dev.pub, attrs: ['MED:Role:BacSi', 'MED:Role:GiamSat'], indexKey: true });
      const esc = await n.ask(dev, [BACSI, GIAMSAT]);
      expect(esc.status).toBe(200);
      expect(Object.keys(esc.body.partials ?? {})).toEqual([BACSI]);                       // GiamSat KHÔNG được cấp
      expect(esc.body.denied?.[GIAMSAT]).toMatch(/NODE_APPROVAL_PENDING/);
      const p = await n.admin('/admin/pending');
      expect(p.body.pending.some((x: { why: string[] }) => x.why.some((w) => w.startsWith('ESCALATION:MED:Role:GiamSat')))).toBe(true);
    });

    it('MẠO DANH: backend khai gid + khoá thiết bị của nạn nhân nhưng chữ ký là của kẻ khác → POP_INVALID_AT_NODE', async () => {
      const n = await startNode(true);
      const victim = await newDevice(), attacker = await newDevice();
      reply = () => ({ userId: 'u-bacsi', gid: GID, devicePub: victim.pub, attrs: ['MED:Role:BacSi'], indexKey: true });
      const p1 = await n.ask(victim, [BACSI]);                                              // nạn nhân thật đăng ký lần đầu
      await n.admin(`/admin/pending/${p1.body.pending}/approve`, 'POST', {});
      const fake = await n.ask(attacker, [BACSI]);                                          // kẻ chiếm backend không có khoá riêng của thiết bị
      expect(fake.status).toBe(403);
      expect(fake.body.error).toBe('POP_INVALID_AT_NODE');
    });

    it('backend thay khoá thiết bị của nạn nhân bằng khoá của kẻ tấn công (chữ ký hợp lệ của kẻ đó) → thiết bị lạ, chờ duyệt, không cấp', async () => {
      const n = await startNode(true);
      const victim = await newDevice(), attacker = await newDevice();
      reply = () => ({ userId: 'u-bacsi', gid: GID, devicePub: victim.pub, attrs: ['MED:Role:BacSi'], indexKey: true });
      const p1 = await n.ask(victim, [BACSI]);
      await n.admin(`/admin/pending/${p1.body.pending}/approve`, 'POST', {});
      reply = () => ({ userId: 'u-bacsi', gid: GID, devicePub: attacker.pub, attrs: ['MED:Role:BacSi'], indexKey: true });
      const r = await n.ask(attacker, [BACSI]);
      expect(r.status).toBe(403);
      expect(r.body.error).toBe('NODE_APPROVAL_PENDING');
      expect((await n.admin('/admin/pending')).body.pending[0].why).toContain('NEW_DEVICE');
    });

    it('vé dùng lại bị từ chối (chống phát lại) ngay cả khi backend khai trung thực', async () => {
      const n = await startNode(true);
      const dev = await newDevice();
      reply = () => ({ userId: 'u-bacsi', gid: GID, devicePub: dev.pub, attrs: ['MED:Role:BacSi'], indexKey: true });
      const p1 = await n.ask(dev, [BACSI]);
      await n.admin(`/admin/pending/${p1.body.pending}/approve`, 'POST', {});
      const jti = randomBytes(16).toString('hex');
      expect((await n.ask(dev, [BACSI], jti)).status).toBe(200);
      const again = await n.ask(dev, [BACSI], jti);
      expect(again.status).toBe(403);
      expect(again.body.error).toBe('JTI_REPLAY');
    });

    it('thu hồi trong sổ có hiệu lực ngay; từ chối yêu cầu thì người đó vẫn không được cấp; admin API cần token', async () => {
      const n = await startNode(true);
      const dev = await newDevice();
      reply = () => ({ userId: 'u-bacsi', gid: GID, devicePub: dev.pub, attrs: ['MED:Role:BacSi'], indexKey: true });
      const p1 = await n.ask(dev, [BACSI]);
      await n.admin(`/admin/pending/${p1.body.pending}/approve`, 'POST', {});
      expect((await n.ask(dev, [BACSI])).status).toBe(200);
      const ledger = await n.admin('/admin/ledger');
      expect(ledger.body.ledger).toHaveLength(1);
      const rv = await n.admin('/admin/ledger/revoke', 'POST', { gidRef: ledger.body.ledger[0].gidRef, attr: 'Role:BacSi' });
      expect(rv.status).toBe(200);
      const after = await n.ask(dev, [BACSI]);
      expect(after.status).toBe(200);
      expect(Object.keys(after.body.partials ?? {})).toEqual([]);                           // sổ không còn thuộc tính này
      expect(after.body.denied?.[BACSI]).toMatch(/NODE_APPROVAL_PENDING/);
      // yêu cầu bị từ chối
      const dev2 = await newDevice();
      reply = () => ({ userId: 'u-la', gid: 'z'.repeat(64), devicePub: dev2.pub, attrs: ['MED:Role:BacSi'], indexKey: true });
      const p2 = await n.ask(dev2, [BACSI]);
      expect((await n.admin(`/admin/pending/${p2.body.pending}/deny`, 'POST', {})).status).toBe(200);
      expect((await n.ask(dev2, [BACSI])).status).toBe(403);
      // không có token quản trị (hoặc sai token) thì không duyệt/xem được gì
      expect((await fetch(n.url + '/admin/pending')).status).toBe(401);
      expect((await fetch(n.url + `/admin/pending/${p2.body.pending}/approve`, { method: 'POST', headers: { 'x-admin-token': 'sai-token' } })).status).toBe(401);
    });
  });

  describe('tiêu đề bảo mật của nút', () => {
    it('mọi phản hồi (kể cả 401 và JSON thành công) đều no-store + nosniff + chống nhúng khung, và không lộ x-powered-by', async () => {
      const n = await startNode(true);
      for (const path of ['/info', '/admin/pending']) {
        const r = await fetch(n.url + path);
        expect(r.headers.get('cache-control')).toBe('no-store');
        expect(r.headers.get('x-content-type-options')).toBe('nosniff');
        expect(r.headers.get('x-frame-options')).toBe('DENY');
        expect(r.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
        expect(r.headers.get('x-powered-by')).toBeNull();
      }
    });
  });
});
