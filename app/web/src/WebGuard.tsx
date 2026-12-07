import { useCallback, useEffect, useState } from 'react';
import { session } from './session.js';
import { log, run } from './ui.js';

// BẢO VỆ WEB: trạng thái agent chống tấn công của máy chủ (phát hiện → chặn → khoá IP → báo khẩn). Chỉ Quản trị; quyền thật do máy chủ kiểm.
interface Ban { ip: string; rule: string; since: string; until: string; times: number }
interface Seen { ts: string; ip: string; rule: string; request: string; action: string }
interface Status { mode: 'block' | 'monitor' | 'off'; blockedRequests: number; bans: Ban[]; byRule: Record<string, number>; recent: Seen[]; channels: { popup: boolean; telegram: boolean; webhook: boolean } }

const RULE: Record<string, string> = {
  SQLI: 'Chèn SQL', SQLI_NGHI_NGO: 'Nghi chèn SQL', XSS: 'Chèn script (XSS)', DUYET_THU_MUC: 'Đọc tệp ngoài thư mục', CHEN_LENH: 'Chèn lệnh hệ điều hành', LOG4SHELL: 'Log4Shell',
  SPRING4SHELL: 'Khai thác Spring', DO_TIM: 'Dò tệp/trang nhạy cảm', CONG_CU_QUET: 'Công cụ quét tự động', PHUONG_THUC_CAM: 'Phương thức HTTP lạ', FLOOD: 'Gửi dồn dập',
  DO_MAT_KHAU: 'Dò mật khẩu', BI_TU_CHOI_DON_DAP: 'Bị từ chối dồn dập', QUET_DUONG_DAN: 'Quét đường dẫn', 'BAO_TU_GIAO-DIEN': 'Phát hiện ở giao diện web',
};
const rule = (r: string) => RULE[r] ?? r;
const fmt = (iso: string) => new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
const MODE = { block: 'Đang BẬT: phát hiện, chặn và khoá địa chỉ tấn công', monitor: 'CHỈ GHI NHẬN: phát hiện và báo, KHÔNG chặn', off: 'ĐANG TẮT' };

export function WebGuard() {
  const c = session.client!;
  const [st, setSt] = useState<Status | null>(null);
  const [test, setTest] = useState<{ kenh: string; ok: boolean; loi?: string }[] | null>(null);

  const load = useCallback(async () => { setSt(await c.api<Status>('GET', '/api/v2/admin/guard')); }, [c]);
  useEffect(() => {
    void run('Tải trạng thái bảo vệ web', load);
    const t = setInterval(() => { void load().catch(() => undefined); }, 10_000);
    return () => clearInterval(t);
  }, [load]);

  const unblock = (ip: string) => {
    if (!window.confirm(`Mở khoá ${ip}?\n\nChỉ mở khi bạn biết đây là máy của người trong đơn vị bị chặn nhầm. Việc này được ghi nhật ký.`)) return;
    void run('Mở khoá địa chỉ', async () => { await c.api('POST', '/api/v2/admin/guard/unblock', { ip }); log('Đã mở khoá ' + ip, 'ok'); await load(); });
  };
  const sendTest = () => run('Gửi cảnh báo thử', async () => { setTest((await c.api<{ ketQua: { kenh: string; ok: boolean; loi?: string }[] }>('POST', '/api/v2/admin/guard/test-alert', {})).ketQua); });

  if (!st) return <section><h2>Bảo vệ web</h2><p className="muted">Đang tải…</p></section>;
  const CHANNEL: Record<string, string> = { nhatky: 'Tệp nhật ký cảnh báo', popup: 'Cửa sổ trên máy chủ', telegram: 'Telegram', webhook: 'Webhook' };
  return (
    <>
      <section>
        <h2>Bảo vệ web</h2>
        <p className={st.mode === 'block' ? 'okbar' : 'muted'}>{MODE[st.mode]}</p>
        <p>Đã từ chối <b>{st.blockedRequests}</b> yêu cầu · đang khoá <b>{st.bans.length}</b> địa chỉ (tính từ lúc máy chủ khởi động).</p>
        <p style={{ marginBottom: 6 }}>Cảnh báo khẩn gửi tới: tệp nhật ký{st.channels.popup ? ' · cửa sổ trên máy chủ' : ''}{st.channels.telegram ? ' · Telegram' : ''}{st.channels.webhook ? ' · webhook' : ''}</p>
        {!st.channels.telegram && <p className="muted" style={{ marginTop: 0 }}>Muốn nhận trên điện thoại: trên máy chủ chạy <code>npm run canhbao:cauhinh</code> rồi khởi động lại máy chủ.</p>}
        <button type="button" onClick={() => void sendTest()}>Gửi cảnh báo thử</button> <button type="button" className="min" onClick={() => void run('Cập nhật', load)}>⟳ Cập nhật</button>
        {test && <ul style={{ margin: '8px 0 0 18px', padding: 0 }}>{test.map((t) => <li key={t.kenh} className={t.ok ? 'ok' : 'bad'}>{CHANNEL[t.kenh] ?? t.kenh}: {t.ok ? 'đã gửi' : `lỗi (${t.loi})`}</li>)}</ul>}
      </section>

      <section>
        <h2>Địa chỉ đang bị khoá</h2>
        {st.bans.length === 0 ? <p className="muted">Không có địa chỉ nào đang bị khoá.</p> : (
          <table className="grid small"><thead><tr><th>Địa chỉ IP</th><th>Lý do</th><th>Khoá lúc</th><th>Đến</th><th>Lần</th><th /></tr></thead><tbody>
            {st.bans.map((b) => <tr key={b.ip}><td><code>{b.ip}</code></td><td>{rule(b.rule)}</td><td>{fmt(b.since)}</td><td>{fmt(b.until)}</td><td>{b.times}</td>
              <td><button type="button" className="min" onClick={() => unblock(b.ip)}>Mở khoá</button></td></tr>)}
          </tbody></table>)}
      </section>

      <section>
        <h2>Phát hiện gần đây ở API</h2>
        {st.recent.length === 0 ? <p className="muted">Chưa phát hiện gì. Có thể diễn tập bằng <code>npm run thu:tancong</code> trên máy chủ.</p> : (
          <table className="grid small"><thead><tr><th>Thời điểm</th><th>Địa chỉ</th><th>Kiểu</th><th>Yêu cầu</th><th>Xử lý</th></tr></thead><tbody>
            {st.recent.map((r, i) => <tr key={`${r.ts}|${i}`}><td>{fmt(r.ts)}</td><td><code>{r.ip}</code></td><td>{rule(r.rule)}</td><td style={{ whiteSpace: 'normal', wordBreak: 'break-all' }}>{r.request}</td><td>{r.action}</td></tr>)}
          </tbody></table>)}
        <p className="muted">Phát hiện ở giao diện web (cổng 5180/5443) xem ở tab <b>Cảnh báo</b>. Agent nhận biết theo mẫu tấn công và hành vi bất thường nên không bắt được mọi kiểu tấn công; không thay cho cập nhật bản vá, mật khẩu mạnh và sao lưu.</p>
      </section>
    </>
  );
}
