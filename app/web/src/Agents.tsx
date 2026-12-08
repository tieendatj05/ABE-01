import { useCallback, useEffect, useState } from 'react';
import { session } from './session.js';
import { log, run } from './ui.js';

// AGENT: bảng điều khiển các agent của máy chủ. Quản trị duyệt/từ chối đề xuất, bật/tắt từng agent, dừng khẩn cấp, xem sự cố và nhật ký.
// Mọi quyền và giới hạn do máy chủ cưỡng chế; màn này chỉ hiển thị và gửi quyết định.
interface Agent { id: string; name: string; kind: string; task: string; permissions: string[]; approver: string; scope: string; limits: string; stop: string; enabled: boolean; allowed: number; denied: number }
interface Proposal { id: number; incidentId: number | null; createdAt: string; expiresAt: string; proposedBy: string; action: string; target: string; reason: string; status: string; note: string | null; outcome: string | null }
interface Incident { id: number; createdAt: string; updatedAt: string; kind: string; title: string; subject: string; suspect: string | null; severity: string; status: string; hits: number; evidence: string; analysis: string | null; analysisBy: string | null }
interface Entry { id: number; ts: string; agent: string; action: string; target: string | null; decision: string; detail: string | null; actor: string; model: string | null; tokensIn: number; tokensOut: number; latencyMs: number }
interface Board {
  stopped: boolean; agents: Agent[]; actions: Record<string, string>; proposals: Proposal[]; incidents: Incident[]; log: Entry[];
  ai: { configured: boolean; model: string | null; callsLastHour: number; callsTotal: number; tokensInTotal: number; tokensOutTotal: number; cost: number; currency: string; priceConfigured: boolean };
}

const fmt = (iso: string) => new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
/** Máy chủ ghi dấu hiệu theo UTC; đổi sang giờ Việt Nam khi hiển thị. */
const localTimes = (s: string) => s.replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z/g, (m) => fmt(m));
const STATUS: Record<string, string> = { CHO_DUYET: 'Chờ duyệt', DA_THUC_HIEN: 'Đã thực hiện', TU_CHOI: 'Đã từ chối', HET_HAN: 'Hết hạn', LOI: 'Không thực hiện được' };
const DENIAL: Record<string, string> = { KHONG_CO_QUYEN: 'không có quyền', AGENT_DANG_TAT: 'agent đang tắt', DANG_DUNG_KHAN_CAP: 'đang dừng khẩn cấp', VUOT_GIOI_HAN: 'vượt giới hạn số lượt', VUOT_LUOT_NGAY: 'hết lượt trong ngày', VUOT_TOKEN_NGAY: 'hết token trong ngày', TAM_NGHI_SAU_LOI: 'tạm nghỉ sau lỗi liên tiếp' };

const VERB: Record<string, string> = {
  TAO_SU_CO: 'Ghi sự cố', DE_XUAT: 'Nêu đề xuất', GUI_CANH_BAO: 'Gửi cảnh báo', TU_CHOI_YEU_CAU: 'Từ chối yêu cầu web', KHOA_IP_TAM: 'Khoá tạm địa chỉ IP',
  KHOA_THIET_BI: 'Khoá thiết bị', TAT_DANG_KY_TU_DO: 'Tắt đăng ký thiết bị tự do', GOI_AI_BEN_NGOAI: 'Gọi mô hình AI', THUC_THI_DA_DUYET: 'Thực hiện việc đã duyệt',
  DUNG_KHAN_CAP: 'Dừng khẩn cấp', BO_DUNG_KHAN_CAP: 'Cho chạy lại', BAT_AGENT: 'Bật agent', TAT_AGENT: 'Tắt agent', BI_TU_CHOI_DUYET: 'Duyệt không thành',
};

export function Agents({ names, onChanged }: { names: Map<string, string>; onChanged: () => void }) {
  const c = session.client!;
  const [b, setB] = useState<Board | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [detail, setDetail] = useState<{ id: number; prompt: string; output: string } | null>(null);
  const [report, setReport] = useState<string | null>(null);

  const load = useCallback(async () => { setB(await c.api<Board>('GET', '/api/v2/admin/agents')); }, [c]);
  useEffect(() => {
    void run('Tải trạng thái agent', load);
    const t = setInterval(() => { void load().catch(() => undefined); }, 10_000);
    return () => clearInterval(t);
  }, [load]);

  /** Tên dễ đọc cho đối tượng: tài khoản → email; mã dài → rút gọn. */
  const who = (s: string) => names.get(s.replace(/^(header|record):/, '')) ?? s.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, (m) => `${m.slice(0, 8)}…`);
  const ask = (question: string) => {
    const note = window.prompt(`${question}\n\nNhập lý do (ít nhất 8 ký tự), được ghi vào nhật ký:`, '');
    if (note === null) return null;
    if (note.trim().length < 8) { log('Cần lý do ít nhất 8 ký tự.', 'bad'); return null; }
    return note.trim();
  };
  const after = async () => { await load(); onChanged(); };

  const decide = (p: Proposal, approve: boolean) => {
    const note = ask(`${approve ? 'DUYỆT' : 'TỪ CHỐI'}: ${b!.actions[p.action]}\nĐối tượng: ${who(p.target)}`);
    if (!note) return;
    void run(approve ? 'Duyệt đề xuất' : 'Từ chối đề xuất', async () => {
      const r = await c.api<Proposal>('POST', `/api/v2/admin/agents/proposals/${p.id}/${approve ? 'approve' : 'reject'}`, { note });
      log(r.outcome ?? 'Đã từ chối đề xuất.', r.status === 'LOI' ? 'bad' : 'ok');
      await after();
    });
  };
  const stopAll = (stopped: boolean) => {
    if (stopped) {
      if (!window.confirm('DỪNG KHẨN CẤP mọi agent?\n\nKhông còn tự khoá địa chỉ/thiết bị, không gọi AI, không thực thi đề xuất; các địa chỉ đang bị khoá được thả. Theo dõi và cảnh báo vẫn chạy.')) return;
      void run('Dừng khẩn cấp', async () => { await c.api('POST', '/api/v2/admin/agents/stop', { stopped: true }); await after(); });
    } else {
      const reason = ask('CHO CÁC AGENT CHẠY LẠI');
      if (reason) void run('Cho agent chạy lại', async () => { await c.api('POST', '/api/v2/admin/agents/stop', { stopped: false, reason }); await after(); });
    }
  };
  const toggle = (a: Agent) => {
    const reason = ask(`${a.enabled ? 'TẮT' : 'BẬT'} ${a.name}`);
    if (reason) void run('Đổi trạng thái agent', async () => { await c.api('PUT', `/api/v2/admin/agents/${a.id}`, { enabled: !a.enabled, reason }); await after(); });
  };
  const analyze = (i: Incident) => void run('Phân tích sự cố', async () => { await c.api('POST', `/api/v2/admin/agents/incidents/${i.id}/analyze`, {}); await load(); });
  const close = (i: Incident) => {
    const note = ask(`ĐÓNG sự cố #${i.id}: ${i.title}`);
    if (note) void run('Đóng sự cố', async () => { await c.api('POST', `/api/v2/admin/agents/incidents/${i.id}/close`, { note }); await load(); });
  };
  const showCall = (id: number) => void run('Tải câu lệnh đã gửi', async () => {
    const r = await c.api<{ prompt: string | null; output: string | null }>('GET', `/api/v2/admin/agents/log/${id}`);
    setDetail({ id, prompt: r.prompt ?? '', output: r.output ?? '' });
  });
  const makeReport = () => void run('Tạo bản khai báo agent', async () => { setReport((await c.api<{ markdown: string }>('GET', '/api/v2/admin/agents/report')).markdown); });
  const download = () => {
    const url = URL.createObjectURL(new Blob([report!], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'khai-bao-agent.md'; a.click();
    URL.revokeObjectURL(url);
  };

  if (!b) return <section><h2>Agent</h2><p className="muted">Đang tải…</p></section>;
  const pending = b.proposals.filter((p) => p.status === 'CHO_DUYET');
  const decided = b.proposals.filter((p) => p.status !== 'CHO_DUYET').slice(0, 10);
  const incidents = [...b.incidents].sort((x, y) => Number(x.status === 'DONG') - Number(y.status === 'DONG')).slice(0, 30);
  const agentName = (id: string) => b.agents.find((a) => a.id === id)?.name ?? id;
  const kinds = new Map(b.incidents.map((i) => [i.kind, i.title]));
  /** Đối tượng trong nhật ký: "MÃ_VIỆC đối-tượng", "tat-ca" hoặc mã agent → chữ đọc được. */
  const describe = (t: string) => {
    if (t === 'tat-ca') return 'tất cả agent';
    const [, code = '', rest = ''] = /^([A-Z0-9_]+) (.*)$/.exec(t) ?? [];
    const label = b.actions[code] ?? kinds.get(code);
    return label ? `${label}: ${who(rest)}` : agentName(who(t));
  };

  return (
    <>
      <section>
        <div className="adm-row">
          <h2 style={{ margin: 0 }}>Agent</h2>
          {b.stopped
            ? <button type="button" onClick={() => stopAll(false)}>Cho chạy lại</button>
            : <button type="button" className="danger" onClick={() => stopAll(true)}>DỪNG KHẨN CẤP</button>}
        </div>
        <p className={b.stopped ? 'warnbar' : 'okbar'} style={{ margin: 0 }}>
          {b.stopped ? 'Đang DỪNG KHẨN CẤP: các agent chỉ theo dõi và cảnh báo, không tự làm gì.' : 'Các agent đang chạy trong phạm vi và giới hạn ghi ở bảng dưới.'}
        </p>
        <p className="muted" style={{ marginBottom: 0 }}>
          {b.ai.configured
            ? `Mô hình AI: ${b.ai.model} · ${b.ai.callsLastHour} lượt trong giờ qua · tổng ${b.ai.callsTotal} lượt, ${b.ai.tokensInTotal} token vào, ${b.ai.tokensOutTotal} token ra${b.ai.priceConfigured ? ` · ${b.ai.cost.toFixed(4)} ${b.ai.currency}` : ''}`
            : 'Chưa bật mô hình AI: agent phân tích dùng luật có sẵn. Bật bằng biến MEDABE_AI_ENABLED=true và GEMINI_API_KEY trên máy chủ.'}
        </p>
      </section>

      <section>
        <h2>Đề xuất chờ bạn duyệt ({pending.length})</h2>
        {pending.length === 0 ? <p className="muted">Không có đề xuất nào đang chờ.</p> : (
          <table className="grid small"><thead><tr><th>#</th><th>Việc đề xuất</th><th>Đối tượng</th><th>Vì sao</th><th>Agent đề xuất</th><th>Hết hạn</th><th /></tr></thead><tbody>
            {pending.map((p) => <tr key={p.id}><td>{p.id}</td><td><b>{b.actions[p.action]}</b></td><td><code title={p.target}>{who(p.target)}</code></td>
              <td style={{ whiteSpace: 'normal' }}>{p.reason}</td><td>{agentName(p.proposedBy)}</td><td>{fmt(p.expiresAt)}</td>
              <td><button type="button" className="min" onClick={() => decide(p, true)}>Duyệt</button> <button type="button" className="min" onClick={() => decide(p, false)}>Từ chối</button></td></tr>)}
          </tbody></table>)}
        {decided.length > 0 && <details style={{ marginTop: 8 }}><summary>Đã xử lý gần đây</summary>
          <table className="grid small"><thead><tr><th>#</th><th>Việc</th><th>Đối tượng</th><th>Kết quả</th><th>Lý do của người duyệt</th></tr></thead><tbody>
            {decided.map((p) => <tr key={p.id}><td>{p.id}</td><td>{b.actions[p.action]}</td><td><code title={p.target}>{who(p.target)}</code></td>
              <td style={{ whiteSpace: 'normal' }}>{STATUS[p.status] ?? p.status}{p.outcome ? `: ${p.outcome}` : ''}</td><td style={{ whiteSpace: 'normal' }}>{p.note ?? '—'}</td></tr>)}
          </tbody></table></details>}
      </section>

      <section>
        <h2>Sự cố</h2>
        {incidents.length === 0 ? <p className="muted">Chưa có sự cố nào.</p> : (
          <table className="grid small"><thead><tr><th>#</th><th>Loại</th><th>Đối tượng</th><th>Nghi do</th><th>Dấu hiệu</th><th>Mới nhất</th><th>Trạng thái</th><th /></tr></thead><tbody>
            {incidents.flatMap((i) => [
              <tr key={i.id} className={i.status === 'MO' && i.severity === 'CRITICAL' ? 'err' : ''} onClick={() => setOpen(open === i.id ? null : i.id)}>
                <td>{i.id}</td><td>{i.title}</td><td><code title={i.subject}>{who(i.subject)}</code></td><td>{i.suspect ? who(i.suspect) : '—'}</td><td>{i.hits}</td><td>{fmt(i.updatedAt)}</td><td>{i.status === 'MO' ? 'Đang mở' : 'Đã đóng'}</td>
                <td><button type="button" className="min">{open === i.id ? 'Thu gọn' : 'Xem'}</button></td></tr>,
              ...(open === i.id ? [<tr key={`${i.id}-d`}><td colSpan={8} style={{ whiteSpace: 'normal' }}>
                <p style={{ margin: '4px 0' }}><b>Phân tích</b>{i.analysisBy ? ` (${i.analysisBy})` : ''}:</p>
                <p style={{ margin: '4px 0', whiteSpace: 'pre-wrap' }}>{i.analysis ?? 'Chưa phân tích.'}</p>
                <p style={{ margin: '8px 0 4px' }}><b>Dấu hiệu ghi nhận:</b></p>
                <pre style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-all', maxHeight: 180, overflow: 'auto' }}>{localTimes(i.evidence)}</pre>
                <p style={{ margin: '8px 0 0' }}><button type="button" className="min" onClick={() => analyze(i)}>Phân tích</button>{' '}
                  {i.status === 'MO' && <button type="button" className="min" onClick={() => close(i)}>Đóng sự cố</button>}</p>
              </td></tr>] : []),
            ])}
          </tbody></table>)}
      </section>

      <section>
        <h2>Tác vụ, quyền và giới hạn của từng agent</h2>
        <table className="grid small"><thead><tr><th>Agent</th><th>Tác vụ</th><th>Quyền</th><th>Ai phê duyệt</th><th>Giới hạn và điều kiện dừng</th><th>Lượt (được / từ chối)</th><th /></tr></thead><tbody>
          {b.agents.map((a) => <tr key={a.id}>
            <td style={{ whiteSpace: 'normal', verticalAlign: 'top' }}><b>{a.name}</b><br /><span className="muted">{a.kind}</span></td>
            <td style={{ whiteSpace: 'normal', verticalAlign: 'top' }}>{a.task}<br /><span className="muted">Phạm vi: {a.scope}</span></td>
            <td style={{ whiteSpace: 'normal', verticalAlign: 'top' }}>{a.permissions.map((p) => <div key={p}>{p}</div>)}</td>
            <td style={{ whiteSpace: 'normal', verticalAlign: 'top' }}>{a.approver}</td>
            <td style={{ whiteSpace: 'normal', verticalAlign: 'top' }}>{a.limits}<br /><span className="muted">Dừng: {a.stop}</span></td>
            <td style={{ verticalAlign: 'top' }}>{a.allowed} / {a.denied}</td>
            <td style={{ verticalAlign: 'top' }}><button type="button" className="min" onClick={() => toggle(a)}>{a.enabled ? 'Tắt' : 'Bật'}</button>{!a.enabled && <div className="bad">đang tắt</div>}</td>
          </tr>)}
        </tbody></table>
        <p style={{ marginBottom: 0 }}><button type="button" onClick={makeReport}>Tạo bản khai báo agent</button>{report && <> <button type="button" className="min" onClick={download}>Tải tệp .md</button></>}</p>
        {report && <pre style={{ whiteSpace: 'pre-wrap', maxHeight: 320, overflow: 'auto', border: '1px solid var(--line)', padding: 10 }}>{report}</pre>}
      </section>

      <section>
        <h2>Nhật ký agent</h2>
        {b.log.length === 0 ? <p className="muted">Chưa có hoạt động.</p> : (
          <table className="grid small"><thead><tr><th>Thời điểm</th><th>Agent</th><th>Việc</th><th>Đối tượng</th><th>Kết quả</th><th>Người</th><th>AI</th></tr></thead><tbody>
            {b.log.slice(0, 60).map((l) => <tr key={l.id}><td>{fmt(l.ts)}</td><td>{agentName(l.agent)}</td><td title={l.action}>{VERB[l.action] ?? l.action}</td>
              <td style={{ whiteSpace: 'normal', wordBreak: 'break-word' }} title={l.target ?? ''}>{l.target ? describe(l.target) : ''}</td>
              <td style={{ whiteSpace: 'normal' }}>{l.decision === 'CHO_PHEP' ? 'Được phép' : `Từ chối (${DENIAL[l.detail ?? ''] ?? l.detail ?? ''})`}</td>
              <td>{l.actor === 'tu-dong' ? 'tự động' : who(l.actor)}</td>
              <td>{l.model ? <button type="button" className="min" onClick={() => showCall(l.id)}>{l.tokensIn}+{l.tokensOut} token</button> : ''}</td></tr>)}
          </tbody></table>)}
        {detail && <div style={{ marginTop: 10 }}>
          <p style={{ margin: '0 0 4px' }}><b>Lượt gọi AI #{detail.id}: câu lệnh đã gửi</b> <button type="button" className="min" onClick={() => setDetail(null)}>Đóng</button></p>
          <pre style={{ whiteSpace: 'pre-wrap', maxHeight: 220, overflow: 'auto', border: '1px solid var(--line)', padding: 8 }}>{detail.prompt}</pre>
          <p style={{ margin: '6px 0 4px' }}><b>Câu trả lời</b></p>
          <pre style={{ whiteSpace: 'pre-wrap', maxHeight: 180, overflow: 'auto', border: '1px solid var(--line)', padding: 8 }}>{detail.output}</pre>
        </div>}
      </section>
    </>
  );
}
