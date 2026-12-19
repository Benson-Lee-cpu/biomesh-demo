import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
  },
  optimizeDeps: {
    include: ['three', 'fflate', 'meshstep'],
  },
  worker: {
    format: 'es',
  },
});
