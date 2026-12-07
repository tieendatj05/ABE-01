// TÁCH MỘT NÚT CẤP KHOÁ SANG MÁY KHÁC: xuất "gói nút" (share + khoá chỉ mục + CA + lệnh chạy) để chép bằng USB sang máy/đơn vị giữ nút đó.
//   npx tsx security/src/deploy/tach-nut.ts --org=SoYTe --dich=E:\GoiNut-SoYTe --may-chu=https://192.168.1.50:8443 [--du-lieu=data-research] [--cong=9102] [--p12=<kho TLS của nút> --mat-khau=<mật khẩu kho> | --dung-tls-may-chu] [--vung-mang=TAILSCALE:100.64.0.0/10]
//     [--nut-doc-lap]: nút không tin máy chủ chính về danh tính/thuộc tính (vá W9), quản trị nút tự duyệt bằng nut-duyet.ts
//     (--dung-tls-may-chu: lấy luôn kho TLS của máy chủ chính; --vung-mang: bắt buộc khi hai máy nối qua VPN/mạng ảo vì card ảo bị coi là "không phải LAN")
//     Nên đặt "diaChiCoDinh" (IP Tailscale/LAN của cả hai máy) trong data-research\cau-hinh-may-chu.json TRƯỚC khi tạo gói: kho TLS sinh lại với các IP đó trong SAN.
//   Sau khi nút mới CHẠY ĐƯỢC ở máy kia, gỡ share khỏi máy chủ chính:
//   npx tsx security/src/deploy/tach-nut.ts --org=SoYTe --xoa-khoi-may-nay --xac-nhan-nut-moi=https://10.0.0.5:9102 [--du-lieu=data-research]
//     (công cụ hỏi thẳng nút mới xem đúng nút SoYTe, đúng share chưa; đúng thì ĐỔI TÊN share.json trên máy này thành share.json.da-chuyen-<ngày>, không xoá hẳn)
// QUY TẮC: máy chủ chính chỉ được giữ TỐI ĐA 1 trong 3 share (ngưỡng 2): chuyển ÍT NHẤT 2 nút sang hai bên khác nhau, kể cả khi mỗi bên là một máy riêng của cùng công ty.
// Gói chứa share và token RIÊNG của nút (không phải token dịch vụ chính): chép bằng USB/kênh an toàn, KHÔNG gửi email/chat, xoá bản chép sau khi nút chạy.
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { nodeToken } from '../authority/node-token.js';
import { tlsFetch } from '../common/tls.js';
import { parseZones } from '../network/lan.js';
import { ORGS } from './init.js';

const PORT: Record<string, number> = { BenhVien: 9101, SoYTe: 9102, DienThoai: 9103 };

export interface ExportOptions {
  dataDir: string; org: string; outDir: string; storageUrl: string; port?: number; tlsP12?: string; tlsPassword?: string;
  /** Vùng mạng được phép gọi nút, dạng "TEN:CIDR,TEN:CIDR" (vd "TAILSCALE:100.64.0.0/10"). Cần khi hai máy nối qua VPN/mạng ảo: card mạng ảo bị bỏ qua khi kiểm "cùng mạng LAN". */
  zones?: string;
  /** Dùng luôn kho TLS của máy chủ chính (<dataDir>/tls/server.p12 + mật khẩu trong tls.json) làm kho của nút. Gói sẽ chứa KHOÁ RIÊNG TLS đó. */
  useServerTls?: boolean;
  /** Chạy nút ở chế độ ĐỘC LẬP (NODE_STRICT_GRANTS=1, vá W9): nút không tin backend, chỉ cấp theo sổ do quản trị NÚT duyệt (nut-duyet.ts). Token quản trị do quản trị nút TỰ đặt trên máy của họ. */
  strict?: boolean;
}

/** Ghi gói nút ra outDir. Trả về các tệp đã tạo. KHÔNG sửa gì ở dataDir. */
export function exportNodePackage(o: ExportOptions): string[] {
  if (o.zones) parseZones(o.zones);                                  // sai định dạng thì báo ngay, không sinh gói hỏng
  if (o.useServerTls && !o.tlsP12) {
    const p12 = join(resolve(o.dataDir), 'tls', 'server.p12'), meta = join(resolve(o.dataDir), 'tls', 'tls.json');
    if (!existsSync(p12) || !existsSync(meta)) throw new Error(`Không thấy ${!existsSync(p12) ? p12 : meta}: chưa có kho TLS của máy chủ (chạy máy chủ nghiên cứu một lần, hoặc dùng --p12/--mat-khau)`);
    o = { ...o, tlsP12: p12, tlsPassword: (JSON.parse(readFileSync(meta, 'utf8')) as { password: string }).password };
  }
  if (!(ORGS as readonly string[]).includes(o.org)) throw new Error(`Tên nút phải là một trong ${ORGS.join(', ')}`);
  const share = join(resolve(o.dataDir), 'nodes', o.org, 'share.json');
  const idx = join(resolve(o.dataDir), 'dealer', 'index-key.txt');
  const ca = join(resolve(o.dataDir), 'tls', 'ca.pem');
  const secrets = join(resolve(o.dataDir), 'secrets.json');
  for (const f of [share, idx, ca, secrets]) if (!existsSync(f)) throw new Error('Thiếu ' + f + (f === share ? ' (nút này đã được chuyển đi chưa?)' : ''));
  const out = resolve(o.outDir);
  mkdirSync(join(out, 'nodes', o.org), { recursive: true });
  mkdirSync(join(out, 'dealer'), { recursive: true });
  const made: string[] = [];
  const put = (from: string, to: string, mode?: number) => { copyFileSync(from, to); made.push(to); void mode; };
  put(share, join(out, 'nodes', o.org, 'share.json'));
  put(idx, join(out, 'dealer', 'index-key.txt'));
  put(ca, join(out, 'ca.pem'));
  let tlsLines = ['rem Nút cần một chứng chỉ HTTPS (PKCS12) hợp lệ cho ĐỊA CHỈ của máy này, ký bởi cùng CA (hoặc CA tổ chức). Điền đường dẫn + mật khẩu:', 'set TLS_P12=%~dp0nut-tls.p12', 'set TLS_PASSWORD=ĐIỀN-MẬT-KHẨU-KHO'];
  if (o.tlsP12) {
    const dst = join(out, 'nut-tls.p12'); copyFileSync(resolve(o.tlsP12), dst); made.push(dst);
    tlsLines = ['set TLS_P12=%~dp0nut-tls.p12', `set TLS_PASSWORD=${o.tlsPassword ?? 'ĐIỀN-MẬT-KHẨU-KHO'}`];
  }
  // Gói chỉ chứa token RIÊNG của nút (dẫn xuất từ token dịch vụ), không chứa token dịch vụ chính.
  const token = nodeToken((JSON.parse(readFileSync(secrets, 'utf8')) as { serviceToken: string }).serviceToken, o.org);
  const port = o.port ?? PORT[o.org];
  const cmd = [
    '@echo off', 'chcp 65001 >nul', `title KSK - Nut cap khoa ${o.org} (chay rieng)`, 'cd /d "%~dp0"',
    'rem GOI NAY CHUA SHARE + TOKEN: giu bi mat, xoa ban chep thua. Can Node.js va thu muc du an (security\\src\\deploy\\node-server.ts); KHONG can Java.',
    `set NODE_ORG=${o.org}`, 'set NODE_DATA_DIR=%~dp0', `set NODE_PORT=${port}`,
    `set STORAGE_URL=${o.storageUrl.replace(/\/$/, '')}`, 'set CA_FILE=%~dp0ca.pem', `set MEDABE_NODE_TOKEN=${token}`,
    ...(o.zones ? [`set MEDABE_NETWORK_ZONES=${o.zones}`, 'set MEDABE_NETWORK_SAME_SUBNET=true'] : []),
    ...(o.strict ? ['rem NUT DOC LAP: khong tin may chu chinh ve danh tinh/thuoc tinh. Quan tri NUT tu dat NODE_ADMIN_TOKEN (>= 16 ky tu), KHONG gui cho may chu chinh:', 'set NODE_STRICT_GRANTS=1', 'if not defined NODE_ADMIN_TOKEN set NODE_ADMIN_TOKEN=DIEN-TOKEN-QUAN-TRI-NUT-TU-DAT', 'if "%NODE_ADMIN_TOKEN%"=="DIEN-TOKEN-QUAN-TRI-NUT-TU-DAT" (echo Chua dat NODE_ADMIN_TOKEN: sua dong tren hoac dat bien truoc khi chay & pause & exit /b 1)'] : []),
    ...tlsLines,
    'rem Chay trong thu muc du an (sua duong dan cho dung may nay):', 'cd /d "ĐIỀN-ĐƯỜNG-DẪN-THƯ-MỤC-DỰ-ÁN"', 'npx tsx security/src/deploy/node-server.ts', 'pause', '',
  ].join('\r\n');
  const cmdFile = join(out, 'chay-nut.cmd'); writeFileSync(cmdFile, cmd, { mode: 0o600 }); made.push(cmdFile);
  // Bản cho Linux/macOS (máy ảo Kali, Raspberry Pi...). Dòng kết thúc LF (CRLF làm bash lỗi); chạy bằng `bash chay-nut.sh` vì USB (FAT/exFAT) không giữ quyền thực thi.
  const q = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;   // bọc nháy đơn an toàn cho shell
  const sh = [
    '#!/usr/bin/env bash',
    '# GOI NAY CHUA SHARE + TOKEN: giu bi mat, xoa ban chep thua. Can Node.js (24) va thu muc du an da chay npm install; KHONG can Java.',
    'set -euo pipefail',
    'PKG_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"',
    `export NODE_ORG=${o.org}`, 'export NODE_DATA_DIR="$PKG_DIR"', `export NODE_PORT=${port}`,
    `export STORAGE_URL=${q(o.storageUrl.replace(/\/$/, ''))}`, 'export CA_FILE="$PKG_DIR/ca.pem"', `export MEDABE_NODE_TOKEN=${q(token)}`,
    ...(o.zones ? [`export MEDABE_NETWORK_ZONES=${q(o.zones)}`, 'export MEDABE_NETWORK_SAME_SUBNET=true'] : []),
    ...(o.strict ? [
      '# NUT DOC LAP: khong tin may chu chinh ve danh tinh/thuoc tinh. Quan tri NUT tu dat NODE_ADMIN_TOKEN (>= 16 ky tu) tren may nay, KHONG gui cho may chu chinh.',
      'export NODE_STRICT_GRANTS=1', 'export NODE_ADMIN_TOKEN="${NODE_ADMIN_TOKEN:-}"',
      '[ "${#NODE_ADMIN_TOKEN}" -ge 16 ] || { echo "Dat bien NODE_ADMIN_TOKEN (>= 16 ky tu) truoc khi chay nut o che do doc lap" >&2; exit 1; }',
    ] : []),
    'export TLS_P12="${TLS_P12:-$PKG_DIR/nut-tls.p12}"',
    `export TLS_PASSWORD=${o.tlsP12 && o.tlsPassword ? q(o.tlsPassword) : '"${TLS_PASSWORD:-}"'}`,
    '[ -n "$TLS_PASSWORD" ] || { echo "Thieu mat khau kho TLS: sua dong TLS_PASSWORD trong chay-nut.sh hoac dat bien TLS_PASSWORD" >&2; exit 1; }',
    '[ -n "${MEDABE_PROJECT_DIR:-}" ] || { echo "Dat bien MEDABE_PROJECT_DIR=<thu muc du an medabe> (noi co security/src/deploy/node-server.ts)" >&2; exit 1; }',
    'cd "$MEDABE_PROJECT_DIR"',
    'exec npx tsx security/src/deploy/node-server.ts', '',
  ].join('\n');
  const shFile = join(out, 'chay-nut.sh'); writeFileSync(shFile, sh, { mode: 0o600 }); made.push(shFile);
  const guide = join(out, 'HUONG-DAN.txt');
  writeFileSync(guide, [
    `GÓI NÚT CẤP KHOÁ ${o.org}`, '',
    '1. Chép nguyên thư mục này sang máy sẽ giữ nút (USB, không email/chat).',
    '2. Máy đó cần: Node.js + thư mục dự án medabe (đã chạy npm install); không cần Java.',
    '3. Mở chay-nut.cmd, điền mật khẩu kho TLS và đường dẫn thư mục dự án; kho TLS (PKCS12) phải hợp lệ cho địa chỉ của máy đó.',
    '   Linux/macOS: dùng chay-nut.sh thay cho chay-nut.cmd: MEDABE_PROJECT_DIR=<thư mục dự án> TLS_PASSWORD=<mật khẩu kho> bash chay-nut.sh (cần Node 24).',
    `4. Mở cổng ${port} trên tường lửa của máy đó cho máy chủ chính và máy nhân viên.`,
    ...(o.strict ? ['   CHẾ ĐỘ NÚT ĐỘC LẬP: nút không tin máy chủ chính về "ai là ai". Người/thiết bị/thuộc tính MỚI chờ quản trị nút duyệt bằng:', '     npx tsx security/src/deploy/nut-duyet.ts --nut=https://<địa-chỉ-nút>:' + port + ' --ca=ca.pem --token=<NODE_ADMIN_TOKEN> danh-sach   (rồi: duyet <mã>)', '   Tự đặt NODE_ADMIN_TOKEN (>= 16 ký tự) trên máy này; đừng đưa cho quản trị máy chủ chính. Chỉ duyệt sau khi xác minh người thật bằng kênh ngoài.'] : []),
    o.zones
      ? `   Vùng mạng đã đặt sẵn trong script: MEDABE_NETWORK_ZONES=${o.zones}. Máy CHỦ CHÍNH cũng phải đặt cùng biến này (và MEDABE_NETWORK_SAME_SUBNET=true) TRƯỚC khi khởi động máy chủ, vì cả Spring lẫn các cổng Node đều từ chối địa chỉ ngoài subnet thật.`
      : '   Nếu hai máy nối qua VPN/mạng ảo (Tailscale, ZeroTier, VMware host-only/NAT...) thì thêm --vung-mang=TEN:CIDR khi tạo gói (vd TAILSCALE:100.64.0.0/10): card mạng ảo bị bỏ qua nên nút sẽ trả 403 LAN_ONLY. Máy chủ chính cũng phải đặt MEDABE_NETWORK_ZONES giống vậy.',
    `5. Chạy chay-nut.cmd. Trên máy chủ chính đặt "nutTuXa": {"${o.org}": "https://<địa-chỉ-máy-này>:${port}"} trong data-research\\cau-hinh-may-chu.json rồi khởi động lại máy chủ.`,
    '6. Kiểm tra đăng nhập thử, rồi trên máy chủ chính chạy tach-nut.ts --xoa-khoi-may-nay để gỡ share khỏi máy chủ.',
    '7. Xoá bản chép gói sau khi nút chạy ổn; chỉ giữ một bản lưu trữ an toàn ngoại tuyến (mất share + mất máy = mất một phần ngưỡng).', '',
  ].join('\r\n'), { mode: 0o600 });
  made.push(guide);
  return made;
}

/** Hỏi thẳng nút mới (qua HTTPS, xác minh CA) xem có đúng nút o.org với đúng share không; đúng thì ĐỔI TÊN share cục bộ (không xoá). Trả về số share còn lại trên máy này. */
export async function retireLocalShare(o: { dataDir: string; org: string; newNodeUrl: string }): Promise<{ renamed: string; localSharesLeft: number }> {
  const dir = join(resolve(o.dataDir), 'nodes', o.org);
  const share = join(dir, 'share.json');
  if (!existsSync(share)) throw new Error('Không còn share của nút này trên máy (đã chuyển rồi?)');
  const local = JSON.parse(readFileSync(share, 'utf8')) as { x: number; k: number; n: number };
  const f = tlsFetch(readFileSync(join(resolve(o.dataDir), 'tls', 'ca.pem'), 'utf8'));
  const info = (await (await f(o.newNodeUrl.replace(/\/$/, '') + '/info')).json()) as { org?: string; x?: number; k?: number; n?: number };
  if (info.org !== o.org || info.x !== local.x || info.k !== local.k || info.n !== local.n)
    throw new Error(`Nút ở ${o.newNodeUrl} KHÔNG khớp (hỏi được: org=${info.org}, x=${info.x}; cần org=${o.org}, x=${local.x}). Không gỡ share khỏi máy này.`);
  const renamed = join(dir, `share.json.da-chuyen-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`);
  renameSync(share, renamed);
  const left = (ORGS as readonly string[]).filter((g) => existsSync(join(resolve(o.dataDir), 'nodes', g, 'share.json'))).length;
  return { renamed, localSharesLeft: left };
}

if (process.argv[1]?.endsWith('tach-nut.ts')) {
  const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
  const dataDir = arg('du-lieu') ?? 'data-research';
  const org = arg('org') ?? '';
  try {
    if (process.argv.includes('--xoa-khoi-may-nay')) {
      const url = arg('xac-nhan-nut-moi');
      if (!url) throw new Error('Thiếu --xac-nhan-nut-moi=https://địa-chỉ-nút-mới:cổng (công cụ phải hỏi được nút mới trước khi gỡ share ở đây)');
      const r = await retireLocalShare({ dataDir, org, newNodeUrl: url });
      console.log(`✓ Nút mới ở ${url} đúng là nút ${org}. Đã đổi tên share trên máy này thành ${r.renamed} (có thể đổi lại nếu cần).`);
      console.log(r.localSharesLeft > 1 ? `(!) Máy này vẫn giữ ${r.localSharesLeft} share: cần chuyển thêm để chỉ còn TỐI ĐA 1.` : `Máy này còn giữ ${r.localSharesLeft} share — đạt yêu cầu "tối đa 1".`);
      console.log('Nhớ đặt "nutTuXa" trong data-research\\cau-hinh-may-chu.json và khởi động lại máy chủ.');
    } else {
      const files = exportNodePackage({ dataDir, org, outDir: arg('dich') ?? `GoiNut-${org}`, storageUrl: arg('may-chu') ?? 'https://ĐIỀN-ĐỊA-CHỈ-MÁY-CHỦ:8443', port: arg('cong') ? Number(arg('cong')) : undefined, tlsP12: arg('p12'), tlsPassword: arg('mat-khau'), zones: arg('vung-mang'), useServerTls: process.argv.includes('--dung-tls-may-chu'), strict: process.argv.includes('--nut-doc-lap') });
      if (process.argv.includes('--dung-tls-may-chu') && !arg('p12')) console.log('(!) Gói chứa KHOÁ RIÊNG TLS của máy chủ chính: máy giữ nút giả mạo được máy chủ trước máy khách đã ghim CA. Chấp nhận được khi demo; triển khai thật hãy dùng chứng chỉ riêng cho từng nút (--p12).');
      console.log(`Đã tạo gói nút ${org} (${files.length} tệp) tại ${resolve(arg('dich') ?? `GoiNut-${org}`)} — đọc HUONG-DAN.txt trong đó.`);
      console.log('Gói chứa share và token riêng của nút: chép bằng USB, không gửi qua mạng/chat, xoá bản chép sau khi dùng.');
    }
  } catch (e) { console.error('LỖI: ' + (e instanceof Error ? e.message : String(e))); process.exit(1); }
}
