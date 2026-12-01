import { defineConfig } from 'vite';

// base './' so the build works on GitHub Pages under /<repo>/
export default defineConfig({
  base: './',
  server: { host: true },
  build: { chunkSizeWarningLimit: 900, target: 'es2022' },
});
