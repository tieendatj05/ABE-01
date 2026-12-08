// THỬ PHÁ HOẠI HEADER KHOÁ CHUNG (v3) bởi NGƯỜI ĐỌC HỢP LỆ — kiểm tra giả thuyết từ đọc mã: PUT /api/headers/{id} chỉ kiểm "policy mới là policy chuẩn của MỘT mục nào đó",
// không kiểm nó có phải policy chuẩn của CÁC BẢN GHI đang dùng header đó. HỒ SƠ GIẢ, máy chủ tạm.
//  W1  bác sĩ Mắt (người đọc hợp lệ của Hành chính) bọc lại header của lô Hành chính sang policy chuẩn của "lâm sàng Mắt" => bác sĩ Nhi (cũng hợp lệ) mất khả năng giải mã cả lô.
//      TRƯỚC KHI VÁ (đã chạy, tái hiện được): máy chủ trả OK; bác sĩ Nhi mở hồ sơ báo "Không có header khoá <id>". SAU KHI VÁ (LegacyBridge.validateHeaderRewrap): 403 POLICY_MISMATCH, Nhi vẫn mở được.
//  W2  header gửi lên mang nhãn epoch cũ bị từ chối EPOCH_STALE.
//  W3  đường bình thường vẫn chạy: sau khi epoch đổi, người đọc hợp lệ mở lô và header được bọc lại đúng cấu trúc (rewrapped = true).
//  W4  ghi đè bằng khoá bọc RÁC: TRƯỚC KHI VÁ máy chủ nhận cả khi chính sách không đổi (ghi 6 lần là mất bản gốc). Nay bị từ chối; chỉ còn khe ngay sau khi epoch đổi,
//      lúc đó agent giám sát toàn vẹn lần ra người ghi và đề xuất khôi phục, quản trị duyệt.
// Kết quả ghi ra .test-runs/abe-thuc-nghiem/pha-hoai-header.json.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rewrapKeyHeader } from '../abe/rw15.js';
import { versioned } from '../common/epoch.js';
import { DEMO_USERS, startResearchStack, type ResearchStack } from '../deploy/research-stack.js';
import { fakePatients } from '../research/fake-data.js';
import { MemoryDeviceKeyStore } from '../research/keys.js';
import { appPolicyString, type PolicyMatrix } from './app-policy.js';
import { MedClient, type RecordRow } from './medclient.js';

const JAR = existsSync(resolve('security/storage/target')) && readdirSync(resolve('security/storage/target')).some((f) => /^medabe-storage-.*\.jar$/.test(f));
const pw = (u: string): string => DEMO_USERS.find((x) => x.username === u)!.password;
const [A] = fakePatients(1, 4242);
const CCCD = A.hanhchinh.cccd, NAME = A.hanhchinh.hoTen;
let S: ResearchStack;
const stores = new Map<string, MemoryDeviceKeyStore>();                     // mỗi tài khoản một thiết bị (máy chủ giới hạn số thiết bị); phiên mới vẫn không có bộ nhớ đệm khoá
const login = (u: string) => MedClient.signIn(S.baseUrl, u, pw(u), stores.get(u) ?? stores.set(u, new MemoryDeviceKeyStore()).get(u)!, { fetch: S.fetch });
let qt: MedClient, td: MedClient, mat: MedClient;
let lamSangId = ''; let hcRow: RecordRow; let headerId = ''; let authorId = ''; let hcDek: Uint8Array;
const result: Record<string, unknown> = {
  cauHinh: { node: process.version, ghi: 'máy chủ thử cục bộ, hồ sơ giả' },
  truocKhiVa: { ngay: '2026-11-13', ketQuaMayChu: 'OK (được chấp nhận) — PUT /api/headers/{id} chỉ kiểm "policy mới là policy chuẩn của MỘT mục nào đó"', hauQua: 'bác sĩ Nhi mở hồ sơ Hành chính: "Không có header khoá <id>" (GET /api/headers lọc theo policy header mới)', phamVi: 'chỉ header chung v3 (lô nhập qua saveMany: Hành chính và dữ liệu nhập hàng loạt); bản ghi v2 đã bị chặn từ trước bởi checkPolicyString' },
};
const errOf = async (p: Promise<unknown>) => p.then(() => 'OK (được chấp nhận)', (e: Error) => String(e.message).slice(0, 160));

beforeAll(async () => {
  if (!JAR) return;
  S = await startResearchStack({ passwordIterations: 20000, legacyBridge: true });
  [qt, td, mat] = await Promise.all([login('quantri01'), login('tiepdon01'), login('bsmat01')]);
  await td.saveMany([{ patientCode: CCCD, type: 'hanhchinh', khoa: 'KSK', data: { hoTen: NAME, cccd: CCCD }, group: 'TRUONG-A' }]);
  await mat.saveRecord({ patientCode: CCCD, type: 'lamsang', khoa: 'Mat', data: { x: 1, canary: 'LAM-SANG-MAT' }, group: 'TRUONG-A' });
  hcRow = (await mat.listRecords(CCCD)).find((r) => r.type === 'hanhchinh')!;
  headerId = (hcRow.envelope as unknown as { headerId: string }).headerId;
  authorId = hcRow.authorUserId!;
}, 400_000);
afterAll(async () => {
  try { mkdirSync(resolve('.test-runs/abe-thuc-nghiem'), { recursive: true }); writeFileSync(resolve('.test-runs/abe-thuc-nghiem/pha-hoai-header.json'), JSON.stringify(result, null, 2)); } catch { /* bỏ qua */ }
  await S?.stop();
});

describe.skipIf(!JAR)('W1. Người đọc hợp lệ bọc lại header chung sang policy của mục khác', () => {
  it('trước: bác sĩ Nhi và bác sĩ Mắt đều mở được hồ sơ Hành chính (nhánh Role:BacSi)', async () => {
    const nhi = await login('bsnhi01');
    const rowN = (await nhi.listRecords(CCCD)).find((r) => r.type === 'hanhchinh')!;
    expect(((await nhi.openRecord(rowN))?.data as { hoTen?: string }).hoTen).toBe(NAME);
    expect(((await mat.openRecord(hcRow))?.data as { hoTen?: string }).hoTen).toBe(NAME);
    hcDek = (mat as unknown as { deks: Map<string, Uint8Array> }).deks.get(headerId)!;   // DEK mà người đọc hợp lệ nào cũng có sau khi mở
    expect(hcDek?.length).toBe(32);
  }, 300_000);

  it('tấn công: bác sĩ Mắt (hợp lệ) PUT header sang policy chuẩn "lâm sàng Mắt" (đúng epoch, đúng cú pháp, bọc ĐÚNG DEK) — máy chủ phải từ chối', async () => {
    const dir = await mat.epochs(); const v = (a: string) => versioned(a, dir);
    const m = JSON.parse((await mat.api<{ payload: string }>('GET', '/api/v2/policy')).payload).matrix as PolicyMatrix;
    const evil = appPolicyString(m, 'lamsang', ['Mat'], authorId, v);                      // policy chuẩn của MỘT mục khác, nhưng KHÔNG phải của Hành chính
    const cfg = await mat.config();
    const nh = await rewrapKeyHeader({ MED: cfg.pk }, evil, hcDek);
    const kq = await errOf(mat.api('PUT', `/api/headers/${headerId}`, nh));
    result.W1_tanCong = { policyDung: 'Author OR Role:TiepDon OR Role:BacSi ... (Hành chính)', policyGiaMao: evil.replace(/#\d{4}W\d{2}\.\d+/g, ''), ketQuaMayChu: kq };
    expect(kq).toMatch(/POLICY_MISMATCH|403/);
  }, 300_000);

  it('hậu quả (nếu tấn công thành công): bác sĩ Nhi hợp lệ mất khả năng giải mã cả lô; sau khi vá thì VẪN mở được', async () => {
    const nhi2 = await login('bsnhi01');                                                     // phiên mới, không dùng bộ nhớ đệm
    const row = (await nhi2.listRecords(CCCD)).find((r) => r.type === 'hanhchinh')!;
    let ket = 'MỞ ĐƯỢC';
    try { const o = await nhi2.openRecord(row); ket = o ? 'MỞ ĐƯỢC' : 'KHÔNG MỞ ĐƯỢC (null)'; } catch (e) { ket = 'KHÔNG MỞ ĐƯỢC: ' + String((e as Error).message).slice(0, 100); }
    result.W1_hauQua_BacSiNhi = ket;
    expect(ket).toBe('MỞ ĐƯỢC');
  }, 300_000);
});

describe.skipIf(!JAR)('W2. Quyền bọc lại và toàn vẹn dữ liệu mã hoá', () => {
  it('bác sĩ không đọc được header (TMH không có nhánh với policy Mắt) hoặc người dùng gửi header với policy cũ epoch đều bị từ chối', async () => {
    const dir = await mat.epochs();
    const cfg = await mat.config();
    const old = await rewrapKeyHeader({ MED: cfg.pk }, 'MED:Role:BacSi#2020W01.0 OR MED:Role:TiepDon#2020W01.0', hcDek);
    const kq = await errOf(mat.api('PUT', `/api/headers/${headerId}`, old));
    result.W2_epochCu = kq;
    expect(kq).toMatch(/EPOCH_STALE|409|POLICY_MISMATCH|403/);
    expect(dir.tag).toBeTruthy();
  }, 120_000);
});

describe.skipIf(!JAR)('W3. Đường bình thường không bị vá làm hỏng: sau khi epoch đổi, người đọc hợp lệ mở lô và header được bọc lại', () => {
  it('hạn chế một bác sĩ khác (tăng epoch Role:BacSi) → td mở hồ sơ → rewrapped = true và bác sĩ Mắt/Nhi vẫn mở được', async () => {
    const users = await qt.api<{ userId: string; username: string }[]>('GET', '/api/v2/admin/users');
    const victim = users.find((u) => u.username === 'bstmh01')!;
    const before = (await qt.epochs()).counters['MED:Role:BacSi'] ?? 0;
    await qt.api('POST', `/api/v2/admin/users/${victim.userId}/restrict`, { reason: 'Kiem thu bao ve header: tang epoch (GIA LAP)', rotateKeys: true, revokeSessions: true });
    const after = (await qt.epochs()).counters['MED:Role:BacSi'] ?? 0;
    expect(after).toBeGreaterThan(before);
    const tdNew = await login('tiepdon01');
    const row = (await tdNew.listRecords(CCCD)).find((r) => r.type === 'hanhchinh')!;
    const o = await tdNew.openRecord(row);
    expect((o?.data as { hoTen?: string }).hoTen).toBe(NAME);
    const matNew = await login('bsmat01'); const nhiNew = await login('bsnhi01');
    for (const c of [matNew, nhiNew]) { const r = (await c.listRecords(CCCD)).find((x) => x.type === 'hanhchinh')!; expect(((await c.openRecord(r))?.data as { hoTen?: string }).hoTen).toBe(NAME); }
    const mr = (await matNew.listRecords(CCCD)).find((r) => r.type === 'lamsang')!;
    const o2 = await matNew.openRecord(mr);
    expect((o2?.data as { canary?: string }).canary).toBe('LAM-SANG-MAT'); expect(o2?.rewrapped).toBe(true);   // ban ghi v2 cung duoc boc lai (tao prevEnvelope)
    lamSangId = mr.id;
    result.W3 = { epochTruoc: before, epochSau: after, tiepDonMoVaBocLai: o?.rewrapped, bacSiMatNhiVanMoDuoc: true };
    expect(o?.rewrapped).toBe(true);
  }, 400_000);
});

describe.skipIf(!JAR)('W4a. Người đọc hợp lệ GHI ĐÈ header bằng khoá bọc RÁC khi chính sách chưa đổi', () => {
  it('máy chủ TỪ CHỐI: cùng chính sách, bỏ nhãn epoch hoặc viết lệch nhãn đều không ghi được; bác sĩ Nhi vẫn mở được', async () => {
    const m2 = await login('bsmat01'); const row = (await m2.listRecords(CCCD)).find((r) => r.type === 'hanhchinh')!; await m2.openRecord(row);   // đảm bảo header ở epoch hiện hành
    const hdr = (await m2.api<{ id: string; policy: string; abe: Record<string, unknown>; wrapIv: string; wrappedDek: string }[]>('GET', `/api/headers?ids=${headerId}`))[0];
    expect(hdr?.id).toBe(headerId);
    const put = (policy: string) => errOf(m2.api('PUT', `/api/headers/${headerId}`, { policy, abe: { ...hdr.abe, policy }, wrapIv: hdr.wrapIv, wrappedDek: 'ab'.repeat(48) }));
    const cungChinhSach = await put(hdr.policy);
    const boNhan = await put(hdr.policy.replace(/#\d{4}W\d{2}\.\d+/g, ''));
    const nhanLech = await put(hdr.policy.replace(/(#\d{4}W\d{2}\.)(\d+)/g, '$10$2'));
    result.W4a_biTuChoi = { cungChinhSach, boNhan, nhanLech };
    expect(cungChinhSach).toMatch(/REWRAP_NOT_NEEDED|409/);
    expect(boNhan).toMatch(/EPOCH_STALE|409/);
    expect(nhanLech).toMatch(/EPOCH_STALE|409/);
    const nhi = await login('bsnhi01');
    const rowN = (await nhi.listRecords(CCCD)).find((r) => r.type === 'hanhchinh')!;
    expect(((await nhi.openRecord(rowN))?.data as { hoTen?: string }).hoTen).toBe(NAME);
  }, 300_000);
});

describe.skipIf(!JAR)('W4b. Khe còn lại: ngay sau khi epoch đổi, người đầu tiên bọc lại ghi khoá rác — agent lần ra và chờ quản trị duyệt', () => {
  interface Proposal { id: number; action: string; target: string; status: string; outcome?: string }
  interface Incident { kind: string; subject: string; suspect?: string; status: string }
  interface Board { proposals: Proposal[]; incidents: Incident[] }

  it('bác sĩ Nhi báo lỗi → có sự cố + đề xuất khôi phục; chưa duyệt thì chưa đổi gì; duyệt xong mở lại được; 2 người cùng báo thì đề xuất hạn chế người ghi', async () => {
    const users = await qt.api<{ userId: string; username: string }[]>('GET', '/api/v2/admin/users');
    const idOf = (name: string) => users.find((u) => u.username === name)!.userId;
    await qt.api('POST', `/api/v2/admin/users/${idOf('bsrhm01')}/restrict`, { reason: 'Kiem thu: tang epoch lan hai (GIA LAP)', rotateKeys: true, revokeSessions: true });

    const evil = await login('bsmat01');
    const m = JSON.parse((await evil.api<{ payload: string }>('GET', '/api/v2/policy')).payload).matrix as PolicyMatrix;
    const dir = await evil.epochs();
    const nh = await rewrapKeyHeader({ MED: (await evil.config()).pk }, appPolicyString(m, 'hanhchinh', [], authorId, (a) => versioned(a, dir)), crypto.getRandomValues(new Uint8Array(32)));
    expect(await errOf(evil.api('PUT', `/api/headers/${headerId}`, nh))).toMatch(/OK/);      // máy chủ không có khoá nên không biết đây là rác

    const mo = async (name: string) => {
      const c = await login(name);
      return c.openRecord((await c.listRecords(CCCD)).find((r) => r.type === 'hanhchinh')!);
    };
    await expect(mo('bsnhi01')).rejects.toThrow(/Giải mã thất bại/);
    const board = () => qt.api<Board>('GET', '/api/v2/admin/agents');
    let b = await board();
    expect(b.incidents).toContainEqual(expect.objectContaining({ kind: 'PHA_HOAI_KHOA', subject: `header:${headerId}`, suspect: idOf('bsmat01'), status: 'MO' }));
    const restore = b.proposals.find((p) => p.action === 'KHOI_PHUC_HEADER' && p.target === headerId && p.status === 'CHO_DUYET')!;
    expect(restore).toBeTruthy();
    expect(b.proposals.some((p) => p.action === 'HAN_CHE_TAI_KHOAN' && p.target === idOf('bsmat01'))).toBe(false);
    await expect(mo('tiepdon01')).rejects.toThrow(/Giải mã thất bại/);                       // chưa duyệt: vẫn hỏng
    b = await board();
    const restrict = b.proposals.find((p) => p.action === 'HAN_CHE_TAI_KHOAN' && p.target === idOf('bsmat01') && p.status === 'CHO_DUYET')!;
    expect(restrict).toBeTruthy();

    // Chỉ quản trị mới xem/duyệt được; thiếu lý do bị từ chối.
    const thuong = await login('bsnhi01');
    expect(await errOf(thuong.api('GET', '/api/v2/admin/agents'))).not.toMatch(/^OK/);
    expect(await errOf(thuong.api('POST', `/api/v2/admin/agents/proposals/${restore.id}/approve`, { note: 'toi tu duyet cho nhanh' }))).not.toMatch(/^OK/);
    expect(await errOf(thuong.api('POST', '/api/v2/admin/agents/stop', { stopped: true }))).not.toMatch(/^OK/);
    expect(await errOf(qt.api('POST', `/api/v2/admin/agents/proposals/${restore.id}/approve`, { note: 'ok' }))).toMatch(/REASON_REQUIRED|400/);

    const hist = await qt.api<{ lichSu: { thayBoi: string }[] }>('GET', `/api/v2/admin/headers/${headerId}/history`);
    expect(hist.lichSu[0].thayBoi).toBe(idOf('bsmat01'));
    const done = await qt.api<Proposal>('POST', `/api/v2/admin/agents/proposals/${restore.id}/approve`, { note: 'Da goi xac nhan voi hai nguoi bao loi' });
    expect(done.status).toBe('DA_THUC_HIEN');
    expect(((await mo('bsnhi01'))?.data as { hoTen?: string }).hoTen).toBe(NAME);
    expect((await board()).incidents.find((i) => i.subject === `header:${headerId}`)!.status).toBe('DONG');
    await qt.api('POST', `/api/v2/admin/agents/proposals/${restrict.id}/reject`, { note: 'Kiem thu: khong han che that' });

    const audit = (await qt.api<{ chain: { ok: boolean }; records: { actor: string; action: string; detail: string }[] }>('GET', '/api/v2/admin/audit?limit=500'));
    expect(audit.chain.ok).toBe(true);
    for (const action of ['v2.agent.approve', 'v2.agent.reject', 'v2.header.restore']) expect(audit.records.some((r) => r.action === action), action).toBe(true);
    const report = (await qt.api<{ markdown: string }>('GET', '/api/v2/admin/agents/report')).markdown;
    expect(report).toContain('Agent ứng phó');
    result.W4b_agent = { deXuatKhoiPhuc: done.outcome, bacSiNhiSauKhoiPhuc: 'MỞ ĐƯỢC' };
  }, 400_000);
});

describe.skipIf(!JAR)('W4c. Phong bì một bản ghi: quản trị khôi phục bản trước hoặc khoá GỐC', () => {
  it('người đọc hợp lệ vẫn mở được; người không phải quản trị không dùng được API', async () => {
    const m0 = await login('bsmat01');
    const denied = await errOf(m0.api('POST', `/api/v2/admin/records/${lamSangId}/restore-envelope`, { reason: 'khong phai quan tri' }));
    expect(denied).toMatch(/403|DENY/);
    const mo = async () => { const c = await login('bsmat01'); return c.openRecord((await c.listRecords(CCCD)).find((r) => r.id === lamSangId)!); };
    for (const index of [0, 1]) {
      await qt.api('POST', `/api/v2/admin/records/${lamSangId}/restore-envelope`, { index, reason: 'Khoi phuc khoa cua mot ban ghi (kiem thu GIA LAP)' });
      expect(((await mo())?.data as { canary?: string }).canary).toBe('LAM-SANG-MAT');
    }
    result.W4c_phongBiMotBanGhi = { nguoiKhacQuanTri: denied, sauKhoiPhuc: 'mở được (bản trước và khoá gốc)' };
  }, 300_000);
});
