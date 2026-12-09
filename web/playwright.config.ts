import { defineConfig, devices } from '@playwright/test'

// Frontend tests on a phone viewport. The API is mocked per test; Go tests cover the server.
const apps = [
  { name: 'care', port: 5182 },
  { name: 'membership', port: 5181 },
  { name: 'documents', port: 5183 },
  { name: 'surveys', port: 5184 },
]

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  reporter: process.env.CI ? 'github' : 'list',
  projects: apps.map((a) => ({
    name: a.name,
    testMatch: `${a.name}.spec.ts`,
    use: { ...devices['Pixel 7'], baseURL: `http://127.0.0.1:${a.port}` },
  })),
  webServer: apps.map((a) => ({
    command: `npx vite --port ${a.port} --strictPort --host 127.0.0.1`,
    cwd: a.name,
    url: `http://127.0.0.1:${a.port}/`,
    reuseExistingServer: !process.env.CI,
  })),
})
