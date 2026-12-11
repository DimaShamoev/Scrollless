import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'test/e2e',
  // Each test starts its own browser with a fresh profile, so tests can run side by side.
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  timeout: 60_000,
  expect: { timeout: 8_000 },
  retries: 0,
  reporter: [['list']],
  projects: [
    { name: 'mock', testIgnore: /real-sites/ },
    // Hits the live YouTube site; run on demand with `npm run test:real`.
    { name: 'real', testMatch: /real-sites/ },
  ],
});
