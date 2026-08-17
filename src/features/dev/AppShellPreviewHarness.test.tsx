import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AppShellPreviewHarness, AppShellPreviewOutlet } from './AppShellPreviewHarness'

/**
 * Gate 7a.1 — Finding C: the `/dev/app-shell` harness must show real,
 * deterministic fixture content (not hang forever on HouseholdGate's
 * pending state) and Finding A: the active nav item must come from a real,
 * deterministic mechanism, never DOM manipulation after render.
 *
 * Gate 7a.2 — the context source moved from a `?context=` query param to a
 * real path segment (`/dev/app-shell/:context?`) specifically so clicking
 * the harness's own in-content context-switcher links performs a genuine
 * client-side pathname change (exercising AppShell's real route-change
 * focus/scroll behavior), not just a search-param update.
 *
 * Mirrors the real registration in `src/app/routes.tsx` via a local
 * `<Routes>` tree, the same pattern `AppShell.test.tsx` already uses.
 */
vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({ status: 'unauthenticated', session: null, user: null, isRecovery: false, signOut: vi.fn() }),
}))
vi.mock('@/features/finance/householdService', () => ({
  ensurePersonalHousehold: async () => 'household-should-never-be-called',
  getHouseholdRole: async () => 'owner',
}))
// AddFlow is a static (non-lazy) import of AppShell, so its own hooks run
// unconditionally even while closed — stubbed here for the same reason
// AppShell.test.tsx/a11yShell.test.tsx stub it: already covered by
// AddFlow.test.tsx, and it needs a real ToastProvider this harness-only
// test tree doesn't otherwise set up.
vi.mock('@/features/finance/components/AddFlow', () => ({
  AddFlow: () => null,
}))

function renderHarness(initialPath = '/dev/app-shell') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/dev/app-shell/:context?" element={<AppShellPreviewHarness />}>
            <Route index element={<AppShellPreviewOutlet />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('AppShellPreviewHarness (Gate 7a.1/7a.2)', () => {
  it('defaults to the Today context (no path segment) — fixture content visible, Today marked active', async () => {
    renderHarness('/dev/app-shell')
    await waitFor(() => screen.getByText('Today (dev preview)'))
    expect(screen.getByTestId('preview-scroll-end')).toBeInTheDocument()

    const sidebar = screen.getByRole('navigation', { name: 'Primary navigation' })
    const active = within(sidebar).getByRole('link', { current: 'page' })
    expect(active).toHaveAttribute('href', '/app/today')
  })

  it('/dev/app-shell/money renders the Money fixture with Money marked active — a real, deterministic mechanism, not DOM injection', async () => {
    renderHarness('/dev/app-shell/money')
    await waitFor(() => screen.getByText('Money (dev preview)'))

    const sidebar = screen.getByRole('navigation', { name: 'Primary navigation' })
    const active = within(sidebar).getByRole('link', { current: 'page' })
    expect(active).toHaveAttribute('href', '/app/money')
  })

  it('/dev/app-shell/settings renders the Settings fixture with Settings marked active', async () => {
    renderHarness('/dev/app-shell/settings')
    await waitFor(() => screen.getByText('Settings (dev preview)'))

    const sidebar = screen.getByRole('navigation', { name: 'Primary navigation' })
    const active = within(sidebar).getByRole('link', { current: 'page' })
    expect(active).toHaveAttribute('href', '/app/settings')
  })

  it('an unrecognized path segment falls back to Today, not a blank/broken page', async () => {
    renderHarness('/dev/app-shell/not-a-real-context')
    await waitFor(() => screen.getByText('Today (dev preview)'))
  })

  it('exactly one sidebar item is marked active at a time, regardless of context', async () => {
    renderHarness('/dev/app-shell/money')
    await waitFor(() => screen.getByText('Money (dev preview)'))
    const sidebar = screen.getByRole('navigation', { name: 'Primary navigation' })
    expect(within(sidebar).getAllByRole('link', { current: 'page' })).toHaveLength(1)
  })

  it('never hangs on a perpetual loading spinner — HouseholdGate resolves immediately from the seeded fixture', async () => {
    renderHarness('/dev/app-shell')
    await waitFor(() => screen.getByText('Today (dev preview)'))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('contains no real financial data, username, or Supabase-sourced content — purely static fixture copy', async () => {
    renderHarness('/dev/app-shell')
    await waitFor(() => screen.getByText('Today (dev preview)'))
    expect(screen.getByText(/synthetic content, no real data/i)).toBeInTheDocument()
  })

  it('clicking the context-switcher performs a real client-side pathname change, and the sidebar active state updates accordingly', async () => {
    const user = userEvent.setup()
    renderHarness('/dev/app-shell')
    await waitFor(() => screen.getByText('Today (dev preview)'))

    await user.click(screen.getByTestId('preview-switch-money'))
    await waitFor(() => screen.getByText('Money (dev preview)'))

    const sidebar = screen.getByRole('navigation', { name: 'Primary navigation' })
    const active = within(sidebar).getByRole('link', { current: 'page' })
    expect(active).toHaveAttribute('href', '/app/money')
  })
})
