import { defineConfig, devices } from '@playwright/test';

// Por defecto se reutiliza el servidor de desarrollo que haya abierto en el
// puerto del playground. Con PW_PORT los tests levantan el suyo en ese puerto,
// recién arrancado, y lo cierran al terminar.
const OWN_PORT = Number(process.env.PW_PORT) || undefined;
const PORT = OWN_PORT ?? 5273;
const BASE_URL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // PW_CHANNEL=msedge o PW_CHANNEL=chrome usa el navegador ya instalado
        // en la máquina en lugar del Chromium que descarga Playwright.
        channel: process.env.PW_CHANNEL || undefined,
      },
    },
  ],
  webServer: {
    // `--bypass-lock`: Vite no deja abrir dos servidores del mismo proyecto a
    // la vez, y aquí el segundo se abre a propósito.
    command: OWN_PORT ? `npm run dev -w playground -- --port ${OWN_PORT} --bypass-lock` : 'npm run dev -w playground',
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
  },
});
