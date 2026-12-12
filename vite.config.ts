import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';

// Build statique (dist/) servi tel quel par Apache : chemins relatifs pour
// fonctionner à la racine du sous-domaine comme dans un sous-dossier.
export default defineConfig({
  base: './',
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 1500,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
