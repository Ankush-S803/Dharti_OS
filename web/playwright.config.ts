import { tmpdir } from 'node:os'
import { defineConfig } from '@playwright/test'

// Tests the built site (npm run build first) against a throwaway copy of the database.
const python = process.env.DHARTI_PYTHON ?? `${process.env.USERPROFILE ?? process.env.HOME}/.dharti/venv/Scripts/python.exe`
const port = process.env.E2E_PORT ?? '8010', site = `http://127.0.0.1:${port}`
export default defineConfig({
  testDir: 'e2e', fullyParallel: true, workers: 4, timeout: 45_000, expect: { timeout: 10_000 }, reporter: [['list']], outputDir: `${tmpdir()}/dharti-e2e-${port}`,
  use: { baseURL: site, channel: 'msedge', locale: 'en-IN', timezoneId: 'Asia/Kolkata', screenshot: 'only-on-failure', launchOptions: { args: ['--enable-gpu', '--use-angle=d3d11', '--use-fake-device-for-media-stream'] } },
  projects: [{ name: 'all', testIgnore: /plan/ }, { name: 'plan', testMatch: /plan/, dependencies: ['all'] }],
  webServer: { command: `"${python}" ../backend/tests/browser_server.py`, url: `${site}/api/health`, timeout: 120_000, reuseExistingServer: false },
})
