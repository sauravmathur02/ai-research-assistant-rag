import { defineConfig, devices } from '@playwright/test';

// The app must already be running (API serving the built UI), e.g. `uvicorn api:app --port 7860`.
const baseURL = process.env.E2E_BASE_URL || 'http://127.0.0.1:7860';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 30_000 },
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [
    { name: 'smoke', testMatch: /smoke\.spec\.ts/, use: { ...devices['Desktop Chrome'] } },
    { name: 'capture', testMatch: /capture\.spec\.ts/, use: { ...devices['Desktop Chrome'] } },
  ],
});
