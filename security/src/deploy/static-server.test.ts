// Kiểm thử bộ phục vụ tĩnh của app web: chuyển hướng HTTP→HTTPS cho máy khác, tiêu đề bảo mật/CSP, không HSTS, chỉ mạng nội bộ, chống đi ra ngoài thư mục.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http';
import { describe, expect, it } from 'vitest';
import { createWebGuard } from '../network/web-guard.js';
import { makeStaticHandler } from './static-server.js';
import { WEB_CSP } from './web-headers.js';

const dir = mkdtempSync(join(tmpdir(), 'medabe-static-'));
writeFileSync(join(dir, 'index.html'), '<!doctype html><title>x</title>');
const tls = { pfx: Buffer.alloc(0), passphrase: '' };      // chỉ cần có mặt để bật chế độ chuyển hướng; không dùng để bắt tay TLS trong test này

function call(h: ReturnType<typeof makeStaticHandler>, peer: string, url = '/', host = '192.168.1.2:5180') {
  return new Promise<{ status: number; headers: OutgoingHttpHeaders; body: string }>((resolve) => {
    const out = { status: 0, headers: {} as OutgoingHttpHeaders, body: '' };
    const res = Object.assign(new PassThrough(), { writeHead(s: number, hd?: OutgoingHttpHeaders) { out.status = s; out.headers = hd ?? {}; return this; } });
    res.on('data', (c: Buffer) => { out.body += c.toString(); });
    res.on('finish', () => resolve(out)); res.on('end', () => resolve(out));
    h({ socket: { remoteAddress: peer }, headers: { host }, url } as unknown as IncomingMessage, res as unknown as ServerResponse);
    if (out.status && out.status !== 200) setImmediate(() => res.end());
  });
}

describe('phục vụ app web: HTTPS + tiêu đề bảo mật', () => {
  const http = makeStaticHandler(dir, { csp: WEB_CSP, tls, httpsPort: 5443 }, false);
  const https = makeStaticHandler(dir, { csp: WEB_CSP, tls, httpsPort: 5443 }, true);

  it('máy KHÁC trong mạng mở HTTP → bị chuyển hướng 308 sang HTTPS (giữ đường dẫn)', async () => {
    const r = await call(http, '192.168.1.50', '/assets/app.js?v=1', '192.168.1.2:5180');
    expect(r.status).toBe(308);
    expect(r.headers.location).toBe('https://192.168.1.2:5443/assets/app.js?v=1');
  });
  it('chính máy chủ (loopback IPv4 / IPv6 / ánh xạ) vẫn dùng HTTP được và nhận đủ tiêu đề bảo mật + CSP', async () => {
    for (const peer of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) {
      const r = await call(http, peer, '/', 'localhost:5180');
      expect(r.status).toBe(200);
      expect(r.body).toContain('<title>x</title>');
      expect(r.headers['content-security-policy']).toBe(WEB_CSP);
      expect(r.headers['x-frame-options']).toBe('DENY');
      expect(r.headers['x-content-type-options']).toBe('nosniff');
      expect(r.headers['referrer-policy']).toBe('no-referrer');
    }
  });
  it('KHÔNG gửi HSTS (HSTS theo tên máy sẽ ép cả http://localhost:5174/5175/5180 sang https và làm hỏng chúng)', async () => {
    const r = await call(https, '192.168.1.50', '/');
    expect(r.headers['strict-transport-security']).toBeUndefined();
  });
  it('cổng HTTPS: máy khác trong mạng được phục vụ thẳng, không chuyển hướng vòng', async () => {
    const r = await call(https, '192.168.1.50', '/');
    expect(r.status).toBe(200);
  });
  it('ngoài mạng nội bộ → 403 LAN_ONLY (cả HTTP lẫn HTTPS)', async () => {
    expect((await call(http, '8.8.8.8')).status).toBe(403);
    expect((await call(https, '8.8.8.8')).status).toBe(403);
  });
  it('không đi ra ngoài thư mục gốc (../) và thư mục/tệp không có → 404', async () => {
    expect((await call(http, '127.0.0.1', '/../package.json')).status).toBe(404);
    expect((await call(http, '127.0.0.1', '/khong-co.js')).status).toBe(404);
  });
  it('địa chỉ dị dạng → 400, KHÔNG ném lỗi làm sập tiến trình máy chủ', async () => {
    for (const url of ['/%', '/%c0%ae', '//[']) expect((await call(http, '127.0.0.1', url)).status, url).toBe(400);
  });
  it('có agent chống tấn công: dò tìm tệp nhạy cảm bị 403 và máy đó bị khoá, máy khác không ảnh hưởng', async () => {
    const guarded = makeStaticHandler(dir, { guard: createWebGuard() }, true);
    expect((await call(guarded, '192.168.1.60', '/.env')).status).toBe(403);
    const sau = await call(guarded, '192.168.1.60', '/');
    expect(sau.status).toBe(403);
    expect(sau.body).toContain('IP_BLOCKED');
    expect((await call(guarded, '192.168.1.61', '/')).status).toBe(200);
  });
  it('các thư mục tĩnh KHÔNG cấu hình TLS (trang đối chiếu, app tra cứu) vẫn phục vụ HTTP cho máy khác như cũ', async () => {
    const plain = makeStaticHandler(dir, {}, false);
    const r = await call(plain, '192.168.1.50');
    expect(r.status).toBe(200);
    expect(r.headers['content-security-policy']).toBeUndefined();
    expect(r.headers['x-frame-options']).toBe('DENY');
  });
});
