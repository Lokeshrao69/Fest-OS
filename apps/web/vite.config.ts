import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
const target = process.env.API_URL ?? 'http://localhost:4000';
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': resolve(import.meta.dirname, 'src'), '@festos/shared': resolve(import.meta.dirname, '../../packages/shared/src/index.ts') } },
  server: { port: 5173, strictPort: true, proxy: { '/api': target, '/socket.io': { target, ws: true } } },
  build: { sourcemap: false, chunkSizeWarningLimit: 700 },
});
