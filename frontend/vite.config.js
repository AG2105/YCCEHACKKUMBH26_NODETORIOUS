import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const proxyTarget = globalThis.process?.env?.VITE_API_PROXY_TARGET || 'http://127.0.0.1:8000';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/twin-engine': {target:globalThis.process?.env?.VITE_CLONAL_PROXY_TARGET||'http://127.0.0.1:8002',
        rewrite:path=>path.replace('/twin-engine','')},
      '/api': {
        target: proxyTarget,
        changeOrigin: true,
      },
    },
  },
});
