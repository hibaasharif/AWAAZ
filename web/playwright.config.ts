import { defineConfig } from '@playwright/test';

// End-to-end test against the running stack (API on :4000 with BUS=kafka, AI service in mock mode, web on :3000).
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  workers: 1,
  outputDir: '../docs/report/test_evidence/playwright-artifacts',
  reporter: [['list'], ['junit', { outputFile: '../docs/report/test_evidence/e2e-junit.xml' }]],
  use: { baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000', channel: 'chromium', viewport: { width: 1440, height: 900 }, trace: 'retain-on-failure' },
});

