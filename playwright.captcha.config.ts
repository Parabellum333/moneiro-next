import { defineConfig, devices } from '@playwright/test'

/**
 * Security Gate 5S.3a — CAPTCHA-enabled E2E run. `VITE_CAPTCHA_ENABLED` is a
 * build-time Vite variable, so it can't be toggled per-spec against the main
 * suite's shared build (playwright.config.ts) without risking every existing
 * Auth-submission spec (e.g. password-security.spec.ts), which never solves a
 * captcha. This is a separate build, on a separate port, running only
 * e2e-captcha/**, so `npm run test:e2e` (the main suite) is entirely
 * unaffected. No real Cloudflare or Supabase Auth network call is ever made —
 * see e2e-captcha/captcha.spec.ts.
 */
export default defineConfig({
  testDir: './e2e-captcha',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: [['html', { open: 'never', outputFolder: 'playwright-report-captcha' }]],
  use: {
    baseURL: 'http://localhost:4174',
    locale: 'ro-RO',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'desktop-1440',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'phone-320',
      use: { ...devices['Desktop Chrome'], viewport: { width: 320, height: 700 } },
    },
  ],
  webServer: {
    command: 'npm run build && npm run preview -- --port 4174',
    env: {
      VITE_SUPABASE_URL: 'https://placeholder.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_placeholder_not_a_real_key',
      VITE_E2E: 'true',
      VITE_CAPTCHA_ENABLED: 'true',
      // Cloudflare's official "always passes" test site key (documented at
      // https://developers.cloudflare.com/turnstile/troubleshooting/testing/).
      // Never actually contacted — the script itself is intercepted and
      // stubbed in every test, see e2e-captcha/captcha.spec.ts.
      VITE_TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
    },
    url: 'http://localhost:4174',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
