import { defineConfig, devices } from '@playwright/test'

// Mocked runs serve the app on :5174 against a fake API host that each test
// intercepts. The live spec (LIVE_E2E=1) targets an app you already run.
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  fullyParallel: true,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5174',
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
  },
  webServer: {
    command: 'npx vite --port 5174 --strictPort --bypass-lock',
    url: 'http://localhost:5174',
    reuseExistingServer: false,
    env: { VITE_API_URL: 'http://api.test' },
  },
})
