import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

/** @param {string} path Ruta relativa a `packages/core/src`. */
const coreSource = (path) => fileURLToPath(new URL(`../packages/core/src/${path}`, import.meta.url));

export default defineConfig({
  resolve: {
    // El playground usa el código fuente del core, no `dist`, para tener
    // recarga en caliente sin compilar.
    alias: [
      { find: '@chinampa/core/styles.css', replacement: coreSource('theme/base.css') },
      { find: /^@chinampa\/core$/, replacement: coreSource('index.js') },
    ],
  },
  server: {
    // Puerto fijo y poco habitual: Playwright reutiliza lo que encuentre en él.
    port: 5273,
    strictPort: true,
  },
});
