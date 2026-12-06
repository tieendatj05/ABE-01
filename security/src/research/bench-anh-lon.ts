// Đo chi phí lưu/mở ảnh gốc THEO KÍCH THƯỚC qua hệ thống thật (Spring + 3 nút + máy khách MedClient/ABE), dùng chính saveImage/openImage của app.
//   npx tsx security/src/research/bench-anh-lon.ts      → in bảng + ghi NGHIEN_CUU_CPABE/benchmark-anh-lon.json
// Giới hạn app: ảnh gốc ≤ MAX_ORIGINAL_BYTES (6 MiB); ảnh to hơn (DICOM nhiều lát) đi theo từng lát. Byte ảnh gốc là dữ liệu ngẫu nhiên (app không giải mã nội dung gốc, chỉ băm SHA-256 + mã hoá),
// nên thời gian chỉ phản ánh mật mã + base64 + JSON + HTTP loopback, KHÔNG phản ánh giải mã PNG/JPEG hay độ trễ mạng thật. Một máy, loopback.
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, totalmem } from 'node:os';
import { join, resolve } from 'node:path';
import { MedClient } from '../client/medclient.js';
import { MAX_ORIGINAL_BYTES, openImage, saveImage } from '../client/imaging.js';
import { DEMO_USERS, startResearchStack } from '../deploy/research-stack.js';
import { makePhantom } from './fake-image.js';
import { MemoryDeviceKeyStore } from './keys.js';

const N = Number(process.env.BENCH_N ?? 5);
const MIB = 1024 * 1024;
const SIZES = [0.001, 0.25, 1, 3, 6].map((m) => Math.min(MAX_ORIGINAL_BYTES, Math.round(m * MIB)));
const pw = (u: string) => DEMO_USERS.find((x) => x.username === u)!.password;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const r1 = (x: number) => +x.toFixed(1);

const rnd = (n: number): Uint8Array => { const b = new Uint8Array(n); for (let o = 0; o < n; o += 65536) crypto.getRandomValues(b.subarray(o, Math.min(n, o + 65536))); return b; };
async function aesOnly(n: number): Promise<number> {
  const key = await crypto.subtle.importKey('raw', rnd(32) as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const pt = rnd(n), iv = rnd(12);
  const t = performance.now();
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, pt as BufferSource);
  await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, ct);
  return performance.now() - t;
}

const stack = await startResearchStack({ passwordIterations: 20_000, legacyBridge: true });
const out: Record<string, unknown> = {
  dieuKien: {
    node: process.version, os: `${platform()} ${release()}`, cpu: cpus()[0]?.model, ram_GB: +(totalmem() / 2 ** 30).toFixed(1), mauMoiO: N,
    ghiChu: 'Một máy, loopback; Spring + 3 nút + máy khách cùng máy; byte ảnh gốc ngẫu nhiên; giới hạn ảnh gốc của app = ' + MAX_ORIGINAL_BYTES + ' byte. Không gồm giải mã PNG/JPEG và độ trễ mạng thật.',
  },
};
try {
  const author = await MedClient.signIn(stack.baseUrl, 'nhaplieu01', pw('nhaplieu01'), new MemoryDeviceKeyStore(), { fetch: stack.fetch });
  const phantom = makePhantom(0);
  const rect = { x: 0, y: 0, w: phantom.w, h: 16 };
  const rows: unknown[] = [];
  let patient = 0;
  const pc = () => '99900099' + String(++patient).padStart(4, '0');
  // khởi động nguội: một lần ghi + đọc nhỏ để nạp cấu hình/khoá, không tính vào số đo
  { const code = pc(); const s = await saveImage(author, { patientCode: code, original: { mime: 'image/png', bytes: rnd(1024) }, pixels: phantom, regions: [{ rect, khoas: ['RHM'] }] }); void s; }
  for (const size of SIZES) {
    const save: number[] = [], open: number[] = [], raw: number[] = [];
    for (let i = 0; i < N; i++) {
      const code = pc(); const bytes = rnd(size);
      const t0 = performance.now();
      const saved = await saveImage(author, { patientCode: code, original: { mime: 'image/png', bytes }, pixels: phantom, regions: [{ rect, khoas: ['RHM'] }] });
      save.push(performance.now() - t0);
      const list = (await author.listRecords(code)).filter((r) => r.refId === saved.imageId);
      const t1 = performance.now();
      const v = await openImage(author, list);
      open.push(performance.now() - t1);
      if (!v?.original || v.original.bytes.length !== size) throw new Error('Đọc lại không khớp kích thước ảnh gốc');
      raw.push(await aesOnly(size));
    }
    rows.push({ kichThuocByte: size, kichThuocMiB: +(size / MIB).toFixed(3), luuAnh_ms: r1(median(save)), moAnh_ms: r1(median(open)), aesGcmThuan_ms: r1(median(raw)) });
  }
  out.ketQua = rows;
  const base = rows[0] as { luuAnh_ms: number; moAnh_ms: number };
  out.nhanXet = {
    chiPhiCoDinh_ms: { luu: base.luuAnh_ms, mo: base.moAnh_ms, ghiChu: 'đo với ảnh ~1 KB: gần như toàn bộ là ABE (bọc khoá, xin khoá, chữ ký) + HTTP, không phụ thuộc kích thước' },
  };
  const dir = resolve('NGHIEN_CUU_CPABE'); mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'benchmark-anh-lon.json'), JSON.stringify(out, null, 2) + '\n');
  console.log('Kích thước (MiB) | Lưu ảnh (ms) | Mở ảnh (ms) | AES-GCM thuần mã+giải (ms)');
  for (const r of rows as { kichThuocMiB: number; luuAnh_ms: number; moAnh_ms: number; aesGcmThuan_ms: number }[]) console.log(`${String(r.kichThuocMiB).padStart(15)} | ${String(r.luuAnh_ms).padStart(12)} | ${String(r.moAnh_ms).padStart(11)} | ${String(r.aesGcmThuan_ms).padStart(10)}`);
} finally {
  await stack.stop();
}
