/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCommercialHome, COMMERCIAL_HOME_FILE } from './src/config/commercialSeo';

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'gastronexa-commercial-seo',
      apply: 'build',
      writeBundle({ dir }) {
        if (!dir) throw new Error('Commercial SEO requires a build output directory');
        const appHtml = readFileSync(resolve(dir, 'index.html'), 'utf8');
        writeFileSync(resolve(dir, COMMERCIAL_HOME_FILE), buildCommercialHome(appHtml));
      },
    },
  ],
  resolve: {
    alias: {
      'react-toastify': '/src/components/AppNotice/reactToastifyCompat.ts',
    },
  },
  build: {
    rollupOptions: {
      input: {
        app: fileURLToPath(new URL('./index.html', import.meta.url)),
        helpPreview: fileURLToPath(new URL('./help-preview.html', import.meta.url)),
        storefrontDemo: fileURLToPath(new URL('./vitrine-demo.html', import.meta.url)),
      },
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) {
            return;
          }

          if (id.includes('react-router') || id.includes('@remix-run') || id.includes('history')) {
            return 'router-vendor';
          }

          if (id.includes('react-qr-code') || id.includes('lucide-react')) {
            return 'react-ui-vendor';
          }

          if (id.includes('react-dom') || id.includes('react/') || id.includes('scheduler')) {
            return 'react-core-vendor';
          }

          if (id.includes('styled-components')) {
            return 'styled-vendor';
          }

          if (id.includes('socket.io-client')) {
            return 'socket-vendor';
          }

          if (id.includes('@sentry')) {
            return 'sentry-vendor';
          }

          return 'vendor';
        },
      },
    },
  },
  server: {
    host: true,
    strictPort: true,
    // Vite already accepts localhost and IP addresses; custom hosts must be explicitly allowed.
    allowedHosts: [],
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
      '/socket.io': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
        ws: true,
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    exclude: ['e2e/**', 'node_modules/**', 'dist/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: ['node_modules/', 'src/main.tsx', 'src/vite-env.d.ts'],
      thresholds: {
        lines: 35,
        functions: 35,
        statements: 35,
        branches: 25,
      },
    },
  },
});
