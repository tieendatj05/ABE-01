// QUẢN TRỊ CỦA MỘT NÚT CẤP KHOÁ chạy ở chế độ độc lập (NODE_STRICT_GRANTS=1): xem hàng chờ, duyệt/từ chối người-thiết bị-thuộc tính mới, xem và thu hồi trong sổ.
// Chạy trên máy của quản trị nút (hoặc máy nào tới được nút), KHÔNG cần máy chủ chính. Token là NODE_ADMIN_TOKEN do quản trị nút tự đặt khi chạy nút.
//   npx tsx security/src/deploy/nut-duyet.ts --nut=https://100.64.0.2:9102 --ca=ca.pem --token=<NODE_ADMIN_TOKEN | biến NODE_ADMIN_TOKEN> <lệnh>
//   lệnh:  danh-sach                      các yêu cầu đang chờ (mã, người, mã thiết bị, thuộc tính, lý do NEW_IDENTITY / NEW_DEVICE / ESCALATION)
//          duyet <mã> [Thuoc:Tinh,...]    duyệt (mặc định toàn bộ thuộc tính xin; có danh sách thì chỉ duyệt các thuộc tính đó)
//          tu-choi <mã>                   từ chối và xoá yêu cầu
//          so                             sổ cấp quyền hiện tại của nút này
//          thu-hoi <gidRef> [--attr=Role:BacSi | --thiet-bi=<mã thiết bị>]   gỡ một thuộc tính / một thiết bị / (không kèm gì) TOÀN BỘ quyền của người đó
// QUAN TRỌNG: chỉ duyệt khi đã XÁC MINH người thật bằng kênh NGOÀI (danh sách nhân sự, gọi điện): đừng tin tên/ vai trò do máy chủ chính khai. Mã thiết bị (deviceFp) nên đối chiếu
// với màn hình "Máy (thiết bị)" của chính người đó.
import { readFileSync } from 'node:fs';
import { tlsFetch } from '../common/tls.js';

const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const pos = process.argv.slice(2).filter((a) => !a.startsWith('--'));

async function main() {
  const nut = arg('nut')?.replace(/\/$/, ''), ca = arg('ca'), token = arg('token') ?? process.env.NODE_ADMIN_TOKEN;
  const [cmd, a1, a2] = pos;
  if (!nut || !ca || !token || !cmd) throw new Error('Cần --nut=https://địa-chỉ:cổng --ca=<ca.pem> --token=<NODE_ADMIN_TOKEN> và một lệnh (danh-sach | duyet | tu-choi | so | thu-hoi). Xem đầu tệp.');
  const f = tlsFetch(readFileSync(ca, 'utf8'));
  const call = async (path: string, method = 'GET', body?: unknown) => {
    const r = await f(nut + path, { method, headers: { 'x-admin-token': token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = (await r.json().catch(() => ({}))) as Record<string, any>;
    if (!r.ok) throw new Error(`${r.status} ${j.error ?? ''}`.trim());
    return j;
  };
  if (cmd === 'danh-sach') {
    const j = await call('/admin/pending');
    if (!j.strict) console.log('(!) Nút này KHÔNG chạy ở chế độ độc lập (thiếu NODE_STRICT_GRANTS=1): hàng chờ chỉ có ý nghĩa khi bật.');
    if (!j.pending.length) return console.log('Không có yêu cầu nào đang chờ.');
    for (const p of j.pending) console.log(`${p.id}  người=${p.userId ?? '?'} gid=${p.gidRef}… thiết-bị=${p.deviceFp}  [${p.attrs.join(', ')}]  lý-do=${p.why.join('; ')}  (${p.count} lần, gần nhất ${p.lastAt})`);
  } else if (cmd === 'duyet') {
    if (!a1) throw new Error('Thiếu mã yêu cầu');
    const j = await call(`/admin/pending/${encodeURIComponent(a1)}/approve`, 'POST', a2 ? { attrs: a2.split(',') } : {});
    console.log(`Đã duyệt. Sổ của người này hiện có: ${j.attrs.join(', ') || '(trống)'}`);
  } else if (cmd === 'tu-choi') {
    if (!a1) throw new Error('Thiếu mã yêu cầu');
    await call(`/admin/pending/${encodeURIComponent(a1)}/deny`, 'POST', {});
    console.log('Đã từ chối và xoá yêu cầu.');
  } else if (cmd === 'so') {
    const j = await call('/admin/ledger');
    if (!j.ledger.length) return console.log('Sổ trống.');
    for (const e of j.ledger) console.log(`gid=${e.gidRef}…  người=${e.userId ?? '?'}  thiết-bị=[${e.devices.join(', ')}]  thuộc-tính=[${e.attrs.join(', ')}]  duyệt lúc ${e.approvedAt}`);
  } else if (cmd === 'thu-hoi') {
    if (!a1) throw new Error('Thiếu gidRef (xem lệnh "so")');
    await call('/admin/ledger/revoke', 'POST', { gidRef: a1, attr: arg('attr'), deviceFp: arg('thiet-bi') });
    console.log('Đã thu hồi.');
  } else throw new Error('Lệnh không hợp lệ: ' + cmd);
}

main().catch((e) => { console.error('LỖI: ' + (e instanceof Error ? e.message : String(e))); process.exit(1); });
