import { defineConfig, devices } from '@playwright/test'

// Frontend tests. Public pages run on a phone, the internal area ({name}.intern.spec.ts) on a wide screen.
// The API is mocked per test; Go tests cover the server.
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
  projects: [
    // Plain functions without a browser, e.g. the error texts.
    { name: 'ui', testMatch: 'ui.spec.ts' },
    ...apps.flatMap((a) => [
      {
        name: a.name,
        testMatch: `${a.name}.spec.ts`,
        use: { ...devices['Pixel 7'], baseURL: `http://127.0.0.1:${a.port}` },
      },
      {
        name: `${a.name}-intern`,
        testMatch: `${a.name}.intern.spec.ts`,
        use: { ...devices['Desktop Chrome'], baseURL: `http://127.0.0.1:${a.port}` },
      },
    ]),
  ],
  webServer: apps.map((a) => ({
    command: `npx vite --port ${a.port} --strictPort --host 127.0.0.1`,
    cwd: a.name,
    url: `http://127.0.0.1:${a.port}/`,
    reuseExistingServer: !process.env.CI,
  })),
})
