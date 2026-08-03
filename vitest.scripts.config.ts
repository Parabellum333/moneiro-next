import { defineConfig } from 'vitest/config'

// Etapa 7C.2c.1 — regression coverage for scripts/lib (real process-tree
// spawn/kill behavior), kept out of `npm run test` for the same reason as
// vitest.security.*.config.ts: it spawns real child processes rather than
// running fully offline/mocked. Run explicitly via `npm run test:scripts`.
export default defineConfig({
  test: {
    include: ['scripts/**/*.test.ts'],
    environment: 'node',
    globals: false,
    testTimeout: 30000,
    hookTimeout: 30000,
  },
})
