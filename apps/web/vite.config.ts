import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  // BASE_PATH lets the same app build for a sub-path host (e.g. GitHub Pages /denotika/).
  base: process.env.BASE_PATH || '/',
  plugins: [react(), tailwindcss()],
  build: { outDir: 'dist', target: 'es2022' },
  server: { host: true, port: 5173 },
})
