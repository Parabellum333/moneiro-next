import { describe, expect, it } from 'vitest'
import type { DataRouteObject } from 'react-router-dom'
import { router } from './routes'

/**
 * Security Gate 5S.6a — a route component that throws must never fall
 * through to React Router's own default error screen, which renders
 * "Unexpected Application Error!" alongside the raw `error.message` and, in
 * dev, the raw stack trace directly into the DOM (confirmed by reading
 * react-router's own default fallback implementation). This walks the REAL
 * exported `router` (src/app/routes.tsx) and asserts every route that can
 * actually render page content is covered by an `errorElement` — either its
 * own, or one on an ancestor in its match chain (React Router bubbles an
 * uncaught error up to the nearest ancestor `errorElement`).
 */

function collectLeafChains(
  routes: DataRouteObject[],
  chain: DataRouteObject[] = [],
): DataRouteObject[][] {
  return routes.flatMap((route) => {
    const nextChain = [...chain, route]
    if (!route.children || route.children.length === 0) return [nextChain]
    return collectLeafChains(route.children as DataRouteObject[], nextChain)
  })
}

function describeChain(chain: DataRouteObject[]): string {
  return chain.map((r) => r.path ?? '(pathless)').join(' > ')
}

describe('router error coverage (5S.6a)', () => {
  const chains = collectLeafChains(router.routes)

  it('sanity: the real router has route chains reaching public, auth, onboarding and /app pages', () => {
    const paths = chains.map((c) => c[c.length - 1]?.path).filter(Boolean)
    expect(paths).toEqual(
      expect.arrayContaining(['/auth/sign-in', '/onboarding', 'today']),
    )
  })

  it('every route chain that renders real page content has an errorElement somewhere in its ancestry', () => {
    const uncovered = chains
      .filter((chain) =>
        chain.some((r) => r.element !== undefined || r.Component !== undefined),
      )
      .filter(
        (chain) =>
          !chain.some(
            (r) => r.errorElement !== undefined || r.ErrorBoundary !== undefined,
          ),
      )
      .map(describeChain)

    expect(
      uncovered,
      `route chains with no errorElement anywhere in their ancestry (a thrown error here reaches React Router's own default screen, which renders "Unexpected Application Error!" plus the raw error message):\n${uncovered.join('\n')}`,
    ).toEqual([])
  })
})
