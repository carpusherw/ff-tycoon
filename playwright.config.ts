import { defineConfig, devices } from '@playwright/test';
import { BASE_PATH } from './vite.config';

const BASE_URL = `http://localhost:4173${BASE_PATH}`;
const CI = Boolean(process.env.CI);
// A local Chromium to use instead of Playwright's own download (CI installs Playwright's).
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    // Every spec starts with the tutorial off; only the guidance specs turn it on.
    storageState: {
      cookies: [],
      origins: [
        { origin: new URL(BASE_URL).origin, localStorage: [{ name: 'ff-tycoon/settings/v1', value: '{"tutorial":false}' }] },
      ],
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], launchOptions: { executablePath } },
    },
  ],
  // Serves the production build (`npm run build` first), under the same base path as the live site (`BASE_PATH`, from `SITE_URL` in vite.config.ts).
  webServer: {
    command: 'npm run preview -- --port 4173 --strictPort',
    url: BASE_URL,
    reuseExistingServer: !CI,
  },
});
