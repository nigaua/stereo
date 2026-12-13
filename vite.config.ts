import os from 'node:os';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { liveVenuesPlugin } from './viteLiveVenuesPlugin';

function getPrivateLanPriority(ip: string): number {
  if (ip.startsWith('192.168.')) return 1;
  if (ip.startsWith('10.')) return 2;
  const match172 = /^172\.(\d+)\./.exec(ip);
  if (match172) {
    const second = Number(match172[1]);
    if (second >= 16 && second <= 31) return 3;
  }
  return 4;
}

function detectLanOrigin(port: number): string {
  const interfaces = os.networkInterfaces();
  const candidates: string[] = [];

  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal && entry.address) {
        candidates.push(entry.address);
      }
    }
  }

  const primaryIp = Array.from(new Set(candidates)).sort(
    (a, b) => getPrivateLanPriority(a) - getPrivateLanPriority(b),
  )[0];

  return primaryIp ? `http://${primaryIp}:${port}` : `http://localhost:${port}`;
}

const DEV_PORT = Number(process.env.PORT) || 3000;

export default defineConfig({
  plugins: [liveVenuesPlugin(), react(), tailwindcss()],
  define: {
    __LAN_ORIGIN__: JSON.stringify(detectLanOrigin(DEV_PORT)),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    host: '0.0.0.0',
    port: DEV_PORT,
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: DEV_PORT,
    allowedHosts: true,
  },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'motion', 'qrcode.react'],
        },
      },
    },
  },
  test: {
    testTimeout: 90_000,
    hookTimeout: 25_000,
  },
});
