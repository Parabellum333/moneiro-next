import { describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NAV_ITEMS } from '@/app/navigation'
import { renderWithProviders } from '@/test/render'
import { Sidebar } from './Sidebar'

/**
 * Premium 1.0 Gate 7a — behavioral (non-a11y) proof for the desktop
 * sidebar's Gate 3a §17 decision 1 (OWNER APPROVED) contract: the existing
 * `NAV_ITEMS` order/count is unchanged, the active destination is clearly
 * marked, and Help — previously unreachable from desktop at all (§3/§17
 * handoff finding) — now has a real, working entry point. A11y scanning
 * itself stays in src/test/a11yShell.test.tsx, not duplicated here.
 */
const signOut = vi.fn()
vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 'user-1' }, signOut }),
}))

describe('Sidebar (desktop) — Gate 7a', () => {
  it('renders every NAV_ITEMS destination, in order, none dropped or reordered', () => {
    renderWithProviders(<Sidebar />, { initialPath: '/app/today' })
    const nav = screen.getByRole('navigation', { name: 'Primary navigation' })
    const links = within(nav).getAllByRole('link')
    expect(links).toHaveLength(NAV_ITEMS.length)
    // Structural (by real destination href), not by hardcoded translated
    // text — this must not become a fragile coupling to one locale's copy.
    expect(links.map((l) => l.getAttribute('href'))).toEqual(NAV_ITEMS.map((item) => item.path))
  })

  it('marks the active route with aria-current="page"', () => {
    renderWithProviders(<Sidebar />, { initialPath: '/app/today' })
    const nav = screen.getByRole('navigation', { name: 'Primary navigation' })
    const active = within(nav).getByRole('link', { current: 'page' })
    expect(active).toHaveAttribute('href', '/app/today')
  })

  it('Help has a real, working desktop entry point — a link to /app/help, reachable outside the main NAV_ITEMS list', () => {
    renderWithProviders(<Sidebar />, { initialPath: '/app/today' })
    const helpLink = screen.getByRole('link', { name: 'Help' })
    expect(helpLink).toHaveAttribute('href', '/app/help')

    // Deliberately NOT one of the primary nav list's links — the 7-item
    // order/count (Today..Settings) stays exactly as Gate 3a §8 fixed it.
    const nav = screen.getByRole('navigation', { name: 'Primary navigation' })
    expect(within(nav).queryByRole('link', { name: 'Help' })).not.toBeInTheDocument()
  })

  it('Help is keyboard-focusable and has focus-visible styling support (same pattern as every other sidebar control)', async () => {
    const user = userEvent.setup()
    renderWithProviders(<Sidebar />, { initialPath: '/app/today' })
    const helpLink = screen.getByRole('link', { name: 'Help' })
    helpLink.focus()
    expect(helpLink).toHaveFocus()
    expect(helpLink.className).toMatch(/focus-visible:outline/)
    await user.tab()
  })

  it('sign-out remains reachable and calls the real signOut handler', async () => {
    const user = userEvent.setup()
    renderWithProviders(<Sidebar />, { initialPath: '/app/today' })
    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  /**
   * Gate 7a.3 — structural proof of the sticky/viewport-height fix (real
   * bounding-box/scroll behavior is proven in
   * e2e/sidebar-persistence.spec.ts; jsdom has no real layout engine, so
   * this only asserts the classes that produce that behavior are present).
   */
  it('carries the sticky/viewport-height classes that keep it pinned on long pages', () => {
    renderWithProviders(<Sidebar />, { initialPath: '/app/today' })
    const aside = screen.getByRole('navigation', { name: 'Primary navigation' }).closest('aside')
    expect(aside).not.toBeNull()
    expect(aside!.className).toMatch(/lg:sticky\b/)
    expect(aside!.className).toMatch(/lg:top-0\b/)
    expect(aside!.className).toMatch(/lg:h-screen\b/)
    expect(aside!.className).toMatch(/lg:h-dvh\b/)
  })

  it('nav (the scrollable middle region) and the footer (Help/Logout) are still real, distinct semantic regions', () => {
    renderWithProviders(<Sidebar />, { initialPath: '/app/today' })
    const nav = screen.getByRole('navigation', { name: 'Primary navigation' })
    expect(nav.className).toMatch(/flex-1\b/)
    expect(nav.className).toMatch(/overflow-y-auto\b/)

    const helpLink = screen.getByRole('link', { name: 'Help' })
    const footer = helpLink.closest('div')
    expect(footer).not.toBeNull()
    expect(footer!.className).toMatch(/shrink-0\b/)
  })
})
