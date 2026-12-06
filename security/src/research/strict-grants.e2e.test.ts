// W9 trên HỆ THỐNG THẬT: Spring (HTTPS) + 3 nút ở chế độ độc lập (strictGrants). Backend vẫn đánh giá ABAC như cũ, nhưng NÚT không tin nó:
// người dùng hợp lệ vẫn không nhận được khoá cho tới khi quản trị CỦA NÚT duyệt, và cần ≥ 2 nút (ngưỡng 2/3) đồng ý.
// Cần jar: (cd security/storage && ./mvnw -DskipTests package).
import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_USERS, startResearchStack, type ResearchStack } from '../deploy/research-stack.js';
import { ResearchClient } from './client.js';
import { MemoryDeviceKeyStore } from './keys.js';

const pexec = promisify(execFile);
const JAR = existsSync(resolve('security/storage/target')) && readdirSync(resolve('security/storage/target')).some((f) => /^medabe-storage-.*\.jar$/.test(f));
const pw = (u: string) => DEMO_USERS.find((x) => x.username === u)!.password;

let S: ResearchStack;
let nhi: ResearchClient, mat: ResearchClient;
const client = () => new ResearchClient({ baseUrl: S.baseUrl, fetch: S.fetch, store: new MemoryDeviceKeyStore(), pin: { registryPk: S.registryPk, abePkSha256: S.abePkSha256 } });

/** Gọi API quản trị CỦA MỘT NÚT (token riêng của nút, không liên quan token backend). */
const nodeAdmin = async (org: string, path: string, method = 'GET', body?: unknown) => {
  const r = await S.fetch(`${S.nodeUrls[org]}${path}`, { method, headers: { 'x-admin-token': S.nodeAdminTokens[org], 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: (await r.json()) as Record<string, any> };
};
const pendingOf = async (org: string, userId: string) => ((await nodeAdmin(org, '/admin/pending')).body.pending as { id: string; userId: string | null; why: string[] }[]).filter((p) => p.userId === userId);
const approve = async (org: string, userId: string) => {
  const ps = await pendingOf(org, userId);
  expect(ps.length).toBeGreaterThan(0);
  for (const p of ps) expect((await nodeAdmin(org, `/admin/pending/${p.id}/approve`, 'POST', {})).status).toBe(200);
};

beforeAll(async () => {
  if (!JAR) return;
  S = await startResearchStack({ passwordIterations: 20000, nodeHost: 'localhost', strictGrants: true });
  nhi = client(); mat = client();
  await Promise.all([nhi.signIn('bsnhi01', pw('bsnhi01')), mat.signIn('bsmat01', pw('bsmat01'))]);
}, 300_000);
afterAll(async () => { await S?.stop(); });

describe.skipIf(!JAR)('W9 — nút độc lập (strictGrants) trên hệ thống thật', () => {
  it('đăng nhập hợp lệ + backend cho phép NHƯNG chưa nút nào duyệt ⇒ không có khoá; mỗi nút ghi yêu cầu NEW_IDENTITY chờ duyệt', async () => {
    await expect(nhi.patientRef('abe', '999000000001')).rejects.toThrow(/0\/2 nút/);
    for (const org of ['BenhVien', 'SoYTe', 'DienThoai']) {
      const ps = await pendingOf(org, nhi.me!.userId);
      expect(ps).toHaveLength(1);
      expect(ps[0].why).toContain('NEW_IDENTITY');
    }
  }, 120_000);

  it('chỉ 1/3 nút duyệt vẫn KHÔNG đủ ngưỡng 2/3; duyệt thêm nút thứ hai ⇒ nhận được khoá (chỉ mục mù) — "hai nút phải đồng ý" có nghĩa thật', async () => {
    await approve('BenhVien', nhi.me!.userId);
    await expect(nhi.patientRef('abe', '999000000001')).rejects.toThrow(/1\/2 nút/);
    await approve('SoYTe', nhi.me!.userId);
    await expect(nhi.patientRef('abe', '999000000001')).resolves.toMatch(/^[0-9a-f]{32}$/);
  }, 180_000);

  it('quyền duyệt gắn với TỪNG NGƯỜI: duyệt bsnhi01 không mở khoá cho bsmat01', async () => {
    await expect(mat.patientRef('abe', '999000000001')).rejects.toThrow(/nút/);
    expect(await pendingOf('BenhVien', mat.me!.userId)).toHaveLength(1);
  }, 120_000);

  it('THIẾT BỊ MỚI của người đã được duyệt vẫn phải chờ duyệt (khoá thiết bị được ghim ở nút), ghi nhận là NEW_DEVICE', async () => {
    const fresh = client(); await fresh.signIn('bsnhi01', pw('bsnhi01'));
    await expect(fresh.patientRef('abe', '999000000001')).rejects.toThrow(/nút/);
    const ps = await pendingOf('BenhVien', nhi.me!.userId);
    expect(ps.some((p) => p.why.includes('NEW_DEVICE'))).toBe(true);
  }, 120_000);

  it('CLI nut-duyet.ts của quản trị nút: liệt kê → duyệt → xem sổ → thu hồi, qua HTTPS với CA ghim và token riêng của nút', async () => {
    // Phải chạy bất đồng bộ: các nút nằm ngay trong tiến trình này, chặn event loop sẽ làm CLI không có ai trả lời.
    const run = async (...a: string[]) => (await pexec(process.execPath, ['--import', 'tsx', 'security/src/deploy/nut-duyet.ts', `--nut=${S.nodeUrls.BenhVien}`, `--ca=${S.caFile}`, ...a], { env: { ...process.env, NODE_ADMIN_TOKEN: S.nodeAdminTokens.BenhVien, NODE_DISABLE_COMPILE_CACHE: '1' } })).stdout;
    const uid = mat.me!.userId;
    const list = await run('danh-sach');
    const line = list.split(/\r?\n/).find((l) => l.includes(uid));
    expect(line).toBeTruthy();
    expect(line).toContain('NEW_IDENTITY');
    const id = line!.split(/\s+/)[0];
    expect(await run('duyet', id)).toContain('Đã duyệt');
    const so = (await run('so')).split(/\r?\n/).find((l) => l.includes(uid));
    expect(so).toBeTruthy();
    const gidRef = /gid=([0-9a-f]+)…/.exec(so!)![1];
    expect(await run('thu-hoi', gidRef)).toContain('Đã thu hồi');
    expect((await run('so')).includes(uid)).toBe(false);
    // Sai token ⇒ CLI báo lỗi 401 và thoát khác 0.
    await expect(pexec(process.execPath, ['--import', 'tsx', 'security/src/deploy/nut-duyet.ts', `--nut=${S.nodeUrls.BenhVien}`, `--ca=${S.caFile}`, '--token=khong-dung-khong-dung-0000', 'so'], { env: { ...process.env, NODE_DISABLE_COMPILE_CACHE: '1' } })).rejects.toThrow(/401/);
  }, 120_000);
});
