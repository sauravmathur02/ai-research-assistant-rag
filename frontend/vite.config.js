import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const siteUrl = (env.VITE_SITE_URL || '').replace(/\/$/, '');
  return {
    plugins: [
      react(),
      {
        // Absolute og:image URLs are required by LinkedIn/Slack previews; set VITE_SITE_URL at build time.
        name: 'site-url',
        transformIndexHtml: (html) => html.replaceAll('__SITE_URL__', siteUrl),
      },
    ],
    server: {
      port: 5173,
      proxy: { '/api': { target: 'http://127.0.0.1:7860', changeOrigin: true } },
    },
    test: {
      environment: 'jsdom',
      globals: true,
      include: ['tests/unit/**/*.test.{ts,tsx,js,jsx}'],
      setupFiles: ['tests/unit/setup.ts'],
    },
  };
});
