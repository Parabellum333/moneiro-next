import { defineConfig, devices } from '@playwright/test'

/**
 * Etapa 7C.2c — REAL, non-mocked account-deletion E2E. Same shape as
 * playwright.captcha-local.config.ts/playwright.dev-auth.config.ts: builds
 * the app against the REAL local Supabase stack (real Postgres, real Auth,
 * real `delete-account`/`account-deletion-status`/`export-household` Edge
 * Functions), never a remote project, never CAPTCHA (kept off here — the
 * real-CAPTCHA path is already covered end-to-end by
 * playwright.captcha-local.config.ts; this suite is about the deletion saga
 * itself, not CAPTCHA).
 *
 * Must only ever be run via `npm run test:e2e:account-deletion-local`
 * (scripts/run-account-deletion-local-e2e.mjs), which starts
 * `supabase functions serve` with the exact env vars these three functions
 * require (MONEIRO_ALLOWED_ORIGINS matching this config's own baseURL,
 * MONEIRO_DELETION_TOMBSTONE_SECRET) and supplies the real local API URL/
 * anon/service-role key via environment variables — never hardcoded here.
 * Running this config directly (bypassing the wrapper) fails closed: with no
 * env vars set, the webServer build has no Supabase config and the app's own
 * ConfigGate refuses to render, and the spec file's own local-only guard
 * throws before any request is made.
 */
export default defineConfig({
  testDir: './e2e-account-deletion-local',
  fullyParallel: false, // one shared local Supabase stack — avoid cross-test interference (same reasoning as dev-auth/captcha-local)
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['html', { open: 'never', outputFolder: 'playwright-report-account-deletion-local' }]],
  timeout: 60_000,
  use: {
    baseURL: 'http://localhost:4176',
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
    command: 'npm run build && npm run preview -- --port 4176',
    env: {
      VITE_SUPABASE_URL: process.env.VITE_SUPABASE_URL ?? '',
      VITE_SUPABASE_PUBLISHABLE_KEY: process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '',
      // CAPTCHA stays off — see this file's own header comment.
      VITE_CAPTCHA_ENABLED: '',
      VITE_TURNSTILE_SITE_KEY: '',
      VITE_E2E: 'true',
    },
    url: 'http://localhost:4176',
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
