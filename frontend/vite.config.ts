/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCommercialHome, COMMERCIAL_HOME_FILE } from './src/config/commercialSeo';
import { COMMERCIAL_SOLUTIONS } from './src/config/commercialSolutions';
import { BLOG_ARTICLES, BLOG_PATH } from './src/config/commercialBlog';
import {
  BLOG_ANALYTICS_SCRIPT,
  BLOG_ARTIFACT_DIRECTORY,
  buildBlogAnalytics,
  findBlogDocument,
  renderBlogArticle,
  renderBlogIndex,
} from './src/config/commercialBlogHtml';
import {
  COMMERCIAL_TRIAL_FILE,
  withCommercialAnalytics,
} from './src/config/commercialAnalyticsHtml';
import {
  buildCommercialSitemap,
  findCommercialSolution,
  renderCommercialSolution,
  SOLUTION_ARTIFACT_DIRECTORY,
} from './src/config/commercialSolutionHtml';

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'gastronexa-commercial-seo',
      // Preview uses the serve command; the writeBundle hook still runs only during build.
      configurePreviewServer(server) {
        server.middlewares.use((req, _res, next) => {
          const pathname = (req.url || '/').split('?')[0];
          const solution = findCommercialSolution(pathname);
          if (solution) req.url = `/${SOLUTION_ARTIFACT_DIRECTORY}/${solution.slug}.html`;
          const blog = findBlogDocument(pathname);
          if (blog) req.url = `/${BLOG_ARTIFACT_DIRECTORY}/${blog}.html`;
          else if (pathname.startsWith(BLOG_PATH + '/')) {
            _res.statusCode = 404;
            _res.end('Not found');
            return;
          }
          next();
        });
      },
      writeBundle({ dir }) {
        if (!dir) throw new Error('Commercial SEO requires a build output directory');
        const appHtml = readFileSync(resolve(dir, 'index.html'), 'utf8');
        writeFileSync(resolve(dir, COMMERCIAL_HOME_FILE), buildCommercialHome(appHtml));
        writeFileSync(resolve(dir, COMMERCIAL_TRIAL_FILE), withCommercialAnalytics(appHtml));
        const solutionsDir = resolve(dir, SOLUTION_ARTIFACT_DIRECTORY);
        mkdirSync(solutionsDir, { recursive: true });
        for (const solution of COMMERCIAL_SOLUTIONS) {
          writeFileSync(
            resolve(solutionsDir, solution.slug + '.html'),
            renderCommercialSolution(solution),
          );
        }
        const blogDir = resolve(dir, BLOG_ARTIFACT_DIRECTORY);
        mkdirSync(blogDir, { recursive: true });
        writeFileSync(resolve(blogDir, 'index.html'), renderBlogIndex());
        for (const article of BLOG_ARTICLES) {
          writeFileSync(resolve(blogDir, article.slug + '.html'), renderBlogArticle(article));
        }
        const analyticsSource = readFileSync(resolve(dir, 'commercial-analytics-v1.js'), 'utf8');
        writeFileSync(resolve(dir, BLOG_ANALYTICS_SCRIPT), buildBlogAnalytics(analyticsSource));
        writeFileSync(resolve(dir, 'sitemap.xml'), buildCommercialSitemap());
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
