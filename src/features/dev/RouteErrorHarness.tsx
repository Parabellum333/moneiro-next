import { useState } from 'react'

/**
 * Dev/e2e-only harness for RouteErrorBoundary (Security Gate 5S.6a). Not
 * shipped in real production builds — routed only under import.meta.env.DEV
 * or VITE_E2E (see src/app/routes.tsx, same convention as every other
 * /dev/* harness). Throws a synthetic render error on demand, so
 * e2e/route-error.spec.ts can exercise the real router's errorElement (and
 * its retry/safe-navigation buttons) against a real browser, with no auth
 * and no backend involved.
 */
export function RouteErrorHarness() {
  const [trigger, setTrigger] = useState(false)

  if (trigger) {
    throw new Error(
      'Synthetic error from /dev/route-error — expected, not a real failure (5S.6a harness).',
    )
  }

  return (
    <div className="p-6">
      <h1 className="mb-4 text-xl font-semibold">Route error harness</h1>
      <button
        type="button"
        data-testid="trigger-route-error"
        onClick={() => setTrigger(true)}
        className="min-h-touch rounded-md bg-primary px-4 py-2 text-primary-contrast"
      >
        Trigger error
      </button>
    </div>
  )
}
