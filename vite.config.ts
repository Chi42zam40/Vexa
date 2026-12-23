import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    root: 'client',
    envDir: '..',
    plugins: [react()],
    build: {
      outDir: '../dist/client',
      emptyOutDir: true,
      // Keep fonts as same-origin files instead of data URLs, matching the production CSP.
      assetsInlineLimit: 0,
    },
    server: {
      host: '0.0.0.0',
      port: 5173,
      strictPort: true,
      allowedHosts: ['localhost', '.localhost', '.e2b.app'],
      proxy: {
        '/api': {
          target: `http://127.0.0.1:${env.PORT || '3001'}`,
          changeOrigin: true,
          // Images have a 120s deadline. Video jobs use short polls; a bounded MP4 retrieval can take 90s.
          proxyTimeout: 135_000,
          timeout: 135_000,
        },
      },
    },
  };
});
