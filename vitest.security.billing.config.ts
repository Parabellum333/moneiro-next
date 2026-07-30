import { defineConfig } from 'vitest/config'

// Etapa 6A.3a — real local-Supabase-backed entitlement-enforcement concurrency
// suite (opens real, independent PostgREST connections via the service-role
// key). Kept out of `npm run test` for the same reason as
// vitest.security.fx.config.ts: never part of the offline/mocked default
// suite. Run explicitly via `npm run test:security:billing-concurrency`.
export default defineConfig({
  test: {
    include: ['security-tests-billing/**/*.test.ts'],
    environment: 'node',
    globals: false,
    testTimeout: 30000,
    hookTimeout: 60000,
  },
})
