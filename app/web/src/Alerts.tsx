import { useEffect, useRef, useState } from 'react';

// CẢNH BÁO TẤN CÔNG cho quản trị: máy chủ đã ghi sẵn mọi dấu hiệu (đăng nhập sai, khoá tài khoản, bị từ chối quyền, MFA sai, đọc dồn dập, tráo chính sách…)
// vào NHẬT KÝ CÓ CHUỖI BĂM; màn này đọc nhật ký đó, phân loại, đếm và kết luận "bình thường / cần chú ý / nghi bị tấn công".
// Đây là phần cảnh báo TRÊN MÀN HÌNH. Khi không ai mở trang, máy chủ (agent web, mức CRITICAL) tự báo qua cửa sổ Windows / Telegram / webhook; chưa có email/SMS.
export interface AuditRow { seq?: number; ts: string; actor: string; action: string; detail: string }
export type Level = 'high' | 'warn' | 'info';
export type Group = 'login' | 'access' | 'abuse' | 'tamper' | 'admin';
export interface Alert { key: string; ts: string; t: number; level: Level; group: Group; kind: string; title: string; detail: string; who: string }
export interface Summary {
  level: 'ok' | 'warn' | 'high'; headline: string; reasons: string[];
  counts: { fail: number; lock: number; deny: number; abuse: number; tamper: number };
  alerts: Alert[];
}

type Def = [Level, Group, string];
/** Lý do từ chối của máy chủ (ghi trong chi tiết "deny action=… reason=…"). */
const REASONS: Record<string, Def> = {
  MFA_REQUIRED: ['warn', 'access', 'Dùng chức năng nhạy cảm khi chưa nhập mã MFA'],
  DENY_REMOTE_ACCESS: ['warn', 'access', 'Truy cập từ ngoài mạng nội bộ bị chặn'],
  DENY_OUTSIDE_BUSINESS_HOURS: ['info', 'access', 'Thao tác ngoài giờ làm việc bị chặn'],
  DENY_NO_ENTITLED_ATTRIBUTES: ['warn', 'access', 'Tài khoản không còn thuộc tính nào (bị hạn chế) vẫn xin khoá giải mã'],
  POLICY_STRUCTURE_CHANGED: ['high', 'tamper', 'Có người thử ĐỔI CHÍNH SÁCH của cả lô hồ sơ (đã bị chặn)'],
  POLICY_MISMATCH: ['high', 'tamper', 'Gửi chính sách không khớp bản chuẩn (đã bị chặn)'],
  EPOCH_STALE: ['warn', 'tamper', 'Dùng khoá/phiên bản thuộc tính đã lỗi thời (có thể là khoá cũ bị dùng lại)'],
};
const ACTIONS: Record<string, Def> = {
  'v2.login.fail': ['warn', 'login', 'Đăng nhập sai'],
  'v2.login.lock': ['high', 'login', 'Tài khoản bị khoá tạm do nhập sai quá nhiều lần'],
  'v2.login.deny': ['warn', 'login', 'Đăng nhập bị từ chối'],
  'v2.mfa.verify.deny': ['warn', 'login', 'Nhập sai mã MFA'],
  'v2.device.enroll.deny': ['warn', 'login', 'Đăng ký máy mới bị từ chối'],
  'v2.user.password-change.deny': ['warn', 'login', 'Đổi mật khẩu bị từ chối'],
  'v2.key.redeem.deny': ['warn', 'access', 'Xin khoá giải mã bị từ chối'],
  'v2.password-request.deny': ['warn', 'abuse', 'Yêu cầu cấp lại mật khẩu bị từ chối'],
  'v2.password-request.flood': ['high', 'abuse', 'Bị gửi yêu cầu cấp lại mật khẩu dồn dập (nghi dò tài khoản)'],
  'v2.giamsat.anomaly': ['high', 'abuse', 'Giám sát đọc dồn dập (nghi lạm dụng quyền đọc tất cả)'],
  'v2.risk.signal': ['warn', 'abuse', 'Có tín hiệu rủi ro được ghi cho một tài khoản'],
  'v2.evidence.pdp-defect': ['high', 'tamper', 'Máy chủ phát hiện lỗi kiểm quyền (pdp-defect)'],
  'v2.account.restrict': ['warn', 'admin', 'Một tài khoản bị hạn chế (nghi bị chiếm)'],
  'v2.account.restore.deny': ['warn', 'admin', 'Khôi phục tài khoản bị từ chối'],
  'v2.privileged.approve.deny': ['warn', 'admin', 'Duyệt tài khoản đặc quyền bị từ chối'],
  'v2.remote.set': ['warn', 'admin', 'Bật/tắt truy cập từ xa (Internet)'],
  'v2.mfa.reset': ['warn', 'admin', 'Đặt lại MFA của một tài khoản'],
  'v2.user.password-reset': ['info', 'admin', 'Cấp lại mật khẩu tạm'],
  'v2.user.create': ['info', 'admin', 'Tạo tài khoản mới'],
  'v2.device.revoke': ['info', 'admin', 'Thu hồi một máy'],
  'v2.schedule.update': ['info', 'admin', 'Đổi lịch giờ làm việc'],
  'v2.header.restore': ['info', 'admin', 'Quản trị khôi phục header khoá'],
  'v2.record.restore': ['info', 'admin', 'Quản trị khôi phục bản ghi'],
  'v2.web.block': ['high', 'abuse', 'Agent đã KHOÁ một địa chỉ đang tấn công web'],
  'v2.web.attack.high': ['high', 'abuse', 'Phát hiện tấn công web nguy hiểm'],
  'v2.web.attack': ['warn', 'abuse', 'Phát hiện yêu cầu nghi tấn công web'],
  'v2.agent.approve': ['info', 'admin', 'Quản trị duyệt một đề xuất của agent'],
  'v2.agent.reject': ['info', 'admin', 'Quản trị từ chối đề xuất của agent'],
  'v2.agent.stop': ['warn', 'admin', 'Dừng khẩn cấp hoặc cho agent chạy lại'],
  'v2.agent.toggle': ['warn', 'admin', 'Bật hoặc tắt một agent'],
  'v2.agent.incident.close': ['info', 'admin', 'Quản trị đóng một sự cố'],
  'web-guard.unblock': ['info', 'admin', 'Quản trị mở khoá một địa chỉ'],
};

const ip = (d: string) => /ip=([0-9a-fA-F:.]+)/.exec(d)?.[1];

/** Nhật ký → danh sách sự kiện bảo mật đã dịch ra tiếng Việt (mới nhất trước). `names`: userId → tên đăng nhập. */
export function classify(rows: AuditRow[], names: Map<string, string>): Alert[] {
  const out: Alert[] = [];
  for (const r of rows) {
    let def: Def | undefined; let detail = r.detail ?? '';
    if (r.action === 'v2.decision') {
      const reason = /reason=([A-Z_]+)/.exec(detail)?.[1] ?? '';
      const act = /action=([\w.\-]+)/.exec(detail)?.[1] ?? '';
      def = REASONS[reason] ?? ['warn', 'access', `Truy cập bị từ chối (${reason || 'không rõ lý do'})`];
      detail = `chức năng: ${act || '?'}${/zone=(\w+)/.test(detail) ? ' · vùng mạng: ' + /zone=(\w+)/.exec(detail)![1] : ''}`;
    } else def = ACTIONS[r.action];
    if (!def) continue;
    const t = Date.parse(r.ts);
    const where = ip(r.detail ?? '');
    out.push({
      key: `${r.seq ?? r.ts}|${r.action}`, ts: r.ts, t: Number.isFinite(t) ? t : 0, level: def[0], group: def[1], kind: r.action, title: def[2],
      detail: (where ? `IP ${where} · ` : '') + detail.replace(/\s*ip=\S+/g, '').replace(/\s*zone=\S+/g, '').slice(0, 160),
      who: r.actor === 'anonymous' ? 'ẩn danh' : names.get(r.actor) ?? r.actor.slice(0, 10),
    });
  }
  return out.sort((a, b) => b.t - a.t);
}

const H = 3_600_000;
/** Kết luận trạng thái. ĐỎ: nhật ký bị sửa, hoặc có việc mức CAO trong 1 giờ, hoặc ≥10 lần đăng nhập sai/10 phút. VÀNG: có việc mức cao trong 24 giờ, hoặc ≥3 cảnh báo/giờ, hoặc ≥3 đăng nhập sai/giờ. */
export function summarize(alerts: Alert[], chainOk: boolean | null, now = Date.now()): Summary {
  const inW = (a: Alert, ms: number) => now - a.t <= ms;
  const high1 = alerts.filter((a) => a.level === 'high' && inW(a, H));
  const high24 = alerts.filter((a) => a.level === 'high' && inW(a, 24 * H));
  const warn1 = alerts.filter((a) => a.level === 'warn' && inW(a, H));
  const fail10 = alerts.filter((a) => a.kind === 'v2.login.fail' && inW(a, 600_000));
  const fail1 = alerts.filter((a) => a.kind === 'v2.login.fail' && inW(a, H));
  const d24 = alerts.filter((a) => inW(a, 24 * H));
  const counts = {
    fail: d24.filter((a) => a.kind === 'v2.login.fail').length,
    lock: d24.filter((a) => a.kind === 'v2.login.lock').length,
    deny: d24.filter((a) => a.group === 'access' || /\.deny$/.test(a.kind)).length,
    abuse: d24.filter((a) => a.group === 'abuse').length,
    tamper: d24.filter((a) => a.group === 'tamper').length,
  };
  const reasons: string[] = [];
  let level = 'ok' as Summary['level'];
  const up = (l: Summary['level']) => { if (l === 'high' || (l === 'warn' && level === 'ok')) level = l; };
  if (chainOk === false) { up('high'); reasons.push('Chuỗi băm nhật ký BỊ SỬA: có người can thiệp vào nhật ký.'); }
  if (high1.length) { up('high'); reasons.push(`${high1.length} sự kiện mức CAO trong 1 giờ qua (vd: ${[...new Set(high1.map((a) => a.title))].slice(0, 2).join('; ')}).`); }
  if (fail10.length >= 10) { up('high'); reasons.push(`${fail10.length} lần đăng nhập sai trong 10 phút (nghi dò mật khẩu).`); }
  if (high24.length && !high1.length) { up('warn'); reasons.push(`${high24.length} sự kiện mức cao trong 24 giờ qua (không còn diễn ra trong 1 giờ gần đây).`); }
  if (warn1.length >= 3) { up('warn'); reasons.push(`${warn1.length} cảnh báo trong 1 giờ qua.`); }
  if (fail1.length >= 3 && fail10.length < 10) { up('warn'); reasons.push(`${fail1.length} lần đăng nhập sai trong 1 giờ qua.`); }
  const headline = level === 'high' ? 'NGHI BỊ TẤN CÔNG — cần xem ngay' : level === 'warn' ? 'Cần chú ý — có dấu hiệu bất thường' : 'Bình thường — chưa thấy dấu hiệu tấn công';
  if (level === 'ok') reasons.push('Không có sự kiện mức cao; số lần sai/từ chối ở mức thấp. Nhật ký toàn vẹn.');
  return { level, headline, reasons, counts, alerts };
}

const ICON = { ok: '🟢', warn: '🟡', high: '🔴' } as const;
const LEVEL_LABEL: Record<Level, string> = { high: 'CAO', warn: 'Chú ý', info: 'Thông tin' };
const fmt = (iso: string) => new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });

/** Dải trạng thái nhỏ hiện ở đầu trang quản trị (bấm để mở tab Cảnh báo). */
export function StatusPill({ s, onOpen }: { s: Summary; onOpen: () => void }) {
  return <button type="button" className={`adm-pill adm-${s.level}`} onClick={onOpen} title={s.reasons.join('\n')}>{ICON[s.level]} {s.headline}</button>;
}

/**
 * Theo dõi cảnh báo MỚI mức cao khi trang đang mở: đổi tiêu đề thẻ + thông báo của trình duyệt (nếu đã cho phép).
 * Lần tải đầu chỉ đánh dấu "đã thấy", chỉ sự kiện xuất hiện SAU đó mới tính là mới.
 */
export function useNewHighAlert(alerts: Alert[], ready: boolean): { fresh: Alert | null; clear: () => void } {
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Alert | null>(null);
  useEffect(() => {
    if (!ready) return;
    if (!seen.current) { seen.current = new Set(alerts.map((a) => a.key)); return; }
    const novel = alerts.filter((a) => !seen.current!.has(a.key));
    novel.forEach((a) => seen.current!.add(a.key));
    const hi = novel.find((a) => a.level === 'high');
    if (hi) {
      setFresh(hi);
      document.title = '🔴 Cảnh báo — ' + hi.title;
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification('MedABE — cảnh báo mức CAO', { body: `${hi.title}\n${hi.who} · ${fmt(hi.ts)}` });
    }
  }, [alerts, ready]);
  return { fresh, clear: () => { setFresh(null); document.title = document.title.replace(/^🔴 Cảnh báo — .*/, 'MedABE'); } };
}

/** Tab "Cảnh báo": kết luận, bộ đếm 24 giờ, danh sách sự kiện, cách hệ thống nhận biết tấn công. */
export function AlertsPanel({ s, chainOk, onRefresh }: { s: Summary; chainOk: boolean | null; onRefresh: () => void }) {
  const [filter, setFilter] = useState<'risk' | 'high' | 'all'>('risk');
  const [perm, setPerm] = useState(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
  const list = s.alerts.filter((a) => filter === 'all' ? true : filter === 'high' ? a.level === 'high' : a.level !== 'info').slice(0, 120);
  const card = (n: number, label: string, hint: string, hot = false) => <div className={`adm-card${hot && n > 0 ? ' hot' : ''}`} title={hint}><b>{n}</b><span>{label}</span></div>;
  return (
    <>
      <section className={`adm-status adm-${s.level}`} aria-label="Trạng thái bảo mật">
        <div className="adm-status-head"><span className="adm-status-ico">{ICON[s.level]}</span><div><h2>{s.headline}</h2>
          <small>Dựa trên nhật ký 24 giờ qua · nhật ký {chainOk === null ? '…' : chainOk ? <span className="ok">toàn vẹn ✓</span> : <span className="bad">BỊ SỬA ✗</span>}</small></div>
          <button type="button" className="mini2" onClick={onRefresh}>⟳ Cập nhật</button></div>
        <ul>{s.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
      </section>

      <div className="adm-cards">
        {card(s.counts.fail, 'đăng nhập sai', 'Số lần nhập sai mật khẩu / tài khoản không tồn tại (24 giờ)')}
        {card(s.counts.lock, 'tài khoản bị khoá tạm', 'Khoá do sai quá nhiều lần (24 giờ)', true)}
        {card(s.counts.deny, 'lần bị từ chối quyền', 'MFA thiếu/sai, ngoài giờ, ngoài mạng, không đủ thuộc tính… (24 giờ)')}
        {card(s.counts.abuse, 'dấu hiệu lạm dụng', 'Tấn công web, đọc dồn dập, yêu cầu mật khẩu dồn dập, tín hiệu rủi ro (24 giờ)', true)}
        {card(s.counts.tamper, 'dấu hiệu can thiệp', 'Đổi chính sách, lỗi kiểm quyền, khoá lỗi thời (24 giờ)', true)}
      </div>

      <section>
        <div className="adm-row">
          <h2 style={{ margin: 0 }}>Sự kiện bảo mật gần đây</h2>
          <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} style={{ width: 'auto', margin: 0 }} aria-label="Lọc sự kiện">
            <option value="risk">Cảnh báo + mức cao</option><option value="high">Chỉ mức cao</option><option value="all">Cả thao tác quản trị (thông tin)</option>
          </select>
        </div>
        {list.length === 0 ? <p className="muted">Không có sự kiện nào ở mức này.</p> : (
          <table className="grid small"><thead><tr><th>Thời điểm</th><th>Mức</th><th>Sự kiện</th><th>Tài khoản</th><th>Chi tiết</th></tr></thead>
            <tbody>{list.map((a) => <tr key={a.key} style={{ cursor: 'default' }}><td>{fmt(a.ts)}</td><td><span className={`adm-lv adm-lv-${a.level}`}>{LEVEL_LABEL[a.level]}</span></td><td style={{ whiteSpace: 'normal' }}>{a.title}</td><td>{a.who}</td><td style={{ whiteSpace: 'normal', color: '#5d6b79' }}>{a.detail}</td></tr>)}</tbody></table>)}
      </section>

      <section>
        <h2>Hệ thống nhận biết tấn công bằng cách nào? Có báo cho bạn không?</h2>
        <ul style={{ margin: '0 0 8px 18px', padding: 0, lineHeight: 1.6 }}>
          <li><b>Mọi dấu hiệu đều được ghi</b> vào nhật ký có chuỗi băm (sửa/xoá một dòng là chuỗi lệch → màn này báo ĐỎ): đăng nhập sai, khoá tạm, bị từ chối quyền, MFA sai, đọc dồn dập, yêu cầu mật khẩu dồn dập, đổi chính sách của cả lô hồ sơ, tấn công web (chèn SQL, XSS, dò tệp…), thao tác nhạy cảm của quản trị.</li>
          <li><b>Tự chặn</b>: agent web chặn yêu cầu tấn công và khoá địa chỉ nguồn (tab <b>Bảo vệ web</b>); sai mật khẩu quá nhiều lần thì khoá tạm; Giám sát phải có MFA và nêu lý do; đọc dồn dập bị ghi cảnh báo; máy chủ từ chối chính sách lạ và khoá lỗi thời.</li>
          <li><b>Báo cho bạn</b>: bằng dải trạng thái đỏ/vàng/xanh ở đầu trang này (tự cập nhật mỗi 20 giây) và <b>thông báo của trình duyệt</b> khi có cảnh báo mức CAO mới.</li>
          <li><b>Khi không ai mở trang này</b>: sự cố tấn công web được máy chủ tự báo qua cửa sổ trên máy chủ, và Telegram (tới điện thoại) hoặc webhook nếu đã cấu hình — xem tab <b>Bảo vệ web</b>. <b>Chưa có</b> email/SMS.</li>
        </ul>
        {perm === 'default' && <button type="button" onClick={() => void Notification.requestPermission().then((p) => setPerm(p))}>🔔 Bật thông báo trình duyệt cho cảnh báo mức CAO</button>}
        {perm === 'granted' && <p className="okbar" style={{ margin: 0 }}>🔔 Thông báo trình duyệt đã bật trên máy này.</p>}
        {perm === 'denied' && <p className="muted">Thông báo trình duyệt đang bị chặn trên máy này (đổi ở cài đặt trình duyệt).</p>}
      </section>
    </>
  );
}
