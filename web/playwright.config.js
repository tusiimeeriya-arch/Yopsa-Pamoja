// Playwright configuration for the Pamoja web client.
//
// The client is served by Vite on port 3000 and proxies /api to the API, so one
// base URL covers both. Start the stack first (the dev compose file, or the
// API and `npm run dev`), then:
//
//   cd web && npm run test:e2e
//
// Override the target with PLAYWRIGHT_BASE_URL and the demo administrator's
// credentials with E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD.
import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3000';

export default defineConfig({
  testDir: './e2e',
  // Every test signs in against the same database and the account flow creates
  // real rows, so workers run one at a time.
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
