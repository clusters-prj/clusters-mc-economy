import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// ビルド結果は ../glass-dist に出力する。Express が /glass/ で配信する(server.js)。
// public/ には置かない: 管理画面の設定(web.glass_ui)とログイン状態で出し分けるため、セッションの後で配信する。
export default defineConfig({
  base: '/glass/',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  build: { outDir: '../glass-dist', emptyOutDir: true },
  server: { proxy: { '/api': 'http://localhost:3200' } },
})
