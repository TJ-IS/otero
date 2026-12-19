import { reactRouter } from '@react-router/dev/vite';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const goOrigin = process.env.OTERO_GO_ORIGIN || 'http://127.0.0.1:8090';
const publicHost = process.env.PUBLIC_BASE_URL
  ? new URL(process.env.PUBLIC_BASE_URL).hostname
  : null;
const appRoot = fileURLToPath(new URL('.', import.meta.url));

function proxyToGo(prefix) {
  return {
    [prefix]: {
      target: goOrigin,
      changeOrigin: false,
      xfwd: true,
      proxyTimeout: 180_000,
      timeout: 180_000,
    },
  };
}

export default defineConfig({
  plugins: [tailwindcss(), reactRouter()],
  resolve: {
    alias: {
      '@': appRoot,
    },
  },
  server: {
    fs: {
      allow: [appRoot, fileURLToPath(new URL('../server/internal/catalog/', import.meta.url))],
    },
    host: process.env.HOST || '0.0.0.0',
    port: Number(process.env.PORT) || 3100,
    ...(publicHost ? { allowedHosts: [publicHost] } : {}),
    proxy: {
      ...proxyToGo('/api'),
      ...proxyToGo('/.well-known'),
      ...proxyToGo('/health'),
    },
  },
});
