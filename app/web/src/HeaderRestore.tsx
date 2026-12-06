import { useCallback, useState } from 'react';
import { session } from './session.js';
import { log, run } from './ui.js';

// Khôi phục header khoá chung (W8): người đọc hợp lệ có thể ghi đè header bằng khoá bọc rác làm cả lô không mở được với người khác. Máy chủ không có DEK nên
// không chặn được lúc ghi; quản trị (không đọc được bệnh án) xem LỊCH SỬ + tài khoản đã ghi đè rồi khôi phục một phiên bản trước. Bắt buộc lý do (>= 8 ký tự),
// máy chủ ghi nhật ký `v2.header.restore`. Chỉ hoàn tác được những gì còn trong lịch sử (tối đa 5 phiên bản).
interface HeaderRow { id: string; policy: string; capNhatLuc: string; soPhienBanCu: number }
interface HistRow { index: number; thayLuc: string; thayBoi: string; policy: string }
const fmt = (iso: string) => (iso ? new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—');
const short = (s: string, n = 70) => (s.length > n ? s.slice(0, n) + '…' : s);

export function HeaderRestore() {
  const c = session.client!;
  const [rows, setRows] = useState<HeaderRow[] | null>(null);
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<{ id: string; hist: HistRow[]; now: string } | null>(null);
  const [reason, setReason] = useState('');

  const load = useCallback(async (tatca: boolean) => {
    const r = await run('Tải danh sách header', () => c.api<{ headers: HeaderRow[] }>('GET', '/api/v2/admin/headers' + (tatca ? '?tatca=true' : '')));
    if (r) { setRows(r.headers); setAll(tatca); setOpen(null); }
  }, [c]);

  const showHistory = async (id: string) => {
    const h = await run('Tải lịch sử header', () => c.api<{ policyHienTai: string; lichSu: HistRow[] }>('GET', `/api/v2/admin/headers/${encodeURIComponent(id)}/history`));
    if (h) setOpen({ id, hist: h.lichSu, now: h.policyHienTai });
  };

  const restore = async (index: number) => {
    if (!open) return;
    if (reason.trim().length < 8) { log('Cần nhập lý do khôi phục (ít nhất 8 ký tự).', 'bad'); return; }
    if (!window.confirm(`Khôi phục header ${open.id.slice(0, 8)}… về phiên bản #${index}?\n\nPhiên bản hiện tại sẽ được thay bằng phiên bản cũ. Việc này được ghi nhật ký kèm lý do.`)) return;
    const r = await run('Khôi phục header', () => c.api('POST', `/api/v2/admin/headers/${encodeURIComponent(open.id)}/restore`, { index, reason: reason.trim() }));
    if (r) { log(`Đã khôi phục header ${open.id.slice(0, 8)}… về phiên bản #${index}.`, 'ok'); setReason(''); await load(all); }
  };

  return (
    <section>
      <h2>Khôi phục header khoá chung</h2>
      <p style={{ marginTop: 0 }}>
        Nếu một lô bản ghi đột nhiên không mở được với một số người đọc, có thể header khoá chung bị ghi đè bằng khoá bọc sai. Máy chủ không có khoá dữ liệu nên <b>không chặn được lúc ghi</b>,
        nhưng lưu 5 phiên bản gần nhất và ghi tài khoản đã thay. Chọn header, xem ai thay lúc nào, rồi khôi phục một phiên bản trước (bắt buộc lý do, có nhật ký).
      </p>
      <p>
        <button type="button" onClick={() => void load(false)}>Header đã từng bị thay</button>{' '}
        <button type="button" className="min" onClick={() => void load(true)}>Tất cả header gần nhất</button>
      </p>
      {rows && (rows.length === 0
        ? <p className="muted">{all ? 'Chưa có header nào.' : 'Chưa có header nào từng bị thay (không có gì để khôi phục).'}</p>
        : <table className="grid small"><thead><tr><th>Header</th><th>Policy hiện tại</th><th>Cập nhật</th><th>Phiên bản cũ</th><th /></tr></thead><tbody>
          {rows.map((h) => <tr key={h.id}><td><code>{h.id.slice(0, 12)}…</code></td><td title={h.policy}>{short(h.policy)}</td><td>{fmt(h.capNhatLuc)}</td><td>{h.soPhienBanCu}</td>
            <td><button type="button" className="min" disabled={h.soPhienBanCu === 0} onClick={() => void showHistory(h.id)}>Xem lịch sử</button></td></tr>)}
        </tbody></table>)}
      {open && (
        <div style={{ marginTop: 12 }}>
          <h3 style={{ margin: '0 0 6px' }}>Lịch sử của header <code>{open.id.slice(0, 12)}…</code></h3>
          <p className="muted" style={{ margin: '0 0 6px' }}>Policy hiện tại: {short(open.now, 120)}</p>
          {open.hist.length === 0 ? <p className="muted">Không còn phiên bản cũ.</p> : <>
            <label style={{ display: 'block', margin: '6px 0' }}>Lý do khôi phục (≥ 8 ký tự)
              <input style={{ width: '100%' }} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Vd: lô bản ghi khoa Mắt không mở được sau lúc 09:12, nghi bị ghi đè" /></label>
            <table className="grid small"><thead><tr><th>#</th><th>Bị thay lúc</th><th>Thay bởi (tài khoản)</th><th>Policy phiên bản đó</th><th /></tr></thead><tbody>
              {open.hist.map((r) => <tr key={r.index}><td>{r.index}</td><td>{fmt(r.thayLuc)}</td><td>{r.thayBoi || '—'}</td><td title={r.policy}>{short(r.policy)}</td>
                <td><button type="button" className="min" onClick={() => void restore(r.index)}>Khôi phục phiên bản này</button></td></tr>)}
            </tbody></table></>}
        </div>
      )}
    </section>
  );
}
