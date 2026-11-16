import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { 'node:crypto': fileURLToPath(new URL('./src/ui/browser-crypto.ts', import.meta.url)) },
  },
  server: { proxy: { '/public': 'http://127.0.0.1:3000', '/bidder': 'http://127.0.0.1:3000' } },
});
