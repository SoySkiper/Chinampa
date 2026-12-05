import { defineConfig, devices } from '@playwright/test';

const PORT = 5273;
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
    command: 'npm run dev -w playground',
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
  },
});
