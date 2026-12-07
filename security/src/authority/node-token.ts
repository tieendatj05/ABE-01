// Token RIÊNG của từng nút cấp khoá = HMAC-SHA256(token dịch vụ, "medabe/node-token/v1|" + org) (hex). Phải khớp Auth.nodeToken (Java).
// Gói nút gửi sang máy khác chỉ chứa token này, KHÔNG chứa token dịch vụ chính: lộ gói chỉ cho phép đổi vé của ĐÚNG org đó và báo sự kiện của nút đó
// (không đọc bằng chứng, không đổi địa chỉ truy cập từ xa, không đổi vé thay nút khác).
import { createHmac } from 'node:crypto';

export const nodeToken = (serviceToken: string, org: string): string => createHmac('sha256', serviceToken).update(`medabe/node-token/v1|${org}`).digest('hex');
