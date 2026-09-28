import { describe, expect, it } from 'vitest'
import type { ReactElement } from 'react'
import type { DataRouteObject } from 'react-router-dom'
import { AppShell } from '@/components/layout/AppShell'
import {
  OnboardingGuard,
  ProtectedRoute,
  PublicOnlyRoute,
} from '@/components/routing/guards'
import { NotFoundPage } from '@/features/common/NotFoundPage'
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

describe('Gate 33 route and deep-link matrix', () => {
  const topRoutes = (router.routes[0]?.children ?? []) as DataRouteObject[]

  const branchContaining = (path: string) =>
    topRoutes.find((route) =>
      route.children?.some((child) => child.path === path),
    )

  it('keeps every public and auth deep link directly addressable', () => {
    const directPaths = topRoutes
      .map((route) => route.path)
      .filter((path) => path && !path.startsWith('/dev/'))

    expect(directPaths).toEqual(
      expect.arrayContaining([
        '/',
        '/pricing',
        '/security',
        '/contact',
        '/privacy',
        '/terms',
        '/refund',
        '/auth/verify-email',
        '/auth/reset-password',
        '*',
      ]),
    )

    const authBranch = branchContaining('/auth/sign-in')
    expect((authBranch?.element as ReactElement).type).toBe(PublicOnlyRoute)
    expect(authBranch?.children?.map((route) => route.path)).toEqual([
      '/auth/sign-in',
      '/auth/sign-up',
      '/auth/forgot-password',
    ])
  })

  it('keeps onboarding and every application/detail deep link under the correct guards', () => {
    const onboardingBranch = branchContaining('/onboarding')
    expect((onboardingBranch?.element as ReactElement).type).toBe(OnboardingGuard)
    expect(onboardingBranch?.children?.map((route) => route.path)).toEqual([
      '/onboarding',
    ])

    const protectedBranch = branchContaining('/app')
    expect((protectedBranch?.element as ReactElement).type).toBe(ProtectedRoute)

    const appRoute = protectedBranch?.children?.find((route) => route.path === '/app')
    expect((appRoute?.element as ReactElement).type).toBe(AppShell)
    expect(appRoute?.children?.map((route) => route.path)).toEqual([
      undefined,
      'today',
      'money',
      'money/converter',
      'money/categories',
      'money/statements',
      'money/statements/import',
      'money/statements/:importId',
      'money/:accountId',
      'money/:accountId/reconcile',
      'plans',
      'plans/debt/:accountId',
      'plans/goals/:goalId',
      'documents',
      'reports',
      'ai',
      'settings',
      'help',
    ])
  })

  it('keeps one global semantic 404 fallback', () => {
    const fallback = topRoutes.find((route) => route.path === '*')
    expect((fallback?.element as ReactElement).type).toBe(NotFoundPage)
  })
})
