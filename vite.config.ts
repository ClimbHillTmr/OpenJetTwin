import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Configured with relative base './' for zero-config GitHub Pages deployment
// Uses Vite 5 native esbuild automatic React JSX runtime (zero Babel overhead)
export default defineConfig({
  base: './',
  esbuild: {
    jsx: 'automatic',
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        showcase: resolve(__dirname, 'showcase.html'),
      },
      output: {
        manualChunks: {
          three: ['three'],
          react: ['react', 'react-dom'],
        },
      },
    },
  },
});
