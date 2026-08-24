import { describe, expect, it } from 'vitest'
import type { DataRouteObject } from 'react-router-dom'
import { router } from './routes'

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
  return chain.map((route) => route.path ?? '(pathless)').join(' > ')
}

describe('router error coverage (5S.6a)', () => {
  const chains = collectLeafChains(router.routes)

  it('has route chains reaching public, auth, onboarding and app pages', () => {
    const paths = chains.map((chain) => chain.at(-1)?.path).filter(Boolean)
    expect(paths).toEqual(
      expect.arrayContaining(['/auth/sign-in', '/onboarding', 'today']),
    )
  })

  it('covers every rendered route chain with an error boundary', () => {
    const uncovered = chains
      .filter((chain) =>
        chain.some(
          (route) => route.element !== undefined || route.Component !== undefined,
        ),
      )
      .filter(
        (chain) =>
          !chain.some(
            (route) =>
              route.errorElement !== undefined || route.ErrorBoundary !== undefined,
          ),
      )
      .map(describeChain)

    expect(
      uncovered,
      `route chains without an error boundary:\n${uncovered.join('\n')}`,
    ).toEqual([])
  })
})

describe('completed destination routes', () => {
  it('renders Reports and Moneiro AI unconditionally', () => {
    const chains = collectLeafChains(router.routes)
    const reports = chains.find((chain) => chain.at(-1)?.path === 'reports')
    const ai = chains.find((chain) => chain.at(-1)?.path === 'ai')
    expect(reports?.at(-1)?.element).toBeDefined()
    expect(ai?.at(-1)?.element).toBeDefined()
  })
})
