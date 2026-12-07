// Token RIÊNG của nút (HMAC từ token dịch vụ) trên Spring thật: đủ để đổi vé/báo sự kiện của ĐÚNG org, không đủ cho việc nội bộ khác của token dịch vụ chính.
// Cần jar: (cd security/storage && ./mvnw -DskipTests package).
import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { nodeToken } from '../authority/node-token.js';
import { startResearchStack, type ResearchStack } from '../deploy/research-stack.js';

const JAR = existsSync(resolve('security/storage/target')) && readdirSync(resolve('security/storage/target')).some((f) => /^medabe-storage-.*\.jar$/.test(f));
let S: ResearchStack;
beforeAll(async () => { if (JAR) S = await startResearchStack({ passwordIterations: 20000 }); }, 300_000);
afterAll(async () => { await S?.stop(); });

const post = (path: string, headers: Record<string, string>, body: unknown) => S.fetch(S.baseUrl + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const node = (org: string, token = nodeToken(S.serviceToken, org)) => ({ 'x-node-org': org, 'x-node-token': token });
const JTI = 'a'.repeat(32), SIG = 'b'.repeat(128);

describe.skipIf(!JAR)('token riêng của nút cấp khoá', () => {
  it('đổi vé: token đúng của org đó được chấp nhận (tới bước tra vé ⇒ 404 TICKET_UNKNOWN)', async () => {
    const r = await post('/api/v2/internal/tickets/redeem', node('SoYTe'), { jti: JTI, org: 'SoYTe', sig: SIG });
    expect(r.status).toBe(404);
    expect(((await r.json()) as { error: string }).error).toBe('TICKET_UNKNOWN');
  });
  it('nút bị chiếm KHÔNG đổi vé thay nút khác: token của SoYTe + org=BenhVien ⇒ 403 NODE_ORG_MISMATCH', async () => {
    const r = await post('/api/v2/internal/tickets/redeem', node('SoYTe'), { jti: JTI, org: 'BenhVien', sig: SIG });
    expect(r.status).toBe(403);
    expect(((await r.json()) as { error: string }).error).toBe('NODE_ORG_MISMATCH');
  });
  it('token sai / của org khác / không có ⇒ 401', async () => {
    for (const h of [node('SoYTe', 'c'.repeat(64)), node('SoYTe', nodeToken(S.serviceToken, 'BenhVien')), node('SoYTe', nodeToken('khong-phai-token-dich-vu', 'SoYTe')), {}])
      expect((await post('/api/v2/internal/tickets/redeem', h, { jti: JTI, org: 'SoYTe', sig: SIG })).status).toBe(401);
  });
  it('token riêng KHÔNG dùng được cho việc nội bộ khác của token dịch vụ (đổi địa chỉ truy cập từ xa, đọc bằng chứng thô)', async () => {
    expect((await post('/api/v2/internal/remote/url', node('SoYTe'), { url: 'https://gia-mao.example' })).status).toBe(401);
    expect((await S.fetch(`${S.baseUrl}/api/v2/evidence/raw?mode=abe`, { headers: node('SoYTe') })).status).toBe(401);
    // token dịch vụ chính vẫn dùng được như cũ
    expect((await S.fetch(`${S.baseUrl}/api/v2/evidence/raw?mode=abe`, { headers: { 'x-service-token': S.serviceToken } })).status).toBe(200);
  });
  it('báo sự kiện: token riêng được nhận và NGUỒN bị ép thành node:<org> (không giả sự kiện của nút khác)', async () => {
    const r = await post('/api/events', node('SoYTe'), { source: 'node:BenhVien', type: 'KIEM_THU_NUT', severity: 'INFO', detail: 'thu token rieng' });
    expect(r.status).toBe(200);
    const bad = await post('/api/events', node('SoYTe', 'd'.repeat(64)), { source: 'node:SoYTe', type: 'KIEM_THU_NUT', severity: 'INFO', detail: 'x' });
    expect([401, 403]).toContain(bad.status);
  });
});
