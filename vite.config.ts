import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import { managerConfig } from './src/manager/config.ts';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'JC_MANAGER_');
  return {
    publicDir: 'Public',
    define: {
      __JC_MANAGER__: JSON.stringify(managerConfig(env.JC_MANAGER_SUPABASE_URL, env.JC_MANAGER_PUBLISHABLE_KEY)),
    },
    build: {
      rolldownOptions: {
        input: {
          boutique: fileURLToPath(new URL('./index.html', import.meta.url)),
          manager: fileURLToPath(new URL('./manager/index.html', import.meta.url)),
        },
      },
    },
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('.', import.meta.url)),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
