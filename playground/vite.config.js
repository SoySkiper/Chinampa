import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

/** @param {string} path Ruta relativa a `packages`. */
const source = (path) => fileURLToPath(new URL(`../packages/${path}`, import.meta.url));

export default defineConfig({
  resolve: {
    // El playground usa el código fuente de los paquetes, no su `dist`, para
    // tener recarga en caliente sin compilar.
    alias: [
      { find: '@chinampa/core/styles.css', replacement: source('core/src/theme/base.css') },
      { find: '@chinampa/core/floating', replacement: source('core/src/plugins/floating.js') },
      { find: '@chinampa/core/maximize', replacement: source('core/src/plugins/maximize.js') },
      { find: '@chinampa/core/keyboard', replacement: source('core/src/plugins/keyboard.js') },
      { find: '@chinampa/core/popout', replacement: source('core/src/plugins/popout.js') },
      { find: /^@chinampa\/core$/, replacement: source('core/src/index.js') },
      { find: /^@chinampa\/react$/, replacement: source('react/src/index.js') },
    ],
  },
  server: {
    // Puerto fijo y poco habitual: Playwright reutiliza lo que encuentre en él.
    port: 5273,
    strictPort: true,
  },
});
