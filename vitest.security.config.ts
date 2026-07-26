import { defineConfig } from 'vitest/config'

// Security Gate 5S.2 — a separate config so this suite (real HTTP against a
// running local Supabase stack) never runs as part of `npm run test` (fully
// offline/mocked) and never breaks that suite's zero-external-dependency
// guarantee. Run explicitly via `npm run test:security:auth-boundary`.
export default defineConfig({
  test: {
    include: ['security-tests/**/*.test.ts'],
    environment: 'node',
    globals: false,
    testTimeout: 20000,
    hookTimeout: 30000,
  },
})
