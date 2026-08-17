import { describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test/render'
import { MobileNavigation } from './MobileNavigation'

/**
 * Premium 1.0 Gate 7a — behavioral (non-a11y) proof for the mobile bottom
 * bar's Gate 3a §17 decision 2 (OWNER APPROVED) contract: exactly Today,
 * Money, Plans, Settings (never a fifth persistent destination), the
 * central Add FAB unchanged, and a distinct accessible name from the
 * desktop sidebar's own nav landmark.
 */
describe('MobileNavigation (bottom bar) — Gate 7a', () => {
  it('renders exactly Today, Money, Plans, Settings, in that order — never a fifth destination', () => {
    renderWithProviders(<MobileNavigation />, { initialPath: '/app/today' })
    const nav = screen.getByRole('navigation', { name: 'Primary navigation (mobile)' })
    const links = within(nav).getAllByRole('link')
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      '/app/today',
      '/app/money',
      '/app/plans',
      '/app/settings',
    ])
  })

  it('never renders a link to /app/ai (Moneiro AI moved fully into the More sheet)', () => {
    renderWithProviders(<MobileNavigation />, { initialPath: '/app/today' })
    const nav = screen.getByRole('navigation', { name: 'Primary navigation (mobile)' })
    const hrefs = within(nav).getAllByRole('link').map((l) => l.getAttribute('href'))
    expect(hrefs).not.toContain('/app/ai')
  })

  it('uses a distinct accessible name from the desktop sidebar landmark (both are role="navigation")', () => {
    renderWithProviders(<MobileNavigation />, { initialPath: '/app/today' })
    const nav = screen.getByRole('navigation', { name: 'Primary navigation (mobile)' })
    expect(nav.getAttribute('aria-label')).not.toBe('Primary navigation')
  })

  it('the Add FAB is a real <button> with an accessible name, and calls the provided handler', async () => {
    const user = userEvent.setup()
    const onAdd = vi.fn()
    renderWithProviders(<MobileNavigation onAdd={onAdd} />, { initialPath: '/app/today' })
    const fab = screen.getByRole('button', { name: 'Add' })
    expect(fab.tagName).toBe('BUTTON')
    await user.click(fab)
    expect(onAdd).toHaveBeenCalledTimes(1)
  })

  it('marks the active destination with aria-current="page"', () => {
    renderWithProviders(<MobileNavigation />, { initialPath: '/app/money' })
    const nav = screen.getByRole('navigation', { name: 'Primary navigation (mobile)' })
    const active = within(nav).getByRole('link', { current: 'page' })
    expect(active).toHaveAttribute('href', '/app/money')
  })

  /**
   * Gate 7a.1 — Finding A: the active state must be a real, visible,
   * non-color-only indicator (a soft pill behind the icon), not just a
   * subtle color shift, and exactly one destination is ever marked active
   * at a time. Covers all four bottom-bar destinations explicitly, per
   * this gate's own required test list.
   */
  const DESTINATIONS = [
    { path: '/app/today', href: '/app/today' },
    { path: '/app/money', href: '/app/money' },
    { path: '/app/plans', href: '/app/plans' },
    { path: '/app/settings', href: '/app/settings' },
  ]

  it.each(DESTINATIONS)('$path — exactly that destination is active, with a visible (non-color-only) pill indicator, the other three inactive', ({ href }) => {
    renderWithProviders(<MobileNavigation />, { initialPath: href })
    const nav = screen.getByRole('navigation', { name: 'Primary navigation (mobile)' })
    const links = within(nav).getAllByRole('link')

    const currentLinks = links.filter((l) => l.getAttribute('aria-current') === 'page')
    expect(currentLinks).toHaveLength(1)
    expect(currentLinks[0]).toHaveAttribute('href', href)

    for (const link of links) {
      const pill = link.querySelector('span')
      const isTarget = link.getAttribute('href') === href
      expect(link.getAttribute('aria-current')).toBe(isTarget ? 'page' : null)
      // The pill's background class is present only on the active link —
      // a real shape/contrast cue, not only the icon/label color.
      expect(pill?.className.includes('bg-primary-soft')).toBe(isTarget)
    }
  })

  it('keyboard focus is preserved on every bar link regardless of active state', async () => {
    const user = userEvent.setup()
    renderWithProviders(<MobileNavigation />, { initialPath: '/app/plans' })
    const nav = screen.getByRole('navigation', { name: 'Primary navigation (mobile)' })
    const links = within(nav).getAllByRole('link')
    for (const link of links) {
      link.focus()
      expect(link).toHaveFocus()
    }
    await user.tab()
  })
})
