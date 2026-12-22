// Playwright for Navy Office (Navy-Office-Design-1 · 22 Dec 2026): the real page files under the real
// admin headers, against the fake Worker with made-up figures. Needs no build and reaches no real host.
//   npx playwright test -c playwright.navy.config.mjs --project=webkit
// NAVY_TEST_PORT moves both ports, so the three engines can run side by side.
import { defineConfig, devices } from '@playwright/test';

const PORT = +process.env.NAVY_TEST_PORT || 8786;
export default defineConfig({
  testDir: 'dev/share-harness/navy-tests',
  testMatch: '*.spec.mjs',
  outputDir: `dev/share-harness/.out/navy-results-${PORT}`,
  workers: 1,                                   // one fake Worker, one set of switches
  fullyParallel: false,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 30_000,
  expect: { timeout: 8_000 },
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT + 1}`, acceptDownloads: true, trace: 'off' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: [
    { command: 'node dev/share-harness/fake-worker.mjs', port: PORT, env: { FAKE_PORT: String(PORT), FAKE_HELPER_KEY: 'fake-helper-key' }, reuseExistingServer: false, stdout: 'ignore' },
    { command: 'node dev/share-harness/navy-office-serve.mjs', port: PORT + 1, env: { NAVY_PORT: String(PORT + 1), FAKE_WORKER: `http://localhost:${PORT}` }, reuseExistingServer: false, stdout: 'ignore' },
  ],
});
