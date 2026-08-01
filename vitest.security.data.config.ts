import { defineConfig } from 'vitest/config'

// Etapa 7C.1b — real local-Supabase-backed household-export suite (spins up
// `supabase functions serve` and issues real HTTP requests against the
// deployed export-household Edge Function). Kept out of `npm run test` for
// the same reason as vitest.security.billing.config.ts/vitest.security.fx.config.ts:
// never part of the offline/mocked default suite (needs Docker). Run
// explicitly via `npm run test:security:export-edge-local`.
export default defineConfig({
  test: {
    include: ['security-tests-data/**/*.test.ts'],
    environment: 'node',
    globals: false,
    testTimeout: 60000,
    hookTimeout: 120000,
  },
})
