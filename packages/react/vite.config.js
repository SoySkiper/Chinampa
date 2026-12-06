import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: {
    target: 'es2022',
    sourcemap: true,
    lib: {
      entry: { index: 'src/index.js' },
      formats: ['es'],
    },
    rolldownOptions: {
      // React y el core los pone la aplicación: aquí no se empaquetan.
      external: ['react', 'react-dom', '@chinampa/core'],
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.js'],
    // Los tests usan el código fuente del core, no su `dist`: no hace falta
    // compilarlo antes.
    alias: [
      {
        find: /^@chinampa\/core$/,
        replacement: fileURLToPath(new URL('../core/src/index.js', import.meta.url)),
      },
    ],
  },
});
