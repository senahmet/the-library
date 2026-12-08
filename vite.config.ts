import { defineConfig } from 'vite';

const API = `http://127.0.0.1:${process.env.PORT || 3001}`;

export default defineConfig({
  server: { port: 5173, proxy: { '/api': API } },
  preview: { proxy: { '/api': API } },
  build: { outDir: 'dist', chunkSizeWarningLimit: 1200, rollupOptions: { output: { manualChunks: { three: ['three'] } } } }
});
