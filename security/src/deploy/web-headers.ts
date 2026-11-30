// Tiêu đề bảo mật khi phục vụ APP NHÂN VIÊN trong trình duyệt. Dùng chung cho máy chủ thật (research-server.ts) và các script kiểm tra giao diện,
// để kiểm tra chạy DƯỚI ĐÚNG CSP mà người dùng thật gặp (CSP quá chặt sẽ làm hỏng nhận diện khuôn mặt, ảnh canvas… — phải thấy ngay khi kiểm thử).

/** Tiêu đề cho mọi trang tĩnh. KHÔNG gửi HSTS: HSTS theo TÊN MÁY (không theo cổng) nên sẽ ép cả http://localhost:5174/5175/5180 sang https và làm hỏng chúng. */
export const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff', 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()', 'cross-origin-opener-policy': 'same-origin',
};

/** CSP của app nhân viên: chỉ chạy mã của chính trang (chặn mã JS lạ chèn vào), không cho nhúng khung, chỉ gọi tới máy chủ API / nút cấp khoá / cổng liên thông. */
export const WEB_CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; "
  + "connect-src 'self' https: http:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
