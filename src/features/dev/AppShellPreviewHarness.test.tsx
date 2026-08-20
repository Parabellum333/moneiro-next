import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ToastProvider } from '@/components/ui'
import { AppShellPreviewHarness, AppShellPreviewOutlet } from './AppShellPreviewHarness'
import { EMERGENCY_SCENARIOS, emergencyFixtureFor } from './emergencyFixtures'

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
      {/* Gate 8a — the real route sits inside `AppProviders`, which supplies
          the ToastProvider `TransactionList` (rendered by the Today preview)
          depends on. Mirrored here so this tree matches the real one. */}
      <ToastProvider dismissLabel="close">
        <MemoryRouter initialEntries={[initialPath]}>
          <Routes>
            <Route path="/dev/app-shell/:context?" element={<AppShellPreviewHarness />}>
              <Route index element={<AppShellPreviewOutlet />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </ToastProvider>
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

  // --- Gate 8a: the Today dashboard scenarios, on the SAME route ------------

  it('/dev/app-shell/today-complete renders the real Today dashboard from fixtures, with Today still marked active', async () => {
    renderHarness('/dev/app-shell/today-complete')
    await waitFor(() => screen.getByTestId('today-date-line'))
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument()

    const sidebar = screen.getByRole('navigation', { name: 'Primary navigation' })
    const active = within(sidebar).getByRole('link', { current: 'page' })
    // Every Today scenario maps to the one real Today destination, never to
    // its own slug — so the active state stays truthful.
    expect(active).toHaveAttribute('href', '/app/today')
  })

  it('the Today fixture is fully deterministic — the same scenario renders the same date line twice', async () => {
    const first = renderHarness('/dev/app-shell/today-complete')
    await waitFor(() => screen.getByTestId('today-date-line'))
    const before = screen.getByTestId('today-date-line').textContent
    first.unmount()

    renderHarness('/dev/app-shell/today-complete')
    await waitFor(() => screen.getByTestId('today-date-line'))
    expect(screen.getByTestId('today-date-line').textContent).toBe(before)
  })

  it('/dev/app-shell/today-multicurrency shows more than one currency and the per-currency note', async () => {
    renderHarness('/dev/app-shell/today-multicurrency')
    await waitFor(() => screen.getByTestId('today-multi-currency-note'))
  })

  it('/dev/app-shell/today-first-run renders the real zero-accounts branch, not the dashboard', async () => {
    renderHarness('/dev/app-shell/today-first-run')
    await waitFor(() => expect(screen.queryByTestId('today-date-line')).not.toBeInTheDocument())
    expect(screen.getAllByRole('heading', { level: 1 }).length).toBeGreaterThan(0)
  })

  it('an unrecognized Today-looking segment still falls back to the plain shell fixture', async () => {
    renderHarness('/dev/app-shell/today-not-a-scenario')
    await waitFor(() => screen.getByText('Today (dev preview)'))
  })

  // --- Gate 8a.1: clean capture mode ---------------------------------------

  it('default mode keeps the scenario switcher, so manual exploration still works', async () => {
    renderHarness('/dev/app-shell/today-complete')
    await waitFor(() => screen.getByTestId('today-date-line'))
    expect(screen.getByTestId('preview-switch-today-multicurrency')).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Dev preview context switcher' })).toBeInTheDocument()
  })

  it('?capture=clean hides the switcher entirely while rendering identical page content', async () => {
    const plain = renderHarness('/dev/app-shell/today-complete')
    await waitFor(() => screen.getByTestId('today-date-line'))
    const dateLine = screen.getByTestId('today-date-line').textContent
    const headings = screen.getAllByRole('heading').map((h) => h.textContent)
    plain.unmount()

    renderHarness('/dev/app-shell/today-complete?capture=clean')
    await waitFor(() => screen.getByTestId('today-date-line'))

    expect(screen.queryByRole('navigation', { name: 'Dev preview context switcher' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('preview-switch-today-multicurrency')).not.toBeInTheDocument()
    // The previewed page itself is byte-identical — clean mode removes only
    // this harness's own chrome, it never selects or alters content.
    expect(screen.getByTestId('today-date-line').textContent).toBe(dateLine)
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(headings)
  })

  it('?capture=clean still resolves the scenario from the real pathname, not from the flag', async () => {
    renderHarness('/dev/app-shell/today-multicurrency?capture=clean')
    await waitFor(() => screen.getByTestId('today-multi-currency-note'))

    const sidebar = screen.getByRole('navigation', { name: 'Primary navigation' })
    expect(within(sidebar).getByRole('link', { current: 'page' })).toHaveAttribute('href', '/app/today')
  })

  it('any other capture value is ignored — only the exact "clean" opt-in applies', async () => {
    renderHarness('/dev/app-shell/today-complete?capture=whatever')
    await waitFor(() => screen.getByTestId('today-date-line'))
    expect(screen.getByRole('navigation', { name: 'Dev preview context switcher' })).toBeInTheDocument()
  })

  it('clean mode also applies to the plain shell fixture contexts', async () => {
    renderHarness('/dev/app-shell/money?capture=clean')
    await waitFor(() => screen.getByText('Money (dev preview)'))
    expect(screen.queryByRole('navigation', { name: 'Dev preview context switcher' })).not.toBeInTheDocument()
  })

  // --- Gate 9a: the Money scenarios, on the SAME route -----------------------

  it('/dev/app-shell/money-accounts-complete renders the real Money page with Money marked active', async () => {
    renderHarness('/dev/app-shell/money-accounts-complete')
    await waitFor(() => screen.getByRole('tablist', { name: 'Money' }))

    const sidebar = screen.getByRole('navigation', { name: 'Primary navigation' })
    // Every Money scenario maps to the one real Money destination, never to
    // its own slug — so the active nav state stays truthful.
    expect(within(sidebar).getByRole('link', { current: 'page' })).toHaveAttribute(
      'href',
      '/app/money',
    )
  })

  it('the Money fixture is deterministic — the same scenario renders the same rows twice', async () => {
    const first = renderHarness('/dev/app-shell/money-transactions-complete')
    await waitFor(() => screen.getByTestId('txn-results-summary'))
    const before = screen.getByTestId('txn-results-summary').textContent
    first.unmount()

    renderHarness('/dev/app-shell/money-transactions-complete')
    await waitFor(() => screen.getByTestId('txn-results-summary'))
    expect(screen.getByTestId('txn-results-summary').textContent).toBe(before)
  })

  it('/dev/app-shell/money-filtered-empty shows a real filtered-empty state, not a zero-transactions one', async () => {
    renderHarness('/dev/app-shell/money-filtered-empty')
    await waitFor(() => screen.getByTestId('txn-search'))
    // Gate 9b-e-e-b split the single `filtered-empty` state in three; Gate
    // 9b-e-g collapsed the two text ones back into one, because the search now
    // runs over the whole household and a miss has no partial variant. It must
    // still never be the database-empty state.
    expect(document.querySelector('[data-money-state="search-empty"]')).not.toBeNull()
    expect(document.querySelector('[data-money-state="text-empty-partial"]')).toBeNull()
    expect(document.querySelector('[data-money-state="text-empty-complete"]')).toBeNull()
    expect(document.querySelector('[data-money-state="empty"]')).toBeNull()
  })

  it('/dev/app-shell/money-partial-error keeps the Accounts tab available', async () => {
    renderHarness('/dev/app-shell/money-partial-error')
    await waitFor(() => screen.getByRole('tablist', { name: 'Money' }))
    expect(document.querySelector('[data-money-state="error"]')).not.toBeNull()
    expect(screen.getByRole('tab', { name: /Accounts|Conturi/ })).toBeInTheDocument()
  })

  it('/dev/app-shell/money-transaction-create opens the real shared transaction form', async () => {
    renderHarness('/dev/app-shell/money-transaction-create')
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('?capture=clean hides the switcher on Money too, leaving the page content identical', async () => {
    const plain = renderHarness('/dev/app-shell/money-transactions-complete')
    await waitFor(() => screen.getByTestId('txn-results-summary'))
    const before = screen.getByTestId('txn-results-summary').textContent
    plain.unmount()

    renderHarness('/dev/app-shell/money-transactions-complete?capture=clean')
    await waitFor(() => screen.getByTestId('txn-results-summary'))
    expect(
      screen.queryByRole('navigation', { name: 'Dev preview context switcher' }),
    ).not.toBeInTheDocument()
    expect(screen.getByTestId('txn-results-summary').textContent).toBe(before)
  })

  it('an unrecognized money-looking segment still falls back to the plain shell fixture', async () => {
    renderHarness('/dev/app-shell/money-not-a-scenario')
    await waitFor(() => screen.getByText('Today (dev preview)'))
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

/**
 * Gate 9b-c-a.1, Finding B — a capture named for a dialog has to show a REAL
 * dialog, so the reconcile preview wires the row action to the production
 * `IgnoreLineModal` instead of an inert callback. These two tests are what
 * stop that wiring from silently rotting back into `() => undefined`, and
 * they pin the counter the capture pass reads to prove a withheld candidate
 * action reaches no handler.
 */
describe('AppShellPreviewHarness — reconcile preview interactions (Gate 9b-c-a.1)', () => {
  it('opens the real ignore dialog from the real row action', async () => {
    renderHarness('/dev/app-shell/reconcile-overview')
    const row = await screen.findByText('Fixture grocery store')
    const card = row.closest('[data-line-id]') as HTMLElement
    await userEvent.click(within(card).getByRole('button', { name: 'Ignore' }))

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toBeInTheDocument()
    // The production modal, not a stand-in: its own title and its own footer.
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
  })

  it('a withheld candidate action never reaches the confirm handler', async () => {
    renderHarness('/dev/app-shell/reconcile-suggestions')
    const surface = await screen.findByTestId('reconcile-preview-surface')
    expect(surface.getAttribute('data-confirm-calls')).toBe('0')

    const withheld = document.querySelector(
      '[data-candidate-eligibility="already-reconciled"] button',
    ) as HTMLButtonElement
    expect(withheld).toBeDisabled()
    await userEvent.click(withheld, { pointerEventsCheck: 0 })

    expect(surface.getAttribute('data-confirm-calls')).toBe('0')
  })

  it('an eligible candidate still reaches it — the counter is not inert', async () => {
    renderHarness('/dev/app-shell/reconcile-suggestions')
    const surface = await screen.findByTestId('reconcile-preview-surface')
    const eligible = document.querySelector(
      '[data-candidate-eligibility="eligible"] button',
    ) as HTMLButtonElement
    await userEvent.click(eligible)

    await waitFor(() => expect(surface.getAttribute('data-confirm-calls')).toBe('1'))
  })
})


describe('AppShellPreviewHarness — clean capture mode (Gate 9b-e-d-b.1, F-9b-e-d-2)', () => {
  // Every scenario's own reviewer-facing explanation. These are dev copy: an
  // owner-review capture must contain none of them.
  const DEV_NOTES = EMERGENCY_SCENARIOS.map((s) => emergencyFixtureFor(s).note)

  it('renders the scenario explanation in the default dev mode', () => {
    renderHarness('/dev/app-shell/emergency-healthy')
    expect(document.querySelector('[data-dev-note="emergency-scenario"]')).not.toBeNull()
    expect(document.body.textContent).toContain(emergencyFixtureFor('emergency-healthy').note)
  })

  it.each(EMERGENCY_SCENARIOS)('renders NO dev copy for %s in clean mode', (scenario) => {
    renderHarness(`/dev/app-shell/${scenario}?capture=clean`)
    const text = document.body.textContent ?? ''
    // Not merely the note for THIS scenario — none of them, so a fixture
    // whose note is reused or copied cannot slip through.
    for (const note of DEV_NOTES) {
      expect(text).not.toContain(note)
    }
    expect(document.querySelector('[data-dev-note]')).toBeNull()
  })

  it('renders no dev scenario switcher in clean mode', () => {
    renderHarness('/dev/app-shell/emergency-healthy?capture=clean')
    expect(document.querySelector('[data-testid^="preview-switch-"]')).toBeNull()
  })

  it('keeps every word of the PRODUCT panel identical between the two modes', () => {
    // The product surface is the panel itself. Clean mode must remove the
    // dev chrome around it and change nothing inside it.
    const dev = renderHarness('/dev/app-shell/emergency-healthy')
    const devPanel = document.querySelector('[data-preview-surface="emergency-fund"]')?.textContent
    dev.unmount()

    renderHarness('/dev/app-shell/emergency-healthy?capture=clean')
    const cleanPanel = document.querySelector('[data-preview-surface="emergency-fund"]')?.textContent

    expect(devPanel).toBeTruthy()
    expect(cleanPanel).toBe(devPanel)
  })

  it('keeps the real product heading and the goal title in clean mode', () => {
    renderHarness('/dev/app-shell/emergency-currency-mismatch?capture=clean')
    const goal = emergencyFixtureFor('emergency-currency-mismatch').goal
    // The goal title is product DATA, not dev commentary, and the <h1> is
    // what keeps the heading order valid.
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(goal.title)
    expect(document.querySelector('[data-emergency-alert="currency-mismatch"]')).not.toBeNull()
  })

  it('shows no raw ISO date in clean mode, in any emergency scenario', () => {
    for (const scenario of EMERGENCY_SCENARIOS) {
      const view = renderHarness(`/dev/app-shell/${scenario}?capture=clean`)
      expect(document.body.textContent ?? '', scenario).not.toMatch(/\d{4}-\d{2}-\d{2}/)
      view.unmount()
    }
  })
})
