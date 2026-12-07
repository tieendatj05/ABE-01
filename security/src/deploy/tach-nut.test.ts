// Gói nút (tach-nut.ts): kiểm các phần KHÔNG cần dựng máy chủ — vùng mạng, kho TLS của máy chủ, bản Linux, trích dẫn shell.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { nodeToken } from '../authority/node-token.js';
import { exportNodePackage } from './tach-nut.js';

let root: string, dataDir: string;
const TOKEN = "to'ken $x \"q\" ;&";

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'tach-nut-'));
  dataDir = join(root, 'data');
  for (const d of ['nodes/SoYTe', 'dealer', 'tls']) mkdirSync(join(dataDir, d), { recursive: true });
  writeFileSync(join(dataDir, 'nodes/SoYTe/share.json'), '{"x":2,"k":2,"n":3}');
  writeFileSync(join(dataDir, 'dealer/index-key.txt'), 'idx');
  writeFileSync(join(dataDir, 'tls/ca.pem'), 'CA');
  writeFileSync(join(dataDir, 'secrets.json'), JSON.stringify({ serviceToken: TOKEN }));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const make = (name: string, extra: Partial<Parameters<typeof exportNodePackage>[0]> = {}) => {
  const outDir = join(root, name);
  exportNodePackage({ dataDir, org: 'SoYTe', outDir, storageUrl: 'https://100.64.0.1:8443/', ...extra });
  return { cmd: readFileSync(join(outDir, 'chay-nut.cmd'), 'utf8'), sh: readFileSync(join(outDir, 'chay-nut.sh'), 'utf8'), guide: readFileSync(join(outDir, 'HUONG-DAN.txt'), 'utf8'), outDir };
};

describe('gói nút: bản Linux/macOS', () => {
  it('chay-nut.sh dùng LF, bọc nháy an toàn token/mật khẩu có ký tự đặc biệt, cùng biến môi trường với bản .cmd', () => {
    const p12 = join(root, 'x.p12'); writeFileSync(p12, 'p12');
    const { sh, cmd } = make('co-tls', { tlsP12: p12, tlsPassword: "mat'khau $1" });
    expect(sh).not.toContain('\r');
    expect(sh.startsWith('#!/usr/bin/env bash\n')).toBe(true);
    expect(sh).toContain(`export MEDABE_NODE_TOKEN='${nodeToken(TOKEN, 'SoYTe')}'`);                   // token RIÊNG của nút (hex), không phải token dịch vụ
    expect(sh).not.toContain('MEDABE_SERVICE_TOKEN'); expect(cmd).not.toContain('MEDABE_SERVICE_TOKEN');
    expect(sh).not.toContain('ken $x');                                                                  // token dịch vụ gốc không nằm trong gói
    expect(sh).toContain(`export TLS_PASSWORD='mat'\\''khau $1'`);
    expect(sh).toContain('export STORAGE_URL=\'https://100.64.0.1:8443\'');             // bỏ dấu / cuối
    for (const v of ['NODE_ORG=SoYTe', 'NODE_PORT=9102', 'CA_FILE=', 'node-server.ts']) { expect(sh).toContain(v); expect(cmd).toContain(v); }
  });
});

describe('gói nút: vùng mạng (--vung-mang)', () => {
  it('ghi MEDABE_NETWORK_ZONES + SAME_SUBNET vào cả hai script và nhắc máy chủ chính đặt cùng biến', () => {
    const { sh, cmd, guide } = make('zones', { zones: 'TAILSCALE:100.64.0.0/10' });
    expect(cmd).toContain('set MEDABE_NETWORK_ZONES=TAILSCALE:100.64.0.0/10');
    expect(cmd).toContain('set MEDABE_NETWORK_SAME_SUBNET=true');
    expect(sh).toContain("export MEDABE_NETWORK_ZONES='TAILSCALE:100.64.0.0/10'");
    expect(sh).toContain('export MEDABE_NETWORK_SAME_SUBNET=true');
    expect(guide).toContain('CHỦ CHÍNH cũng phải đặt cùng biến');
  });
  it('không đặt vùng thì không ghi biến, nhưng hướng dẫn cảnh báo về 403 LAN_ONLY khi dùng VPN/mạng ảo', () => {
    const { sh, cmd, guide } = make('khong-zones');
    expect(cmd).not.toContain('MEDABE_NETWORK_ZONES'); expect(sh).not.toContain('MEDABE_NETWORK_ZONES');
    expect(guide).toContain('LAN_ONLY');
  });
  it('vùng sai định dạng bị từ chối ngay, không sinh gói', () => {
    expect(() => make('zones-sai', { zones: '100.64.0.0/10' })).toThrow(/MEDABE_NETWORK_ZONES/);
    expect(() => make('zones-sai2', { zones: 'TS:100.64.0.0/99' })).toThrow(/MEDABE_NETWORK_ZONES/);
  });
});

describe('gói nút: nút độc lập (--nut-doc-lap, vá W9)', () => {
  it('bật NODE_STRICT_GRANTS trong cả hai script; token quản trị KHÔNG được ghi sẵn (bản .sh bắt buộc đặt ≥ 16 ký tự, bản .cmd chặn giá trị mẫu)', () => {
    const { sh, cmd, guide } = make('doc-lap', { strict: true });
    expect(cmd).toContain('set NODE_STRICT_GRANTS=1');
    expect(sh).toContain('export NODE_STRICT_GRANTS=1');
    expect(cmd).toContain('if "%NODE_ADMIN_TOKEN%"=="DIEN-TOKEN-QUAN-TRI-NUT-TU-DAT"');
    expect(sh).toContain('"${#NODE_ADMIN_TOKEN}" -ge 16');
    expect(sh).not.toContain("export NODE_ADMIN_TOKEN='");                            // .sh chỉ đọc biến có sẵn, không nhúng token
    expect(guide).toContain('nut-duyet.ts');
    expect(guide).toContain('NODE_ADMIN_TOKEN');
  });
  it('không bật thì không có biến nào của chế độ độc lập', () => {
    const { sh, cmd } = make('khong-doc-lap');
    for (const s of [sh, cmd]) { expect(s).not.toContain('NODE_STRICT_GRANTS'); expect(s).not.toContain('NODE_ADMIN_TOKEN'); }
  });
});

describe('gói nút: dùng kho TLS của máy chủ chính (--dung-tls-may-chu)', () => {
  it('thiếu kho TLS thì báo lỗi rõ ràng', () => {
    expect(() => make('tls-thieu', { useServerTls: true })).toThrow(/chưa có kho TLS/);
  });
  it('có kho TLS: chép server.p12 và lấy mật khẩu từ tls.json vào script', () => {
    writeFileSync(join(dataDir, 'tls/server.p12'), 'SERVERP12');
    writeFileSync(join(dataDir, 'tls/tls.json'), JSON.stringify({ sans: [], password: 'abc123def' }));
    const { sh, cmd, outDir } = make('tls-may-chu', { useServerTls: true });
    expect(readFileSync(join(outDir, 'nut-tls.p12'), 'utf8')).toBe('SERVERP12');
    expect(sh).toContain("export TLS_PASSWORD='abc123def'");
    expect(cmd).toContain('set TLS_PASSWORD=abc123def');
  });
});
