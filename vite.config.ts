import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true },
  server: { proxy: { '/api': { target: 'http://127.0.0.1:8787', changeOrigin: true, configure: (p) => p.on('proxyReq', (r) => r.removeHeader('origin')) } } },
});
