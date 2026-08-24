import { describe, expect, it } from 'vitest'
import { Navigate } from 'react-router-dom'
import type { DataRouteObject } from 'react-router-dom'
import type { ReactElement } from 'react'
import { router, placeholderRouteElement } from './routes'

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

/**
 * Etapa 7B.1 — AI is still a `PagePlaceholder` stub; direct navigation to
 * that route must not render the placeholder in a real production build.
 * Reports became unconditional in Gate 28. `placeholderRouteElement` is tested directly (both
 * branches, no env mocking); the real exported `router` is only checked for
 * its current build's behavior — Vitest runs with `PROD=false`, so both
 * routes are expected to be live here (same as the dev server).
 */
describe('placeholder route guard (7B.1)', () => {
  it('placeholderRouteElement returns the real element unchanged when the placeholder is visible', () => {
    const real = <div>real page</div>
    expect(placeholderRouteElement(real, true)).toBe(real)
  })

  it('placeholderRouteElement returns a replace-redirect to /app/today when the placeholder is hidden', () => {
    const el = placeholderRouteElement(<div>real page</div>, false)
    expect(el.type).toBe(Navigate)
    expect(el.props).toMatchObject({ to: '/app/today', replace: true })
  })

  it('the redirect target never loops back to itself', () => {
    const el = placeholderRouteElement(<div>real page</div>, false)
    expect((el.props as { to: string }).to).not.toBe('/app/reports')
    expect((el.props as { to: string }).to).not.toBe('/app/ai')
  })

  it('the real router renders Reports unconditionally and the AI stub in this non-production test build', () => {
    const chains = collectLeafChains(router.routes)
    const reportsChain = chains.find((c) => c[c.length - 1]?.path === 'reports')
    const aiChain = chains.find((c) => c[c.length - 1]?.path === 'ai')
    expect(reportsChain, 'no route chain found for path "reports"').toBeDefined()
    expect(aiChain, 'no route chain found for path "ai"').toBeDefined()
    const reportsLeaf = reportsChain!.at(-1)!
    const aiLeaf = aiChain!.at(-1)!
    expect((reportsLeaf.element as ReactElement | undefined)?.type).not.toBe(Navigate)
    expect((aiLeaf.element as ReactElement | undefined)?.type).not.toBe(Navigate)
  })
})
