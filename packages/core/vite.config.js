import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: {
    target: 'es2022',
    sourcemap: true,
    // Necesario para que Vite acepte un archivo CSS como entrada de la librería.
    cssCodeSplit: true,
    lib: {
      // El CSS es una entrada aparte: `index.js` no lo importa y quien usa la
      // librería lo carga con `@chinampa/core/styles.css`.
      entry: {
        index: 'src/index.js',
        styles: 'src/theme/base.css',
      },
      formats: ['es'],
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.js'],
  },
});
