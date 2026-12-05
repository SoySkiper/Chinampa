import { createDock } from '@chinampa/core';
import '@chinampa/core/styles.css';

const app = document.getElementById('app');
if (!app) {
  throw new Error('Falta el elemento #app en index.html');
}

createDock(app);
