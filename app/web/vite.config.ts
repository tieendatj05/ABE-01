import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * SRI cho bản chạy trong TRÌNH DUYỆT (vite build --mode web): thêm integrity="sha384-…" vào các thẻ <script>/<link> trỏ tới ./assets/ của index.html,
 * để trình duyệt từ chối mã JS/CSS đã bị sửa so với bản lúc build. Bản DESKTOP mở bằng file:// nên KHÔNG bật (SRI cần nguồn gốc có CORS).
 * Giới hạn trung thực: phủ mã vào đầu và các phần tải trước; các phần tải trễ (import động) không có thuộc tính integrity — vì vậy cần cả HTTPS và CSP.
 */
function sriPlugin(): Plugin {
  let outDir = '';
  return {
    name: 'medabe-sri', apply: 'build',
    configResolved(c) { outDir = join(c.root, c.build.outDir); },
    closeBundle() {
      const file = join(outDir, 'index.html');
      const html = readFileSync(file, 'utf8').replace(/<(script|link)\b[^>]*?(?:src|href)="(\.\/assets\/[^"]+)"[^>]*>/g, (tag: string, name: string, url: string) => {
        if (/integrity=/.test(tag) || (name === 'link' && !/rel="(stylesheet|modulepreload)"/.test(tag))) return tag;
        const digest = createHash('sha384').update(readFileSync(join(outDir, url))).digest('base64');
        return tag.replace(/\s*\/?>$/, ` integrity="sha384-${digest}">`);
      });
      writeFileSync(file, html);
    },
  };
}

export default defineConfig(({ mode }) => ({
  root: 'app/web',
  base: './', // tải bằng file:// trong app desktop
  plugins: [react(), ...(mode === 'web' ? [sriPlugin()] : [])],
  define: { __EDITION__: JSON.stringify(process.env.MEDABE_EDITION ?? 'admin') }, // 'user' = bản không chứa mã quản trị
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
  server: { host: true, port: 5173 },
}));
