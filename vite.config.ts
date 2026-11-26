/// <reference types="vitest/config" />
import path from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: { format: 'es' },
  optimizeDeps: {
    entries: ['index.html'],
    // O MapLibre vem de vendor/ (dependência `file:`), que o Vite não pré-empacota por padrão: em desenvolvimento
    // o UMD chegava sem exportações e `import('maplibre-gl')` não tinha `default` (globos e mapas não abriam).
    include: ['maplibre-gl'],
  },
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
  test: {
    // Bound concurrent jsdom instances to avoid memory pressure and UI-test timeouts.
    maxWorkers: 2,
    testTimeout: 15000,
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
  },
});
