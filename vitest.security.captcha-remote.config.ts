import { defineConfig } from 'vitest/config'

// Security Gate 5S.3c — a separate config so this suite (real HTTP against
// the REAL moneiro-dev remote project) never runs as part of `npm run test`
// or `npm run test:security:auth-boundary` (both local/offline-only), and
// so an accidental `vitest run` at the repo root never picks it up. Only
// `security-tests-remote/**` is included here — nothing else. Run explicitly
// via `npm run test:security:captcha-remote-boundary`, and only with
// ALLOW_MONEIRO_DEV_REMOTE_CAPTCHA_TEST=true (the suite itself refuses to
// run otherwise — see security-tests-remote/captchaRemoteBoundary.test.ts).
export default defineConfig({
  test: {
    include: ['security-tests-remote/**/*.test.ts'],
    environment: 'node',
    globals: false,
    testTimeout: 20000,
    hookTimeout: 15000,
  },
})
