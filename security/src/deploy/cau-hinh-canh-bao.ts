// CẤU HÌNH NƠI NHẬN CẢNH BÁO KHẨN của agent an ninh (lưu vào data-research/cau-hinh-may-chu.json, mục canhBao).
//   npm run canhbao:cauhinh                       Nhận trên ĐIỆN THOẠI qua Telegram (hỏi token bot, tự tìm cuộc trò chuyện của bạn, gửi tin thử)
//   npm run canhbao:cauhinh -- --webhook <url>    Gửi vào Slack/Discord
//   npm run canhbao:cauhinh -- --thu              Gửi tin thử bằng cấu hình đang lưu
//   npm run canhbao:cauhinh -- --xoa              Xoá Telegram và webhook
// Khởi động lại máy chủ sau khi đổi cấu hình. Tin cảnh báo chỉ gồm loại sự cố, IP nguồn và giờ; KHÔNG chứa dữ liệu bệnh nhân.
// Token bot là bí mật: tệp cấu hình nằm trong data-research/ (không đưa lên Git).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';

const dataDir = resolve(process.env.RESEARCH_DATA_DIR ?? 'data-research');
const file = join(dataDir, 'cau-hinh-may-chu.json');
const API = (process.env.MEDABE_ALERT_TELEGRAM_API ?? 'https://api.telegram.org').replace(/\/+$/, '');

interface CanhBao { popup?: boolean; telegramToken?: string; telegramChat?: string; webhook?: string }
const doc = (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}) as { canhBao?: CanhBao };
const canhBao: CanhBao = { popup: true, telegramToken: '', telegramChat: '', webhook: '', ...doc.canhBao };
const save = () => { mkdirSync(dataDir, { recursive: true }); writeFileSync(file, JSON.stringify({ ...doc, canhBao }, null, 2)); };

/** Không in URL trong lỗi: URL chứa token. */
async function telegram<T>(token: string, method: string, body?: Record<string, string>): Promise<T> {
  const r = await fetch(`${API}/bot${token}/${method}`, body ? { method: 'POST', body: new URLSearchParams(body) } : {}).catch(() => { throw new Error('Không kết nối được tới Telegram (kiểm tra Internet).'); });
  const j = (await r.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string };
  if (!j.ok) throw new Error(r.status === 401 || r.status === 404 ? 'Token bot không đúng.' : `Telegram từ chối: ${j.description ?? r.status}`);
  return j.result as T;
}
const TEST_TEXT = '✅ MedABE: đây là cảnh báo THỬ. Từ nay khi máy chủ bị tấn công bạn sẽ nhận tin tại đây.';

async function test() {
  let sent = 0;
  if (canhBao.telegramToken && canhBao.telegramChat) { await telegram(canhBao.telegramToken, 'sendMessage', { chat_id: canhBao.telegramChat, text: TEST_TEXT }); console.log('Telegram: đã gửi.'); sent++; }
  if (canhBao.webhook) {
    const r = await fetch(canhBao.webhook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: TEST_TEXT, content: TEST_TEXT }) });
    console.log(r.ok ? 'Webhook: đã gửi.' : `Webhook: lỗi HTTP ${r.status}.`); sent++;
  }
  if (!sent) console.log('Chưa cấu hình Telegram hay webhook nào.');
}

interface Update { message?: { chat: { id: number; type: string; first_name?: string; last_name?: string; username?: string; title?: string } } }

async function setupTelegram() {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log('Bước 1: trong Telegram, mở @BotFather → gõ /newbot → đặt tên → BotFather trả về một "token" dạng 123456:ABC...');
    const token = (process.argv[2] ?? (await rl.question('Dán token bot vào đây rồi Enter: '))).trim();
    if (!/^\d{3,20}:[A-Za-z0-9_-]{10,100}$/.test(token)) throw new Error('Token không đúng dạng (phải là số:chuỗi).');
    const bot = await telegram<{ username: string }>(token, 'getMe');
    console.log(`Bước 2: trên điện thoại, mở https://t.me/${bot.username} → bấm START (hoặc gửi một tin bất kỳ).`);
    await rl.question('Gửi xong thì nhấn Enter... ');
    const updates = await telegram<Update[]>(token, 'getUpdates');
    const chats = [...new Map(updates.flatMap((u) => (u.message ? [[u.message.chat.id, u.message.chat] as const] : []))).values()];
    if (!chats.length) throw new Error(`Bot chưa nhận được tin nào. Gửi một tin cho @${bot.username} rồi chạy lại lệnh này.`);
    // Ai biết tên bot cũng nhắn được, nên bắt người vận hành XÁC NHẬN đúng người nhận.
    for (const c of chats.reverse()) {
      const who = [c.title, c.first_name, c.last_name, c.username && `@${c.username}`].filter(Boolean).join(' ');
      if (!/^\s*(y|yes|c|co|có)?\s*$/i.test(await rl.question(`Gửi cảnh báo cho "${who}"? [Enter = đồng ý, n = không] `))) continue;
      canhBao.telegramToken = token;
      canhBao.telegramChat = String(c.id);
      await test();
      save();
      console.log(`Đã lưu vào ${file}. Hãy TẮT rồi MỞ LẠI máy chủ để áp dụng.`);
      return;
    }
    console.log('Chưa chọn người nhận, không lưu gì.');
  } finally {
    rl.close();
  }
}

async function main() {
  const [cmd, value] = process.argv.slice(2);
  if (cmd === '--thu') await test();
  else if (cmd === '--xoa') { Object.assign(canhBao, { telegramToken: '', telegramChat: '', webhook: '' }); save(); console.log('Đã xoá Telegram và webhook. Khởi động lại máy chủ để áp dụng.'); }
  else if (cmd === '--webhook') {
    if (!/^https:\/\/\S+$/.test(value ?? '')) throw new Error('Cần địa chỉ webhook dạng https://...');
    canhBao.webhook = value;
    await test();
    save();
    console.log(`Đã lưu vào ${file}. Khởi động lại máy chủ để áp dụng.`);
  } else await setupTelegram();
}

main().catch((e) => { console.error('LỖI: ' + (e instanceof Error ? e.message : String(e))); process.exitCode = 1; });
