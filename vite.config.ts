import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const STATIC_STORE_PREFIXES = ['/offres', '/guides', '/informations', '/confidentialite'];

function serveStaticStorePages(): Plugin {
  const distRoot = resolve(fileURLToPath(new URL('./dist', import.meta.url)));
  return {
    name: 'jc-serve-static-store-pages',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
        const url = new URL(req.url, 'http://localhost');
        const pathname = url.pathname;
        if (
          pathname === '/offres/google-one-400' ||
          pathname === '/offres/google-one-400/' ||
          pathname === '/offres/google-one-400/index.html'
        ) {
          res.statusCode = 301;
          res.setHeader('Location', '/offres/google-one/');
          res.end();
          return;
        }
        const matched = STATIC_STORE_PREFIXES.some(
          (prefix) => pathname === prefix || pathname.startsWith(prefix + '/')
        );
        if (!matched) return next();

        const normalized = pathname.endsWith('/index.html')
          ? pathname
          : pathname.endsWith('/')
            ? pathname + 'index.html'
            : pathname + '/index.html';
        const candidate = resolve(distRoot, normalized.slice(1));
        if (!candidate.startsWith(distRoot + '/') || !existsSync(candidate)) {
          return next();
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(readFileSync(candidate, 'utf8'));
      });
    },
  };
}

export default defineConfig(() => {
  return {
    publicDir: 'Public',
    build: {manifest:true,rolldownOptions: {input: ['index.html', 'manager/index.html']}},
    plugins: [serveStaticStorePages(), react(), tailwindcss()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('.', import.meta.url)),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
