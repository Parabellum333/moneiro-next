import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AppShell } from './AppShell'

/**
 * Premium 1.0 Gate 7a — behavioral (non-a11y) proof for AppShell's Gate 3a
 * §17 contract: route-change focus management, the More sheet's exact
 * content (Documents/Reports/Moneiro AI/Help, never Settings — moved to the
 * primary mobile bar), and that the desktop/mobile nav landmarks carry
 * distinct accessible names. A11y scanning itself stays in
 * src/test/a11yShell.test.tsx, not duplicated here — assertions below are
 * by role/attribute, never a hardcoded full nav-item list.
 *
 * AddFlow is stubbed (same as a11yShell.test.tsx): a static import, its own
 * hooks run unconditionally even closed, and it is already covered by
 * AddFlow.test.tsx.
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

/**
 * A declarative `<MemoryRouter>` (not `createMemoryRouter`/`RouterProvider`)
 * deliberately — React Router v7's Data Mode builds a real `Request` for
 * every `navigate()` call, which throws in this jsdom/Node-undici
 * environment (documented precedent:
 * src/components/routing/RouteErrorBoundary.test.tsx's own comment on the
 * same limitation). Declarative mode doesn't hit that code path, so a real
 * link click can drive real navigation here.
 */
function renderAppShell(initialPath = '/app/today') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/app" element={<AppShell />}>
            <Route path="today" element={<h1>Today</h1>} />
            <Route path="money" element={<h1>Money</h1>} />
            <Route path="plans" element={<h1>Plans</h1>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('AppShell — route-change focus (Gate 7a)', () => {
  it('does not steal focus on the initial render', async () => {
    renderAppShell('/app/today')
    await waitFor(() => screen.getByRole('heading', { level: 1 }))
    const main = document.querySelector('main')
    expect(document.activeElement).not.toBe(main)
  })

  it('moves focus to <main> on a real in-app navigation (pathname change)', async () => {
    const user = userEvent.setup()
    renderAppShell('/app/today')
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Today' }))

    const sidebar = screen.getByRole('navigation', { name: 'Primary navigation' })
    await user.click(within(sidebar).getByRole('link', { name: /money/i }))

    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Money' }))
    const main = document.querySelector('main')
    expect(document.activeElement).toBe(main)
  })

  it('<main> carries tabIndex={-1} — programmatically focusable, never a permanent Tab stop', async () => {
    renderAppShell('/app/today')
    await waitFor(() => screen.getByRole('heading', { level: 1 }))
    const main = document.querySelector('main')
    expect(main).toHaveAttribute('tabindex', '-1')
  })

  /**
   * Gate 7a.2 — real Chromium reproduction (mobile viewport) confirmed a
   * plain `main.focus()` call scrolls the page down by exactly the mobile
   * header's height, pushing it off-screen; `focus({ preventScroll: true })`
   * keeps `window.scrollY` unchanged while still genuinely focusing `main`
   * (also confirmed directly). jsdom has no real layout/scroll engine, so
   * this test asserts the *call itself* carries the right option, which is
   * what actually prevents the browser-native scroll in a real browser.
   */
  it('calls focus with { preventScroll: true } on a real route change, not plain focus()', async () => {
    const user = userEvent.setup()
    renderAppShell('/app/today')
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Today' }))

    const main = document.querySelector('main')
    const focusSpy = vi.spyOn(main!, 'focus')

    const sidebar = screen.getByRole('navigation', { name: 'Primary navigation' })
    await user.click(within(sidebar).getByRole('link', { name: /money/i }))
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Money' }))

    expect(focusSpy).toHaveBeenCalledTimes(1)
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true })
  })

  it('does not re-focus main on a re-render that does not change the pathname', async () => {
    const user = userEvent.setup()
    renderAppShell('/app/today')
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Today' }))

    const main = document.querySelector('main')
    const focusSpy = vi.spyOn(main!, 'focus')

    // Opening the header menu sheet is a local useState toggle — it forces
    // a re-render of AppShell without touching the URL pathname at all.
    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    await screen.findByRole('dialog')

    expect(focusSpy).not.toHaveBeenCalled()
  })

  it('main carries no persistent focus-visible outline class (only focus:outline-none)', async () => {
    renderAppShell('/app/today')
    await waitFor(() => screen.getByRole('heading', { level: 1 }))
    const main = document.querySelector('main')
    expect(main?.className).toContain('focus:outline-none')
    expect(main?.className).not.toMatch(/focus-visible:outline\b/)
  })

  it('real interactive controls (e.g. the sidebar links) keep their own focus-visible outline, unaffected by the main-focus fix', async () => {
    renderAppShell('/app/today')
    await waitFor(() => screen.getByRole('heading', { level: 1 }))
    const sidebar = screen.getByRole('navigation', { name: 'Primary navigation' })
    const [link] = within(sidebar).getAllByRole('link')
    expect(link).toBeDefined()
    expect(link!.className).toMatch(/focus-visible:outline\b/)
  })
})

describe('AppShell — desktop/mobile nav landmarks have distinct accessible names (Gate 7a)', () => {
  it('Sidebar and MobileNavigation never share the same aria-label text', async () => {
    renderAppShell('/app/today')
    await waitFor(() => screen.getByRole('heading', { level: 1 }))
    const navs = screen.getAllByRole('navigation')
    const labels = navs.map((n) => n.getAttribute('aria-label'))
    expect(new Set(labels).size).toBe(labels.length)
  })
})

describe('AppShell — header menu sheet ("More") content (Gate 7a)', () => {
  it('opens with focus moved in, and never includes Settings (moved to the primary mobile bar)', async () => {
    const user = userEvent.setup()
    renderAppShell('/app/today')
    await waitFor(() => screen.getByRole('heading', { level: 1 }))

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    const dialog = await screen.findByRole('dialog')

    expect(within(dialog).queryByRole('link', { name: /settings/i })).not.toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: /help/i })).toHaveAttribute('href', '/app/help')

    // Focus moved into the sheet (extends the existing modal focus-trap
    // discipline, § 13, to this sheet too).
    expect(dialog.contains(document.activeElement)).toBe(true)
  })

  it('closes on Escape and restores focus to the trigger', async () => {
    const user = userEvent.setup()
    renderAppShell('/app/today')
    await waitFor(() => screen.getByRole('heading', { level: 1 }))

    const trigger = screen.getByRole('button', { name: 'Open menu' })
    await user.click(trigger)
    await screen.findByRole('dialog')

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.activeElement).toBe(trigger)
  })
})
