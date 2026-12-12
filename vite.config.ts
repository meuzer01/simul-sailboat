import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';

// Build statique (dist/) servi tel quel par Apache : chemins relatifs pour
// fonctionner à la racine du sous-domaine comme dans un sous-dossier.
export default defineConfig({
  base: './',
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  // En local : `npm run stats-server` dans un autre terminal pour tester /api/stats.
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
  preview: { proxy: { '/api': 'http://127.0.0.1:8787' } },
  build: {
    target: 'es2022',
    // Deux pages : le jeu (/) et le tableau de bord des statistiques (/stats/).
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        stats: fileURLToPath(new URL('./stats/index.html', import.meta.url)),
      },
    },
    sourcemap: true,
    chunkSizeWarningLimit: 1500,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'server/**/*.test.mjs'],
  },
});
