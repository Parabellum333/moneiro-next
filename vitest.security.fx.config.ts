import { defineConfig } from 'vitest/config'

// Security Gate 5S.7c.1b — real local-Supabase-backed FX rate-limit suites
// (spawns `supabase functions serve`, opens real Postgres connections via the
// CLI, makes real HTTP requests). Kept out of `npm run test` for the same
// reason as vitest.security.config.ts: never part of the offline/mocked
// default suite. Run explicitly via `npm run test:security:fx-edge-local` /
// `npm run test:security:fx-concurrency`.
export default defineConfig({
  test: {
    include: ['security-tests-fx/**/*.test.ts'],
    environment: 'node',
    globals: false,
    testTimeout: 30000,
    hookTimeout: 60000,
  },
})
