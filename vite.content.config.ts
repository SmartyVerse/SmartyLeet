import path from 'node:path';
import { defineConfig } from 'vite';

const root = path.resolve(import.meta.dirname);

export default defineConfig({
  publicDir: false,
  resolve: {
    alias: { '@': path.resolve(root, 'src') },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    target: 'chrome111',
    lib: {
      entry: path.resolve(root, 'src/content/content-entry.ts'),
      name: 'SmartyLeetContent',
      formats: ['iife'],
      fileName: () => 'content.js',
    },
    rollupOptions: {
      output: {
        entryFileNames: 'content.js',
      },
    },
  },
});
