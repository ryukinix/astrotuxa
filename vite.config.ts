import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

function resolveAppVersion(): string {
  const fromEnv = (process.env.VITE_APP_VERSION || process.env.APP_VERSION || '').trim();
  if (fromEnv) return fromEnv.split('+')[0];
  try {
    return execSync('git describe --tags --long --always', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return 'dev';
  }
}

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(resolveAppVersion()),
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8764',
      },
      '/ws': {
        target: 'ws://127.0.0.1:8764',
        ws: true,
      },
    },
  },
  preview: {
    host: '0.0.0.0',
    port: 8764,
    strictPort: true,
    allowedHosts: true,
  },
});
