import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// ビルド結果は Express の静的配信ディレクトリ(../public/glass)に出力する。
// → https://<ドメイン>/glass/ で開ける。サーバー側のコード変更は不要。
export default defineConfig({
  base: '/glass/',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  build: { outDir: '../public/glass', emptyOutDir: true },
  server: { proxy: { '/api': 'http://localhost:3200' } },
})
