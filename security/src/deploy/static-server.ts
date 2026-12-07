// Phục vụ thư mục tĩnh (giao diện web) cho máy chủ nghiên cứu: chỉ cho mạng nội bộ, tiêu đề bảo mật, CSP tuỳ chọn, HTTPS + chuyển hướng HTTP→HTTPS, agent chống tấn công web.
// Tách khỏi research-server.ts (chạy ngay khi nạp) để KIỂM THỬ được: security/src/deploy/static-server.test.ts.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type RequestListener, type Server } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { extname, join } from 'node:path';
import { isLanPeer } from '../network/lan.js';
import type { WebGuard } from '../network/web-guard.js';
import { SECURITY_HEADERS } from './web-headers.js';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2',
};
export const isLoopback = (a: string) => a === '::1' || a.startsWith('127.') || a.startsWith('::ffff:127.');

export interface StaticOptions { csp?: string; tls?: { pfx: Buffer; passphrase: string }; httpsPort?: number; guard?: WebGuard }

/**
 * Có `tls` + `httpsPort`: người truy cập HTTP từ máy KHÁC (không phải chính máy chủ) bị chuyển hướng (308) sang HTTPS — nên mã JS của app không đi qua mạng dưới dạng
 * HTTP trần (khắc phục W3). Truy cập từ chính máy chủ (loopback) vẫn dùng HTTP được: lưu lượng nội bộ không qua mạng nên không bị nghe lén/sửa.
 */
export function makeStaticHandler(dir: string, o: StaticOptions, secure: boolean): RequestListener {
  return (req, res) => {
    const peer = req.socket.remoteAddress ?? '';
    const refused = o.guard?.check(peer, { method: req.method ?? 'GET', url: req.url ?? '/', headers: req.headers });
    if (refused) {
      res.writeHead(403, { 'content-type': 'application/json', ...SECURITY_HEADERS, ...(refused.retryAfterSeconds ? { 'retry-after': String(refused.retryAfterSeconds) } : {}) });
      res.end(JSON.stringify({ error: refused.code, retryAfterSeconds: refused.retryAfterSeconds }));
      return;
    }
    if (!isLanPeer(peer)) { res.writeHead(403).end('LAN_ONLY'); return; }
    if (!secure && o.tls && o.httpsPort && !isLoopback(peer)) {
      const host = (req.headers.host ?? 'localhost').replace(/:\d+$/, '');
      res.writeHead(308, { location: `https://${host}:${o.httpsPort}${req.url ?? '/'}`, 'cache-control': 'no-store' }).end();
      return;
    }
    // Địa chỉ dị dạng (vd `/%`) làm bộ giải mã ném lỗi; không bắt thì một yêu cầu làm sập cả tiến trình máy chủ.
    let p: string;
    try { p = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
    if (p === '/') p = '/index.html';
    const f = join(dir, p);
    if (!f.startsWith(dir) || !existsSync(f) || statSync(f).isDirectory()) { o.guard?.observeNotFound(peer); res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': MIME[extname(f)] ?? 'application/octet-stream', ...SECURITY_HEADERS, ...(o.csp ? { 'content-security-policy': o.csp } : {}) });
    createReadStream(f).pipe(res);
  };
}

export function serveStatic(dir: string, port: number, o: StaticOptions = {}): Server {
  const server = createServer(makeStaticHandler(dir, o, false)).listen(port, '0.0.0.0');
  if (o.tls && o.httpsPort) createHttps({ ...o.tls, minVersion: 'TLSv1.2' }, makeStaticHandler(dir, o, true)).listen(o.httpsPort, '0.0.0.0');
  return server;
}
