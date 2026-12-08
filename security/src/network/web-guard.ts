// AGENT CHỐNG TẤN CÔNG WEB cho tầng GIAO DIỆN (máy chủ tệp tĩnh bằng Node, không đi qua Spring). Cùng bộ luật và cùng cách xử lý với
// WebGuardService.java: chặn yêu cầu độc hại, khoá IP tạm thời tăng dần, rồi BÁO VỀ máy chủ Spring (nơi gửi cảnh báo khẩn và khoá IP đó ở cả API).
import rulesDoc from '../../storage/src/main/resources/web-guard-rules.json' with { type: 'json' };

const MAX_SCAN = 4096;
const MAX_TRACKED = 20_000;

interface Rule { id: string; name: string; high: boolean; where: Set<string>; patterns: RegExp[] }
const RULES: Rule[] = rulesDoc.luat.map((r) => ({ id: r.id, name: r.ten, high: r.muc === 'CAO', where: new Set(r.noi), patterns: r.mau.map((p) => new RegExp(p, 'i')) }));
const BAD_METHODS = new Set(rulesDoc.phuongThucCam);

const cut = (s: string) => (s.length > MAX_SCAN ? s.slice(0, MAX_SCAN) : s);
/** Giải mã %xx tối đa 2 lần, KHÔNG ném lỗi với chuỗi hỏng (khác decodeURIComponent). */
export function decodeLoose(s: string): string {
  let v = cut(s);
  for (let i = 0; i < 2 && /[%+]/.test(v); i++) v = v.replace(/\+/g, ' ').replace(/(?:%[0-9a-f]{2})+/gi, (m) => Buffer.from(m.replace(/%/g, ''), 'hex').toString('utf8'));
  return v;
}

export interface Probe { method: string; url: string; headers: Record<string, string | string[] | undefined> }

export function matchAttack(p: Probe): { id: string; name: string; high: boolean } | null {
  if (BAD_METHODS.has(p.method.toUpperCase())) return { id: 'PHUONG_THUC_CAM', name: 'Phương thức HTTP không dùng trong hệ thống', high: true };
  const q = p.url.indexOf('?');
  const path = decodeLoose(q < 0 ? p.url : p.url.slice(0, q));
  const url = q < 0 ? path : `${path}?${decodeLoose(p.url.slice(q + 1))}`;
  const ua = decodeLoose(String(p.headers['user-agent'] ?? ''));
  const headers = Object.entries(p.headers)
    .filter(([k]) => k !== 'authorization' && !(k.startsWith('x-') && k.includes('token')))     // không đưa bí mật vào bộ so khớp
    .flatMap(([, v]) => (v === undefined ? [] : Array.isArray(v) ? v : [v])).slice(0, 60).map(cut);
  for (const r of RULES) {
    for (const re of r.patterns) {
      if ((r.where.has('url') && (re.test(url) || re.test(cut(p.url)))) || (r.where.has('duongdan') && re.test(path)) || (r.where.has('useragent') && re.test(ua)) || (r.where.has('header') && headers.some((h) => re.test(h))))
        return r;
    }
  }
  return null;
}

export interface GuardEvent { type: 'WEB_ATTACK' | 'WEB_IP_BLOCKED'; severity: 'CRITICAL' | 'WARN'; subject: string; detail: string }
export interface WebGuardOptions {
  mode?: 'block' | 'monitor' | 'off';
  allow?: string[];
  banLoopback?: boolean;
  banMinutes?: number;
  notFound?: { threshold: number; windowMs: number };
  flood?: { threshold: number; windowMs: number };
  /** Trả về true khi máy chủ Spring đã nhận. */
  report?: (e: GuardEvent) => Promise<boolean> | void;
  now?: () => number;
}
export interface Refusal { code: 'IP_BLOCKED' | 'REQUEST_BLOCKED'; retryAfterSeconds: number }
/** Trạng thái của agent trên Spring: paused = dừng khẩn cấp hoặc agent canh gác web bị tắt. */
export interface ServerGuardState { paused: boolean; bans: { ip: string; until: string }[] }

interface Ban { until: number; since: number; reported: boolean }

export type WebGuard = ReturnType<typeof createWebGuard>;

export function createWebGuard(o: WebGuardOptions = {}) {
  const configured = o.mode ?? 'block';
  let paused = false;
  const effective = () => (configured === 'block' && paused ? 'monitor' : configured);
  const now = o.now ?? Date.now;
  const banMinutes = o.banMinutes ?? 15;
  const notFound = o.notFound ?? { threshold: 30, windowMs: 60_000 };
  const flood = o.flood ?? { threshold: 600, windowMs: 10_000 };
  const allow = new Set(o.allow ?? []);
  const bans = new Map<string, Ban>();
  const banCount = new Map<string, number>();
  const windows = new Map<string, number[]>();
  const lastEvent = new Map<string, number>();

  const clean = (ip: string) => ip.replace(/^::ffff:/, '');
  const bannable = (ip: string) => !allow.has(ip) && (o.banLoopback === true || !(ip === '::1' || ip.startsWith('127.')));
  const hits = (key: string, windowMs: number) => {
    if (windows.size >= MAX_TRACKED) windows.clear();
    const t = now();
    const q = (windows.get(key) ?? []).filter((x) => x >= t - windowMs).slice(-5000);
    q.push(t);
    windows.set(key, q);
    return q.length;
  };
  const blockedSeconds = (ip: string) => {
    const b = bans.get(clean(ip));
    if (!b) return 0;
    const left = Math.ceil((b.until - now()) / 1000);
    if (left <= 0) { bans.delete(clean(ip)); return 0; }
    return left;
  };
  const emit = (e: GuardEvent, onSent?: () => void) => { void Promise.resolve(o.report?.(e)).then((ok) => { if (ok) onSent?.(); }).catch(() => undefined); };

  function ban(ip: string, rule: string) {
    if (paused || blockedSeconds(ip) > 0 || bans.size >= MAX_TRACKED) return;
    const times = (banCount.get(ip) ?? 0) + 1;
    banCount.set(ip, times);
    const minutes = times === 1 ? banMinutes : times === 2 ? banMinutes * 4 : 24 * 60;
    const b: Ban = { since: now(), until: now() + minutes * 60_000, reported: false };
    bans.set(ip, b);
    emit({ type: 'WEB_IP_BLOCKED', severity: 'CRITICAL', subject: ip, detail: `Khoá ${ip} trong ${minutes} phút (lần ${times}), quy tắc ${rule} (giao diện web)` }, () => { b.reported = true; });
  }
  function attack(ip: string, rule: string, severity: 'CRITICAL' | 'WARN', why: string) {
    if (lastEvent.size >= MAX_TRACKED) lastEvent.clear();
    const last = lastEvent.get(`${ip}|${rule}`);
    if (last !== undefined && now() - last < 60_000) return;      // tối đa 1 sự kiện/phút cho mỗi IP + quy tắc
    lastEvent.set(`${ip}|${rule}`, now());
    emit({ type: 'WEB_ATTACK', severity, subject: ip, detail: `ip=${ip} quy-tac=${rule} (giao diện web) | ${why}` });
  }

  return {
    blockedSeconds,
    /** null = cho đi tiếp. */
    check(rawIp: string, p: Probe): Refusal | null {
      const mode = effective();
      if (mode === 'off') return null;
      const ip = clean(rawIp);
      const blocking = mode === 'block';
      if (blocking) { const wait = blockedSeconds(ip); if (wait > 0) return { code: 'IP_BLOCKED', retryAfterSeconds: wait }; }
      const hit = matchAttack(p);
      if (hit) {
        if (blocking && bannable(ip) && (hit.high || hits(`strike|${ip}`, 600_000) >= 3)) ban(ip, hit.id);
        // eslint-disable-next-line no-control-regex
        attack(ip, hit.id, hit.high ? 'CRITICAL' : 'WARN', `${hit.name} | ${`${p.method} ${p.url}`.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 200)}`);
        return blocking ? { code: 'REQUEST_BLOCKED', retryAfterSeconds: blockedSeconds(ip) } : null;
      }
      if (bannable(ip) && hits(`req|${ip}`, flood.windowMs) > flood.threshold) {
        if (blocking) ban(ip, 'FLOOD');
        attack(ip, 'FLOOD', 'CRITICAL', `Gửi quá nhanh: hơn ${flood.threshold} yêu cầu trong ${flood.windowMs / 1000} giây`);
        return blocking ? { code: 'IP_BLOCKED', retryAfterSeconds: blockedSeconds(ip) } : null;
      }
      return null;
    },
    /** Gọi khi phản hồi 404: nhiều đường dẫn không tồn tại liên tiếp = đang quét. */
    observeNotFound(rawIp: string) {
      const ip = clean(rawIp);
      const mode = effective();
      if (mode === 'off' || !bannable(ip) || hits(`nf|${ip}`, notFound.windowMs) < notFound.threshold) return;
      if (mode === 'block') ban(ip, 'QUET_DUONG_DAN');
      attack(ip, 'QUET_DUONG_DAN', 'CRITICAL', `${notFound.threshold} đường dẫn không tồn tại trong ${notFound.windowMs / 1000} giây`);
    },
    /**
     * Đồng bộ với Spring (nơi giữ quyết định): dừng khẩn cấp → chỉ ghi nhận và gỡ hết; địa chỉ Spring đang khoá (kể cả khoá 7 ngày đã duyệt)
     * cũng bị khoá ở tầng này; Quản trị "Mở khoá" thì tầng này cũng mở. `serverState` ném lỗi (Spring không trả lời) thì giữ nguyên.
     */
    async sync(serverState: () => Promise<ServerGuardState>) {
      const state = await serverState();
      paused = state.paused;
      if (paused) { bans.clear(); banCount.clear(); return; }
      const active = new Set(state.bans.map((b) => b.ip));
      const candidates = [...bans].filter(([ip, b]) => b.reported && blockedSeconds(ip) > 0 && now() - b.since > 5000);
      for (const b of state.bans) {
        const until = Date.parse(b.until);
        const local = bans.get(b.ip);
        if (until > now() && bannable(b.ip) && bans.size < MAX_TRACKED && (!local || local.until < until)) bans.set(b.ip, { since: local?.since ?? now(), until, reported: true });
      }
      for (const [ip, b] of candidates) {
        if (active.has(ip) || bans.get(ip) !== b) continue;
        bans.delete(ip); banCount.delete(ip);
        for (const k of [...windows.keys()]) if (k.endsWith(`|${ip}`)) windows.delete(k);
      }
    },
  };
}

/** Báo sự kiện về Spring bằng token dịch vụ (chỉ token này mới đặt được nguồn "web:…"), và hỏi danh sách IP đang bị khoá bằng token quản trị. */
export function springLink(fetchFn: typeof fetch, baseUrl: string, serviceToken: string, adminToken: string) {
  return {
    report: async (e: GuardEvent) => {
      const r = await fetchFn(`${baseUrl}/api/events`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-service-token': serviceToken }, body: JSON.stringify({ source: 'web:giao-dien', ...e }) });
      return r.ok;
    },
    state: async (): Promise<ServerGuardState> => {
      const r = await fetchFn(`${baseUrl}/api/admin/guard`, { headers: { 'x-admin-token': adminToken } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = (await r.json()) as { paused?: boolean; bans: { ip: string; until: string }[] };
      return { paused: j.paused === true, bans: j.bans };
    },
  };
}
