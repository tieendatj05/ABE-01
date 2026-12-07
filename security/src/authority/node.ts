// MỘT nút cấp khoá của cơ quan logic "MED" (vd Bệnh viện, Sở Y tế, App xác thực trên điện thoại).
// Mỗi nút: giữ một share (α_i, β_i) của riêng nó, có admin token riêng, danh sách cấp quyền riêng, audit riêng.
// Cần >= k nút cùng đồng thuận (mỗi nút tự duyệt theo chính sách của nó) mới ghép được một khoá hợp lệ.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { ed25519 } from '@noble/curves/ed25519.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import express from 'express';
import { partialKey, type Partial, type Share } from '../abe/rw15.js';
import { bearer, cors, requireAdmin, safeEq } from '../common/http.js';
import { isIssuable, parseVersioned, type EpochDirectory } from '../common/epoch.js';
import { JsonStore, type AuditRec } from '../common/persist.js';
import { isLanPeer } from '../network/lan.js';

export const gidMessage = (gid: string, devicePub: string) => new TextEncoder().encode(`medabe/gid/${gid}|${devicePub}`);
export const deviceIdOf = (devicePub: string) => bytesToHex(sha256(hexToBytes(devicePub))).slice(0, 16);

interface Holder { gid: string; name: string; token: string; devicePub: string; deviceId: string; attrs: string[]; disabled: boolean }
interface BgGrant { gid: string; patientIdx: string; until: number; counter: number; reason: string }
interface Pending { id: string; gid: string; attrs: string[]; approved: boolean; partials?: Record<string, Partial> }
interface OpenPolicy { enabled: boolean; attrs: string[] }
/** Sổ cấp quyền RIÊNG của nút (chỉ dùng khi strictGrants): người (GID) nào, thiết bị nào, thuộc tính nào đã được QUẢN TRỊ CỦA NÚT NÀY duyệt. Không do backend quyết. */
interface LedgerEntry { userId?: string; devices: string[]; attrs: string[]; approvedAt: string; approvedBy: string }
/** Yêu cầu backend đưa ra mà sổ chưa có: người mới, thiết bị mới hoặc thuộc tính mới (leo thang). Chờ quản trị của nút duyệt/từ chối. */
interface PendingReq { id: string; gid: string; userId?: string; devicePub: string; attrs: string[]; why: string[]; firstAt: string; lastAt: string; count: number }
interface State {
  ledger?: Record<string, LedgerEntry>;
  pending?: Record<string, PendingReq>;
  usedJti?: string[];         // vé đã dùng ở nút này (chống phát lại, kể cả khi backend bị chiếm)
  open?: OpenPolicy;          // đăng ký tự do: máy đã có chứng chỉ registry tự nhận bộ quyền mặc định (admin bật/tắt/đặt)
  grants: Record<string, { name: string; attrs: string[] }>;
  holders: Record<string, Holder>;                 // theo gid
  breakGlass: BgGrant[];
  audit: AuditRec[];
}

export interface NodeOptions {
  dir: string;
  org: string;                    // tên tổ chức, vd "BenhVien"
  share: Share;
  adminToken: string;
  registryPk: string;             // khoá công khai Ed25519 của registry (hex)
  storageBase: string;            // máy chủ lưu trữ: công bố epoch + nhận cảnh báo
  serviceToken?: string;          // token dịch vụ để đẩy sự kiện lên máy chủ lưu trữ (nút chạy cùng máy chủ chính)
  /** Token RIÊNG của nút (xem node-token.ts): nút chạy ở máy khác chỉ cần cái này, không cần token dịch vụ chính. Có thì ưu tiên. */
  nodeToken?: string;
  requiresApproval?: boolean;     // true: phải có người (điện thoại) bấm duyệt từng yêu cầu cấp khoá
  approverToken?: string;
  breakGlassHours?: number;
  /** Mặc định đăng ký tự do (chỉ dùng khi nút chưa có cấu hình do admin đặt). attrs là tên rút gọn, vd "Role:BacSi". */
  defaultOpen?: { enabled: boolean; attrs: string[] };
  indexKey: string;               // khoá chỉ mục mù (HMAC) dùng chung giữa các nút, giao cho nhân viên lâm sàng lúc đăng ký
  webhook?: string;               // URL nhận cảnh báo (kết nối SMS/Email/Slack...)
  fetchFn?: typeof fetch;
  /**
   * Luồng nghiên cứu: cấp khoá theo VÉ do backend (tài khoản người dùng) thay vì "holder"/mã cấp quyền theo thiết bị.
   * Nút không giữ danh sách người dùng; mỗi lần cấp đều hỏi lại backend (giờ làm việc, trạng thái tài khoản, thiết bị, phiên).
   */
  research?: { backendBase: string };
  /**
   * Chế độ NÚT ĐỘC LẬP (vá W9): nút KHÔNG tin backend về "ai là ai, được thuộc tính gì". Mỗi lần cấp, nút (1) tự kiểm chữ ký của THIẾT BỊ trên vé bằng khoá thiết bị
   * đã được quản trị nút duyệt (ghim), (2) chỉ cấp thuộc tính có trong SỔ CẤP QUYỀN riêng của nút, (3) không nhận lại vé đã dùng. Người mới / thiết bị mới / thuộc tính mới
   * chỉ được cấp sau khi quản trị của nút duyệt (/admin/pending). Hệ quả: kẻ chiếm backend không mạo danh được ai và không tự nâng quyền được. Mặc định TẮT (hành vi cũ).
   */
  strictGrants?: boolean;
}

/** Kiểm chữ ký ECDSA P-256 (r||s, 128 hex) của thiết bị trên `message` bằng khoá công khai thô 65 byte (130 hex). */
async function verifyP256(pubHex: string, message: string, sigHex: string): Promise<boolean> {
  try {
    if (!/^[0-9a-f]{130}$/.test(pubHex) || !/^[0-9a-f]{128}$/i.test(sigHex)) return false;
    const pub = await crypto.subtle.importKey('raw', hexToBytes(pubHex) as BufferSource, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, hexToBytes(sigHex.toLowerCase()) as BufferSource, new TextEncoder().encode(message) as BufferSource);
  } catch { return false; }
}

export function createNode(o: NodeOptions) {
  const f = o.fetchFn ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const store = new JsonStore<State>(o.dir);
  const S = store.open(() => ({ grants: {}, holders: {}, breakGlass: [], audit: [] }));
  S.open ??= { enabled: !!o.defaultOpen?.enabled, attrs: (o.defaultOpen?.attrs ?? []).map((a) => `MED:${a}`) };
  S.ledger ??= {}; S.pending ??= {}; S.usedJti ??= [];
  const MAX_PENDING = 200;
  const BG_MS = (o.breakGlassHours ?? 24) * 3600_000;
  const pending = new Map<string, Pending>();

  async function epochs(): Promise<EpochDirectory> {
    const r = await f(`${o.storageBase}/api/epochs`);
    if (!r.ok) throw new Error('Không lấy được thư mục epoch');
    return (await r.json()) as EpochDirectory;
  }

  if (!o.nodeToken && !o.serviceToken) throw new Error('Nút cần nodeToken (token riêng) hoặc serviceToken');
  const backendAuth = (): Record<string, string> => (o.nodeToken ? { 'x-node-org': o.org, 'x-node-token': o.nodeToken } : { 'x-service-token': o.serviceToken! });

  async function alert(type: string, severity: 'INFO' | 'WARN' | 'CRITICAL', detail: string, subject?: string, deviceGid?: string) {
    store.log(o.org, `alert.${type}`, detail);
    const body = JSON.stringify({ source: `node:${o.org}`, type, severity, detail, subject, deviceGid });
    await f(`${o.storageBase}/api/events`, { method: 'POST', headers: { 'content-type': 'application/json', ...backendAuth() }, body }).catch(() => undefined);
    if (o.webhook) await f(o.webhook, { method: 'POST', headers: { 'content-type': 'application/json' }, body }).catch(() => undefined);
  }

  const holderOf = (req: express.Request) => Object.values(S.holders).find((h) => safeEq(h.token, bearer(req)) && !h.disabled);

  /** Nút này CÓ cấp thuộc tính `attr` (đã phiên bản hoá) cho `h` không? */
  async function mayIssue(h: Holder, attr: string, dir: EpochDirectory): Promise<string | null> {
    const ok = isIssuable(attr, dir);
    if (!ok.ok) return ok.reason;
    const base = ok.base;
    if (base === `MED:Device:${h.deviceId}`) return null;                        // thuộc tính thiết bị: mặc định
    if (base.startsWith('MED:BG:')) {                                              // phá vỡ kính: phải đang kích hoạt
      const idx = base.slice('MED:BG:'.length);
      const g = S.breakGlass.find((x) => x.gid === h.gid && x.patientIdx === idx && x.until > Date.now());
      if (!g) return 'chưa kích hoạt phá-vỡ-kính cho bệnh nhân này (hoặc đã hết hạn)';
      // Quản trị đóng phá-vỡ-kính sớm = tăng bộ đếm: không cấp khoá của bộ đếm MỚI hơn lúc kích hoạt.
      return (parseVersioned(attr)?.counter ?? 0) <= g.counter ? null : 'phá-vỡ-kính đã bị đóng (epoch đã đổi)';
    }
    return h.attrs.includes(base) ? null : `nút ${o.org} không cấp ${base} cho người này`;
  }

  async function issue(h: Holder, attrs: string[]) {
    const dir = await epochs();
    const out: Record<string, Partial> = {};
    const denied: Record<string, string> = {};
    for (const a of attrs) {
      const why = await mayIssue(h, a, dir);
      if (why) denied[a] = why;
      else out[a] = partialKey(o.share, h.gid, a);
    }
    return { partials: out, denied };
  }

  const app = express();
  app.disable('x-powered-by');
  // Nút trả JSON chứa khoá một phần/sổ cấp quyền: không cache, không cho trình duyệt đoán kiểu nội dung, không nhúng khung (giống bộ lọc SecurityHeadersFilter của máy chủ chính).
  app.use((_q, res, next) => {
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    next();
  });
  app.use((req, res, next) => {
    if (!isLanPeer(req.socket.remoteAddress ?? '')) return void res.status(403).json({ error: 'LAN_ONLY: chỉ cho phép thiết bị cùng mạng nội bộ' });
    next();
  });
  app.use(cors(), express.json({ limit: '1mb' }));
  const admin = requireAdmin(o.adminToken);

  app.get('/info', (_q, r) => r.json({ org: o.org, x: o.share.x, k: o.share.k, n: o.share.n, requiresApproval: !!o.requiresApproval }));

  app.post('/admin/grants', admin, (req, res) => {
    const { name, attrs } = req.body ?? {};
    if (typeof name !== 'string' || !name.trim() || !Array.isArray(attrs) || !attrs.length || !attrs.every((a) => typeof a === 'string' && /^[A-Za-z0-9_.:-]+$/.test(a)))
      return void res.status(400).json({ error: 'name/attrs không hợp lệ' });
    const code = randomBytes(9).toString('base64url');
    S.grants[code] = { name: name.trim(), attrs: attrs.map((a: string) => `MED:${a}`) };
    store.log('admin', 'grant.create', `${name} [${attrs.join(',')}]`);
    res.json({ code });
  });

  /** Chứng chỉ registry gắn GID <-> khoá thiết bị + chứng minh đang giữ khoá riêng của thiết bị. Trả về thông báo lỗi hoặc null. */
  async function verifyDevice(gid: string, devicePub: string, cert: string, sig: string, popMsg: string): Promise<string | null> {
    try {
      if (!ed25519.verify(hexToBytes(String(cert)), gidMessage(String(gid), String(devicePub)), hexToBytes(o.registryPk))) return 'GID/khoá thiết bị không có chứng chỉ hợp lệ của registry';
    } catch { return 'GID/khoá thiết bị không có chứng chỉ hợp lệ của registry'; }
    try {
      const pub = await crypto.subtle.importKey('raw', hexToBytes(String(devicePub)) as BufferSource, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      if (!(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, hexToBytes(String(sig)) as BufferSource, new TextEncoder().encode(popMsg) as BufferSource))) throw new Error('sig');
    } catch { return 'thiết bị không chứng minh được quyền sở hữu khoá riêng'; }
    return null;
  }

  app.get('/open-info', (_q, r) => r.json({ open: !!S.open?.enabled }));

  // Đăng ký TỰ DO: không cần mã; chỉ nhận máy đã được registry cấp chứng chỉ. Bộ quyền do admin đặt (không do máy tự chọn).
  app.post('/claim-open', async (req, res) => {
    if (!S.open?.enabled) return void res.status(403).json({ error: 'đăng ký tự do đang tắt ở nút này' });
    const { gid, devicePub, cert, sig, name } = req.body ?? {};
    if (typeof name !== 'string' || !/^[\p{L}0-9 .,'_-]{1,60}$/u.test(name.trim())) return void res.status(400).json({ error: 'tên không hợp lệ' });
    const bad = await verifyDevice(gid, devicePub, cert, sig, `claim-open|${gid}`);
    if (bad) return void res.status(403).json({ error: bad });
    const previous = S.holders[gid];
    if (previous) {
      if (previous.disabled || previous.devicePub !== devicePub) return void res.status(403).json({ error: 'Thiết bị đã bị khóa hoặc không khớp' });
      return void res.json({ token: previous.token, deviceId: previous.deviceId, requiresApproval: !!o.requiresApproval, attrs: previous.attrs, indexKey: o.indexKey });
    }
    const attrs = S.open.attrs;
    S.holders[gid] = { gid, name: name.trim(), token: randomBytes(24).toString('base64url'), devicePub, deviceId: deviceIdOf(devicePub), attrs, disabled: false };
    store.log(name.trim(), 'claim-open', `gid=${String(gid).slice(0, 8)}… ${attrs.length} thuộc tính mặc định`);
    res.json({ token: S.holders[gid].token, deviceId: S.holders[gid].deviceId, requiresApproval: !!o.requiresApproval, attrs, indexKey: o.indexKey });
  });

  app.get('/admin/open-enrollment', admin, (_q, r) => r.json(S.open));
  app.post('/admin/open-enrollment', admin, async (req, res) => {
    const { enabled, attrs } = req.body ?? {};
    if (typeof enabled !== 'boolean' || !Array.isArray(attrs) || !attrs.every((a) => typeof a === 'string' && /^[A-Za-z0-9_.:-]{1,60}$/.test(a)))
      return void res.status(400).json({ error: 'enabled/attrs không hợp lệ' });
    S.open = { enabled, attrs: attrs.map((a: string) => `MED:${a}`) };
    store.save();
    store.log('admin', 'open-enrollment', `${enabled ? 'BẬT' : 'TẮT'} [${attrs.join(',')}]`);
    await alert('OPEN_ENROLLMENT', enabled ? 'WARN' : 'INFO', `${o.org}: đăng ký tự do ${enabled ? 'BẬT' : 'TẮT'} với ${attrs.length} thuộc tính mặc định`);
    res.json(S.open);
  });

  // Đổi mã một lần + GID có chứng chỉ của registry + chứng minh sở hữu khoá thiết bị (PoP).
  app.post('/claim', async (req, res) => {
    const { code, gid, devicePub, cert, sig } = req.body ?? {};
    const g = S.grants[String(code)];
    if (!g) return void res.status(404).json({ error: 'mã không hợp lệ hoặc đã dùng' });
    try {
      if (!ed25519.verify(hexToBytes(String(cert)), gidMessage(String(gid), String(devicePub)), hexToBytes(o.registryPk))) throw new Error('cert');
    } catch {
      return void res.status(403).json({ error: 'GID/khoá thiết bị không có chứng chỉ hợp lệ của registry' });
    }
    try {
      const pub = await crypto.subtle.importKey('raw', hexToBytes(String(devicePub)) as BufferSource, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      const okSig = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, hexToBytes(String(sig)) as BufferSource, new TextEncoder().encode(`claim|${code}|${gid}`) as BufferSource);
      if (!okSig) throw new Error('sig');
    } catch {
      return void res.status(403).json({ error: 'thiết bị không chứng minh được quyền sở hữu khoá riêng' });
    }
    if (S.holders[gid]) return void res.status(409).json({ error: 'GID này đã đăng ký ở nút này' });
    delete S.grants[code];
    S.holders[gid] = { gid, name: g.name, token: randomBytes(24).toString('base64url'), devicePub, deviceId: deviceIdOf(devicePub), attrs: g.attrs, disabled: false };
    store.log(g.name, 'claim', `gid=${String(gid).slice(0, 8)}…`);
    res.json({ token: S.holders[gid].token, deviceId: S.holders[gid].deviceId, requiresApproval: !!o.requiresApproval, attrs: g.attrs, indexKey: o.indexKey });
  });

  app.post('/partials', async (req, res) => {
    const h = holderOf(req);
    if (!h) return void res.status(401).json({ error: 'unauthorized' });
    const attrs = req.body?.attrs;
    if (!Array.isArray(attrs) || !attrs.length || attrs.length > 64 || !attrs.every((a) => typeof a === 'string')) return void res.status(400).json({ error: 'attrs sai' });
    if (o.requiresApproval) {
      const id = randomUUID();
      pending.set(id, { id, gid: h.gid, attrs, approved: false });
      store.log(h.name, 'partials.pending', `${attrs.length} thuộc tính, chờ duyệt trên điện thoại`);
      return void res.status(202).json({ pending: id });
    }
    const r = await issue(h, attrs);
    store.log(h.name, 'partials.issue', `${Object.keys(r.partials).length} cấp, ${Object.keys(r.denied).length} từ chối`);
    res.json(r);
  });

  app.get('/partials/:id', async (req, res) => {
    const h = holderOf(req);
    const p = pending.get(String(req.params.id));
    if (!h || !p || p.gid !== h.gid) return void res.status(404).json({ error: 'không có yêu cầu' });
    if (!p.approved) return void res.status(202).json({ pending: p.id });
    pending.delete(p.id);
    res.json(await issue(h, p.attrs));
  });

  // ---- Luồng nghiên cứu: cấp khoá theo VÉ ----
  // Máy khách đưa jti (vé một-lần do backend cấp sau khi qua ABAC + giờ làm việc) + chữ ký chứng minh sở hữu khoá thiết bị.
  // Nút gọi backend `redeem` (token dịch vụ); backend ĐÁNH GIÁ LẠI rồi trả {gid, thuộc tính được cấp}. Nút chỉ cấp đúng các thuộc tính
  // đó, gắn H(gid) của NGƯỜI (không phải thiết bị) => đổi máy vẫn cùng khoá; hai người khác GID không ghép được khoá.
  if (o.research) {
    const backend = o.research.backendBase;
    app.post('/v2/partials', async (req, res) => {
      const { jti, sig, attrs } = req.body ?? {};
      if (typeof jti !== 'string' || !/^[0-9a-f]{32}$/.test(jti) || typeof sig !== 'string' || !/^[0-9a-f]{128}$/.test(sig) || !Array.isArray(attrs) || !attrs.length
        || attrs.length > 64 || !attrs.every((a) => typeof a === 'string' && a.length < 200)) return void res.status(400).json({ error: 'jti/sig/attrs không hợp lệ' });
      let redeem: Response;
      try {
        redeem = await f(`${backend}/api/v2/internal/tickets/redeem`, { method: 'POST', headers: { 'content-type': 'application/json', ...backendAuth() }, body: JSON.stringify({ jti, org: o.org, sig }) });
      } catch { return void res.status(502).json({ error: 'BACKEND_UNREACHABLE' }); }
      const g = (await redeem.json().catch(() => ({}))) as { error?: string; gid?: string; userId?: string; devicePub?: string; attrs?: string[]; indexKey?: boolean };
      if (!redeem.ok || !g.gid) {
        store.log('ticket', 'v2.deny', `${g.error ?? `HTTP ${redeem.status}`} jti=${jti.slice(0, 8)}`);
        return void res.status(redeem.status === 423 ? 423 : 403).json({ error: g.error ?? 'DENIED' });
      }
      const dir = await epochs();
      const granted = new Set(g.attrs ?? []);

      // ---- NÚT ĐỘC LẬP (strictGrants): không tin backend về danh tính/thuộc tính ----
      let ledgerAttrs: Set<string> | null = null;
      if (o.strictGrants) {
        const gid = g.gid, devicePub = String(g.devicePub ?? '').toLowerCase(), now = new Date().toISOString();
        // (1) tự kiểm chữ ký của thiết bị trên vé: backend KHÔNG thể mạo danh nếu không có khoá riêng của thiết bị
        if (!(await verifyP256(devicePub, `medabe/ticket/v1|${jti}|${o.org}`, sig))) {
          store.log('ticket', 'v2.strict.deny', `POP_INVALID_AT_NODE gid=${gid.slice(0, 8)}… jti=${jti.slice(0, 8)}`);
          await alert('STRICT_POP_INVALID', 'CRITICAL', `${o.org}: backend xin khoá cho gid ${gid.slice(0, 8)}… nhưng chữ ký thiết bị KHÔNG khớp (nghi backend bị chiếm hoặc mạo danh)`, undefined, gid);
          return void res.status(403).json({ error: 'POP_INVALID_AT_NODE' });
        }
        // (2) vé dùng một lần ở nút này
        if (S.usedJti!.includes(jti)) {
          store.log('ticket', 'v2.strict.deny', `JTI_REPLAY jti=${jti.slice(0, 8)}`);
          await alert('STRICT_JTI_REPLAY', 'CRITICAL', `${o.org}: vé ${jti.slice(0, 8)}… bị đưa lại lần nữa (nghi phát lại)`, undefined, gid);
          return void res.status(403).json({ error: 'JTI_REPLAY' });
        }
        S.usedJti!.push(jti);
        if (S.usedJti!.length > 4000) S.usedJti!.splice(0, S.usedJti!.length - 4000);
        // (3) sổ cấp quyền riêng: người này, thiết bị này, các thuộc tính này đã được quản trị NÚT duyệt chưa?
        const wanted = [...new Set((attrs as string[]).flatMap((a) => { const k = isIssuable(a, dir); return k.ok && granted.has(k.base) ? [k.base] : []; }))];
        const entry = S.ledger![gid];
        const knownDevice = !!entry && entry.devices.includes(devicePub);
        const missing = wanted.filter((b) => !entry?.attrs.includes(b));
        if (!entry || !knownDevice || missing.length) {
          const id = createHash('sha256').update(`${gid}|${devicePub}`).digest('hex').slice(0, 16);
          const p = S.pending![id] ?? { id, gid, userId: g.userId, devicePub, attrs: [], why: [], firstAt: now, lastAt: now, count: 0 };
          const fresh = p.count === 0;
          p.count++; p.lastAt = now;
          for (const b of wanted) if (!p.attrs.includes(b)) p.attrs.push(b);
          const why = !entry ? 'NEW_IDENTITY' : !knownDevice ? 'NEW_DEVICE' : `ESCALATION:${missing.join('+')}`;
          if (!p.why.includes(why)) p.why.push(why);
          S.pending![id] = p;
          if (Object.keys(S.pending!).length > MAX_PENDING) delete S.pending![Object.values(S.pending!).sort((x, y) => x.lastAt.localeCompare(y.lastAt))[0].id];
          store.log('ticket', 'v2.strict.pending', `${why} gid=${gid.slice(0, 8)}… id=${id}`);
          if (fresh) await alert('NODE_APPROVAL_PENDING', 'WARN', `${o.org}: yêu cầu cấp khoá CHỜ QUẢN TRỊ NÚT DUYỆT (${why}, gid ${gid.slice(0, 8)}…, mã ${id})`, undefined, gid);
          if (!entry || !knownDevice) return void res.status(403).json({ error: 'NODE_APPROVAL_PENDING', pending: id });
        }
        ledgerAttrs = new Set(entry.attrs);
      }

      const partials: Record<string, Partial> = {};
      const denied: Record<string, string> = {};
      for (const a of attrs as string[]) {
        const ok = isIssuable(a, dir);
        if (!ok.ok) denied[a] = ok.reason;
        else if (!granted.has(ok.base)) denied[a] = 'vé không cho phép thuộc tính này';
        else if (ledgerAttrs && !ledgerAttrs.has(ok.base)) denied[a] = 'NODE_APPROVAL_PENDING: quản trị nút chưa duyệt thuộc tính này cho người này';
        else partials[a] = partialKey(o.share, g.gid, a);
      }
      store.log('ticket', 'v2.partials', `gid=${g.gid.slice(0, 8)}… ${Object.keys(partials).length} cấp, ${Object.keys(denied).length} từ chối`);
      res.json({ partials, denied, indexKey: g.indexKey ? o.indexKey : undefined });
    });

    // ---- Quản trị CỦA NÚT: duyệt người/thiết bị/thuộc tính mới (chỉ có nghĩa khi strictGrants). Xác minh người thật bằng kênh ngoài (danh sách nhân sự), KHÔNG dựa vào lời backend. ----
    const fp = (hex: string) => createHash('sha256').update(hex).digest('hex').slice(0, 16);
    const view = (p: PendingReq) => ({ id: p.id, gidRef: p.gid.slice(0, 16), userId: p.userId ?? null, deviceFp: fp(p.devicePub), attrs: p.attrs.map((a) => a.replace('MED:', '')), why: p.why, firstAt: p.firstAt, lastAt: p.lastAt, count: p.count });
    app.get('/admin/pending', admin, (_q, r) => r.json({ strict: !!o.strictGrants, pending: Object.values(S.pending!).sort((x, y) => y.lastAt.localeCompare(x.lastAt)).map(view) }));
    app.post('/admin/pending/:id/approve', admin, async (req, res) => {
      const p = S.pending![String(req.params.id)];
      if (!p) return void res.status(404).json({ error: 'không có yêu cầu' });
      const only = req.body?.attrs;
      const approve = Array.isArray(only) ? p.attrs.filter((a) => (only as unknown[]).includes(a) || (only as unknown[]).includes(a.replace('MED:', ''))) : p.attrs;
      const e = (S.ledger![p.gid] ??= { userId: p.userId, devices: [], attrs: [], approvedAt: new Date().toISOString(), approvedBy: 'admin' });
      if (!e.devices.includes(p.devicePub)) e.devices.push(p.devicePub);
      for (const a of approve) if (!e.attrs.includes(a)) e.attrs.push(a);
      e.approvedAt = new Date().toISOString();
      delete S.pending![p.id];
      store.save();
      store.log('admin', 'ledger.approve', `gid=${p.gid.slice(0, 8)}… thiết bị ${fp(p.devicePub)} +[${approve.map((a) => a.replace('MED:', '')).join(',')}]`);
      await alert('LEDGER_APPROVED', 'INFO', `${o.org}: quản trị nút duyệt gid ${p.gid.slice(0, 8)}… (${approve.length} thuộc tính, thiết bị ${fp(p.devicePub)})`);
      res.json({ ok: true, attrs: e.attrs.map((a) => a.replace('MED:', '')) });
    });
    app.post('/admin/pending/:id/deny', admin, async (req, res) => {
      const p = S.pending![String(req.params.id)];
      if (!p) return void res.status(404).json({ error: 'không có yêu cầu' });
      delete S.pending![p.id];
      store.save();
      store.log('admin', 'ledger.deny', `gid=${p.gid.slice(0, 8)}… ${p.why.join(',')}`);
      res.json({ ok: true });
    });
    app.get('/admin/ledger', admin, (_q, r) => r.json({ strict: !!o.strictGrants, ledger: Object.entries(S.ledger!).map(([gid, e]) => ({ gidRef: gid.slice(0, 16), userId: e.userId ?? null, devices: e.devices.map(fp), attrs: e.attrs.map((a) => a.replace('MED:', '')), approvedAt: e.approvedAt })) }));
    app.post('/admin/ledger/revoke', admin, async (req, res) => {
      const { gidRef, attr, deviceFp } = req.body ?? {};
      const hits = typeof gidRef === 'string' && gidRef.length >= 8 ? Object.keys(S.ledger!).filter((g) => g.startsWith(gidRef)) : [];
      if (hits.length !== 1) return void res.status(hits.length ? 409 : 404).json({ error: hits.length ? 'gidRef chưa đủ dài để xác định một người' : 'không có trong sổ' });
      const e = S.ledger![hits[0]];
      if (typeof attr === 'string') e.attrs = e.attrs.filter((a) => a !== attr && a !== `MED:${attr}`);
      else if (typeof deviceFp === 'string') e.devices = e.devices.filter((d) => fp(d) !== deviceFp);
      else delete S.ledger![hits[0]];
      store.save();
      store.log('admin', 'ledger.revoke', `gid=${hits[0].slice(0, 8)}… ${attr ?? deviceFp ?? 'TOÀN BỘ'}`);
      await alert('LEDGER_REVOKED', 'WARN', `${o.org}: quản trị nút thu hồi ${attr ?? deviceFp ?? 'toàn bộ quyền'} của gid ${hits[0].slice(0, 8)}…`);
      res.json({ ok: true });
    });
  }

  // App xác thực trên điện thoại: xem và duyệt yêu cầu.
  const approver: express.RequestHandler = (req, res, next) => {
    if (!o.approverToken || !safeEq(String(req.header('x-approver-token') ?? ''), o.approverToken)) return void res.status(401).json({ error: 'approver only' });
    next();
  };
  app.get('/approvals', approver, (_q, r) =>
    r.json([...pending.values()].filter((p) => !p.approved).map((p) => ({ id: p.id, who: S.holders[p.gid]?.name, attrs: p.attrs.map((a) => parseVersioned(a)?.base ?? a) }))));
  app.post('/approvals/:id', approver, (req, res) => {
    const p = pending.get(String(req.params.id));
    if (!p) return void res.status(404).json({ error: 'không có yêu cầu' });
    p.approved = true;
    store.log('approver', 'approve', `${S.holders[p.gid]?.name}`);
    res.json({ ok: true });
  });

  // Phá vỡ kính: bác sĩ tự kích hoạt cho 1 bệnh nhân. KHÔNG im lặng: mỗi nút đều ghi log + bắn cảnh báo.
  app.post('/breakglass', async (req, res) => {
    const h = holderOf(req);
    if (!h) return void res.status(401).json({ error: 'unauthorized' });
    const { patientIdx, reason } = req.body ?? {};
    if (!h.attrs.includes('MED:Role:BacSi')) return void res.status(403).json({ error: 'chỉ bác sĩ mới được phá-vỡ-kính' });
    if (typeof patientIdx !== 'string' || !/^[0-9a-f]{8,64}$/.test(patientIdx) || typeof reason !== 'string' || reason.trim().length < 10)
      return void res.status(400).json({ error: 'cần patientIdx hợp lệ và lý do tối thiểu 10 ký tự' });
    const until = Date.now() + BG_MS;
    const counter = (await epochs()).counters[`MED:BG:${patientIdx}`] ?? 0;
    S.breakGlass.push({ gid: h.gid, patientIdx, until, counter, reason: reason.trim() });
    store.save();
    // Gắn deviceGid của người kích hoạt: agent bảo vệ phía máy chủ dùng nó để phát hiện một thiết bị phá-vỡ-kính NHIỀU bệnh nhân khác nhau trong thời gian ngắn.
    await alert('BREAK_GLASS', 'CRITICAL', `${h.name} phá-vỡ-kính hồ sơ ${patientIdx.slice(0, 8)}… đến ${new Date(until).toISOString()}: ${reason.trim()}`, patientIdx, h.gid);
    res.json({ until });
  });

  app.get('/admin/holders', admin, (_q, r) => r.json(Object.values(S.holders).map(({ token: _t, devicePub: _d, ...h }) => h)));
  app.post('/admin/revoke', admin, async (req, res) => {
    const { gid, attr } = req.body ?? {};
    const h = S.holders[String(gid)];
    if (!h || !h.attrs.includes(attr)) return void res.status(404).json({ error: 'holder/attr không tồn tại' });
    h.attrs = h.attrs.filter((a) => a !== attr);
    store.log('admin', 'attr.revoke', `${h.name} -${attr}`);
    await alert('ATTR_REVOKED', 'WARN', `${o.org} thu hồi ${attr} của ${h.name}`);
    res.json({ ok: true, note: 'Quản trị cần tăng bộ đếm epoch của thuộc tính này ở máy chủ lưu trữ để khoá cũ không mở được dữ liệu bọc lại.' });
  });
  app.post('/admin/holders/:gid/disable', admin, async (req, res) => {
    const h = S.holders[String(req.params.gid)];
    if (!h) return void res.status(404).json({ error: 'không có holder' });
    h.disabled = true;
    store.log('admin', 'holder.disable', h.name);
    await alert('HOLDER_DISABLED', 'WARN', `${o.org} khoá người dùng ${h.name} (mất máy/nghỉ việc)`);
    res.json({ ok: true });
  });
  app.get('/admin/audit', admin, (_q, r) => r.json({ chain: store.verifyAudit(), records: S.audit }));

  return { app, store };
}
