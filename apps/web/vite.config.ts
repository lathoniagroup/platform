import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The web app talks to the local API (`npm run dev:api`, port 8787) through this proxy.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': 'http://127.0.0.1:8787', '/health': 'http://127.0.0.1:8787' },
  },
  // CDS bundles its animation and icon assets, so the single chunk is large; fine for a prototype.
  build: { outDir: 'dist', sourcemap: true, chunkSizeWarningLimit: 4000 },
});
