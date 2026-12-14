import { defineConfig, devices } from '@playwright/test';

const url = 'http://127.0.0.1:8190';
/** The same application with live transcription against a local stand-in for OpenAI */
const liveUrl = 'http://127.0.0.1:8191';
const bare = 'http://127.0.0.1:8192';
export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  workers: 1,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: url,
    trace: 'retain-on-failure',
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  },
  projects: [
    { name: 'app', testIgnore: /live\.spec/ },
    { name: 'live', testMatch: /live\.spec/, use: { baseURL: liveUrl } },
  ],
  webServer: [
    { command: 'npx tsx e2e/server.ts', url: `${url}/api/health`, reuseExistingServer: false },
    {
      command: 'npx tsx e2e/server.ts without-speech',
      url: `${bare}/api/health`,
      reuseExistingServer: false,
    },
    {
      command: 'npx tsx e2e/server.ts',
      env: { E2E_LIVE: '1' },
      url: `${liveUrl}/api/health`,
      reuseExistingServer: false,
    },
  ],
});
