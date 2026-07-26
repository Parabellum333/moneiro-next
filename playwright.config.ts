import { defineConfig, devices } from '@playwright/test'

/**
 * Responsive verification harness. Projects mirror the required breakpoints:
 * desktop, tablet and phone. See e2e/responsive.spec.ts.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: [['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:4173',
    locale: 'ro-RO',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'desktop-1440',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'desktop-1366',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 768 } },
    },
    {
      name: 'tablet-768',
      use: { ...devices['Desktop Chrome'], viewport: { width: 768, height: 1024 } },
    },
    {
      name: 'phone-430',
      use: { ...devices['Desktop Chrome'], viewport: { width: 430, height: 932 } },
    },
    {
      name: 'phone-390',
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } },
    },
    {
      name: 'phone-320',
      use: { ...devices['Desktop Chrome'], viewport: { width: 320, height: 700 } },
    },
  ],
  webServer: {
    // Clearly-fake config so the app boots to the auth screen. These are not
    // real credentials (the publishable key is public by design anyway) and no
    // network auth happens during these render-only checks.
    //
    // Every VITE_ key that `.env.local` may define (see src/lib/env.ts) is
    // set explicitly here, even ones this suite doesn't otherwise care about
    // (VITE_CAPTCHA_ENABLED, VITE_TURNSTILE_SITE_KEY). Vite's own `loadEnv`
    // merges .env.local with process.env per-key — process.env wins, but
    // only for keys it actually sets. Any key left unset here falls straight
    // through to whatever `.env.local` has on the machine running the suite
    // (Hotfix 5S.3b-H2: this is exactly how a developer's real
    // VITE_CAPTCHA_ENABLED=true leaked into this "CAPTCHA off" build and
    // broke every password-security.spec.ts assertion).
    command: 'npm run build && npm run preview -- --port 4173',
    env: {
      VITE_SUPABASE_URL: 'https://placeholder.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_placeholder_not_a_real_key',
      // Enables the /dev/modal-scroll e2e harness in this build only.
      VITE_E2E: 'true',
      // This suite's specs (e.g. password-security.spec.ts) assume CAPTCHA is
      // off — explicit, never inherited from a developer's `.env.local`.
      VITE_CAPTCHA_ENABLED: 'false',
      VITE_TURNSTILE_SITE_KEY: '',
    },
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
