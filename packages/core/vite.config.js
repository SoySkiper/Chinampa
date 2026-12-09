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
      // Cada plugin es otra entrada: quien no lo importa no lo carga, y no
      // cuenta en el tamaño del core.
      entry: {
        index: 'src/index.js',
        floating: 'src/plugins/floating.js',
        maximize: 'src/plugins/maximize.js',
        keyboard: 'src/plugins/keyboard.js',
        popout: 'src/plugins/popout.js',
        styles: 'src/theme/base.css',
      },
      formats: ['es'],
    },
    rolldownOptions: {
      // Los plugins importan del core. Sin esto, el empaquetador saca el core
      // a un archivo compartido y deja `index.js` como un simple reenvío: el
      // core tiene que seguir entero en `index.js`, que es lo que se mide.
      preserveEntrySignatures: 'allow-extension',
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.js'],
  },
});
