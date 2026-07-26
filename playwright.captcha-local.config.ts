import { defineConfig, devices } from '@playwright/test'

/**
 * Security Gate 5S.3b — REAL, non-mocked CAPTCHA verification. Unlike
 * playwright.captcha.config.ts (5S.3a, which stubs window.turnstile so UI
 * states can be checked quickly and offline), this config builds the app
 * against the REAL local Supabase Auth stack and never intercepts the
 * Cloudflare Turnstile script, the Cloudflare siteverify call, or any
 * Supabase Auth endpoint. It must only ever be run via
 * `npm run test:e2e:captcha-local`, which is scripts/run-captcha-local-e2e.mjs
 * — that wrapper temporarily enables [auth.captcha] on the local Supabase
 * stack, supplies the real local API URL/anon key via environment variables
 * (never hardcoded here), and restores everything afterward. Running this
 * config directly (bypassing the wrapper) will fail closed: with no env vars
 * set, the webServer build has no Supabase config and the app's own
 * ConfigGate refuses to render, and the spec file's own local-only guard
 * throws before any request is made.
 */
export default defineConfig({
  testDir: './e2e-captcha-local',
  fullyParallel: false, // one shared local Supabase stack — avoid cross-test interference
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['html', { open: 'never', outputFolder: 'playwright-report-captcha-local' }]],
  // Real Cloudflare siteverify round-trips (both from the browser widget and
  // from GoTrue itself, server-side) are genuinely slower than any mocked or
  // local-only suite — the default 30s per-test budget is too tight.
  timeout: 90_000,
  use: {
    baseURL: 'http://localhost:4175',
    locale: 'ro-RO',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'desktop-1440',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: {
    command: 'npm run build && npm run preview -- --port 4175',
    env: {
      VITE_SUPABASE_URL: process.env.VITE_SUPABASE_URL ?? '',
      VITE_SUPABASE_PUBLISHABLE_KEY: process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '',
      VITE_CAPTCHA_ENABLED: process.env.VITE_CAPTCHA_ENABLED ?? '',
      VITE_TURNSTILE_SITE_KEY: process.env.VITE_TURNSTILE_SITE_KEY ?? '',
      VITE_E2E: 'true',
    },
    url: 'http://localhost:4175',
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
