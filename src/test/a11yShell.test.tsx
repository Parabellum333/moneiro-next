import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { AppShell } from '@/components/layout/AppShell'
import { expectNoA11yViolations } from './a11y'

/**
 * Premium 1.0 Gate 4b — structural a11y for AppShell/Sidebar (§ B: "AppShell
 * testul nu trebuie să fixeze lista exactă de navigație care se va schimba
 * în Gate 7" — every assertion below is by role/attribute, never by a
 * hardcoded nav-item list or translated text).
 *
 * AddFlow is stubbed out: it is a static (non-lazy) import of AppShell, so
 * its own hooks run unconditionally even while closed (open=false) — its
 * own behavior is already covered by AddFlow.test.tsx, not re-tested here.
 */
vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 'user-1' }, signOut: vi.fn() }),
}))
vi.mock('@/features/finance/householdService', () => ({
  ensurePersonalHousehold: async () => 'household-1',
  getHouseholdRole: async () => 'owner',
}))
vi.mock('@/features/finance/components/AddFlow', () => ({
  AddFlow: () => null,
}))

function renderAppShell() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(
    [
      {
        path: '/app',
        element: <AppShell />,
        children: [{ path: 'today', element: <h1>Today</h1> }],
      },
    ],
    { initialEntries: ['/app/today'] },
  )
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

// Locale-independent throughout (queries by role/attribute, never by
// translated text) — the active UI language at test time is whatever
// i18n's own default resolves to, and this must not become a fragile
// coupling to one locale's copy.
describe('a11y — AppShell / Sidebar (desktop navigation)', () => {
  it('AppShell renders exactly one <main>, a working skip link, and accessible landmarks', async () => {
    renderAppShell()
    await waitFor(() => screen.getByRole('heading', { level: 1 }))

    const mains = document.querySelectorAll('main')
    expect(mains).toHaveLength(1)
    expect(mains[0]).toHaveAttribute('id', 'main-content')

    const skipLink = document.querySelector('a[href="#main-content"]')
    expect(skipLink).not.toBeNull()
    // An accessible skip link needs a real accessible name, whatever the
    // active locale's copy is — not just a bare href.
    expect(skipLink?.textContent?.trim().length).toBeGreaterThan(0)

    await expectNoA11yViolations(document.body, 'shell:AppShell')
  })

  it('Sidebar nav has an accessible name, and the active link is marked with aria-current', async () => {
    renderAppShell()
    await waitFor(() => screen.getByRole('heading', { level: 1 }))

    const nav = document.querySelector('aside nav[aria-label]')
    expect(nav).not.toBeNull()
    expect(nav?.getAttribute('aria-label')?.length).toBeGreaterThan(0)

    // NavLink (react-router-dom) sets aria-current="page" on the active
    // link automatically — this proves it actually reaches the DOM for the
    // current route (/app/today), not just that the library supports it in
    // principle.
    const activeLink = nav?.querySelector('a[aria-current="page"]')
    expect(activeLink).not.toBeNull()

    // DOM order = the approved nav order (Today, Money, Plans, Documents,
    // Reports, Moneiro AI, Settings — filtered for this build); asserted by
    // "the active (Today) link is first," not a hardcoded full list, since
    // Gate 7 may still change destinations under Gate 3a's approved
    // contract.
    const links = nav ? within(nav as HTMLElement).getAllByRole('link') : []
    expect(links.length).toBeGreaterThan(0)
    expect(links[0]).toBe(activeLink)

    await expectNoA11yViolations(nav as HTMLElement, 'shell:Sidebar')
  })
})
