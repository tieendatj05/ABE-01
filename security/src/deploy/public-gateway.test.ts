// Cổng lọc truy cập từ xa: không sập vì địa chỉ dị dạng, xoá header bí mật khách gửi lên, và có agent chống tấn công ở ngay cửa Internet.
import { createServer, request, type IncomingHttpHeaders, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWebGuard, type GuardEvent } from '../network/web-guard.js';
import { startPublicGateway } from './public-gateway.js';

let upstream: Server, gateway: Server;
let seen: IncomingHttpHeaders = {};
const events: GuardEvent[] = [];
const port = (s: Server) => (s.address() as { port: number }).port;
const listening = (s: Server) => new Promise<void>((r) => (s.listening ? r() : s.once('listening', () => r())));

beforeAll(async () => {
  upstream = createServer((req, res) => { seen = req.headers; res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}'); }).listen(0, '127.0.0.1');
  await listening(upstream);
  gateway = startPublicGateway({ port: 0, springPort: port(upstream), nodePorts: {}, guard: createWebGuard({ report: async (e) => { events.push(e); return true; } }) });
  await listening(gateway);
});
afterAll(() => { gateway.close(); upstream.close(); });

/** Gửi đường dẫn NGUYÊN VĂN (fetch sẽ tự chuẩn hoá nên không dùng được cho đường dẫn dị dạng). */
const send = (path: string, headers: Record<string, string> = {}, method = 'GET') => new Promise<{ status: number; body: string }>((resolve, reject) => {
  request({ host: '127.0.0.1', port: port(gateway), path, method, headers }, (res) => {
    let body = '';
    res.on('data', (c) => (body += c));
    res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
  }).on('error', reject).end();
});

describe('cổng lọc truy cập từ xa', () => {
  it('địa chỉ dị dạng không làm sập cổng', async () => {
    expect((await send('//[')).status).toBe(400);
    expect((await send('/api/config')).status).toBe(200);
  });
  it('xoá mọi header bí mật khách gửi lên, tự đặt IP khách thật', async () => {
    await send('/api/events', { 'x-service-token': 'a', 'x-admin-token': 'b', 'x-node-token': 'c', 'x-node-org': 'SoYTe', 'x-medabe-client-ip': '127.0.0.1', 'cf-connecting-ip': '203.0.113.7' }, 'POST');
    for (const k of ['x-service-token', 'x-admin-token', 'x-node-token', 'x-node-org']) expect(seen[k], k).toBeUndefined();
    expect(seen['x-medabe-client-ip']).toBe('203.0.113.7');
  });
  it('bot dò tìm từ Internet bị phát hiện, báo về máy chủ và bị khoá theo IP thật; người khác không ảnh hưởng', async () => {
    const bot = { 'cf-connecting-ip': '203.0.113.50' };
    expect((await send('/.env', bot)).status).toBe(403);
    expect(events.map((e) => [e.type, e.subject])).toEqual([['WEB_IP_BLOCKED', '203.0.113.50'], ['WEB_ATTACK', '203.0.113.50']]);
    expect((await send('/api/config', bot)).body).toContain('IP_BLOCKED');
    expect((await send('/api/config', { 'cf-connecting-ip': '203.0.113.51' })).status).toBe(200);
  });
});
