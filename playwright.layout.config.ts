import { defineConfig, devices } from '@playwright/test';

/**
 * Layout QA of generated websites (packages/site/qa): no servers, one browser, one page reused.
 * Run with `npm run test:layout`.
 */
export default defineConfig({
  testDir: 'packages/site/qa',
  testMatch: /layout\.spec\.ts/,
  timeout: 600_000,
  workers: 1,
  fullyParallel: false,
  reporter: 'list',
  use: { ...devices['Desktop Chrome'] },
});
