import { defineConfig, devices } from '@playwright/test'

/**
 * Hotfix regression (post-login Suspense crash) — runs the REAL Vite
 * *development* server (`vite`, not `vite build && vite preview`), against
 * the real local Supabase stack. Every other Playwright suite in this repo
 * builds first; this one deliberately does not, because the bug this guards
 * against (AddFlow's `money` i18n namespace suspending with no enclosing
 * Suspense boundary right after sign-in) only reproduces against an
 * unbundled dev server on a cold module graph — a production build inlines
 * timing differently and does not reproduce it reliably.
 *
 * Must only be run via `npm run test:e2e:dev-auth`
 * (scripts/run-dev-auth-e2e.mjs), which supplies the real local Supabase
 * URL/anon key via environment variables (never hardcoded here) and never
 * touches CAPTCHA or any remote project.
 */
export default defineConfig({
  testDir: './e2e-dev-auth',
  fullyParallel: false, // one shared local Supabase stack — avoid cross-test interference
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['html', { open: 'never', outputFolder: 'playwright-report-dev-auth' }]],
  timeout: 45_000,
  use: {
    baseURL: 'http://localhost:5183',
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
    // The real dev server — no build step. `--strictPort` fails loudly rather
    // than silently reusing a different port a stray dev server left open.
    //
    // Every VITE_ key `.env.local` may define is set explicitly (see
    // playwright.config.ts for why: Vite's `loadEnv` falls through to
    // `.env.local` on disk for any key process.env doesn't set).
    command: 'npm run dev -- --port 5183 --strictPort',
    env: {
      VITE_SUPABASE_URL: process.env.VITE_SUPABASE_URL ?? '',
      VITE_SUPABASE_PUBLISHABLE_KEY: process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '',
      // CAPTCHA stays off — this suite is about the post-login render crash,
      // not CAPTCHA (covered by the 5S.3a/5S.3b suites).
      VITE_CAPTCHA_ENABLED: '',
      VITE_TURNSTILE_SITE_KEY: '',
      VITE_E2E: 'true',
    },
    url: 'http://localhost:5183',
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
