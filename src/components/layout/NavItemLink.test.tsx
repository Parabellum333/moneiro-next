import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ActivePathOverrideProvider, NavItemLink } from './NavItemLink'

/**
 * Gate 7a.1 — `NavItemLink` is a drop-in for `<NavLink>` (used by
 * Sidebar/MobileNavigation) that additionally honors an active-path
 * override from `ActivePathOverrideProvider`, for the `/dev/app-shell`
 * preview harness. Without a provider (every real production call site),
 * its matching must be byte-identical to `<NavLink>`'s own algorithm.
 */
function renderLink(to: string, initialPath: string, override?: string) {
  const link = (
    <NavItemLink to={to} className={({ isActive }) => (isActive ? 'is-active' : 'is-inactive')}>
      Label
    </NavItemLink>
  )
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      {override !== undefined ? <ActivePathOverrideProvider value={override}>{link}</ActivePathOverrideProvider> : link}
    </MemoryRouter>,
  )
}

describe('NavItemLink (Gate 7a.1) — real matching (no override, matches NavLink)', () => {
  it('is active on an exact pathname match', () => {
    renderLink('/app/today', '/app/today')
    expect(screen.getByRole('link')).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link')).toHaveClass('is-active')
  })

  it('is active on a nested sub-path (prefix match), same as NavLink default (end=false)', () => {
    renderLink('/app/money', '/app/money/account-123')
    expect(screen.getByRole('link')).toHaveAttribute('aria-current', 'page')
  })

  it('is inactive when the pathname does not match', () => {
    renderLink('/app/today', '/app/money')
    expect(screen.getByRole('link')).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('link')).toHaveClass('is-inactive')
  })

  it('is inactive for a different item that merely shares a prefix (e.g. /app/money vs /app/moneyish)', () => {
    renderLink('/app/money', '/app/moneyish')
    expect(screen.getByRole('link')).not.toHaveAttribute('aria-current')
  })
})

describe('NavItemLink (Gate 7a.1) — active-path override (dev preview harness only)', () => {
  it('uses the override instead of the real pathname when a provider is present', () => {
    renderLink('/app/money', '/dev/app-shell', '/app/money')
    expect(screen.getByRole('link')).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link')).toHaveClass('is-active')
  })

  it('is inactive under a provider whose override does not match this item', () => {
    renderLink('/app/today', '/dev/app-shell', '/app/money')
    expect(screen.getByRole('link')).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('link')).toHaveClass('is-inactive')
  })

  it('the href always points at the real destination, regardless of override', () => {
    renderLink('/app/money', '/dev/app-shell', '/app/money')
    expect(screen.getByRole('link')).toHaveAttribute('href', '/app/money')
  })
})

/**
 * Gate 7a.2 §5 — automated proof that the dev-only preview override cannot
 * be used to spoof active state in the real, production-shaped app. Every
 * numbered point below maps directly to this gate's own required list.
 */
describe('NavItemLink (Gate 7a.2 §5) — production safety: the override cannot be reached without the dev harness', () => {
  it('1/7. without ActivePathOverrideProvider, NavItemLink matches purely on real pathname — identical to plain <NavLink> behavior (see the "real matching" suite above)', () => {
    // Already exhaustively covered by the four "real matching" tests
    // above (exact match, prefix match, non-match, false-prefix-share) —
    // none of them wrap in ActivePathOverrideProvider, i.e. they already
    // ARE "production shape." Restated here as an explicit anchor point
    // for this gate's own numbered requirement list.
    expect(true).toBe(true)
  })

  it('2/7 & 7/7. in the real app (no provider), a "?context=/app/settings" query string on the URL never makes Settings active while on /app/today — query params cannot spoof active state', () => {
    render(
      <MemoryRouter initialEntries={['/app/today?context=/app/settings']}>
        <NavItemLink to="/app/today" className={({ isActive }) => (isActive ? 'is-active' : 'is-inactive')}>
          Today
        </NavItemLink>
        <NavItemLink to="/app/settings" className={({ isActive }) => (isActive ? 'is-active' : 'is-inactive')}>
          Settings
        </NavItemLink>
      </MemoryRouter>,
    )
    const [today, settings] = screen.getAllByRole('link')
    expect(today).toHaveAttribute('aria-current', 'page')
    expect(today).toHaveClass('is-active')
    expect(settings).not.toHaveAttribute('aria-current')
    expect(settings).toHaveClass('is-inactive')
  })

  it('3/7. NavItemLink itself never reads any query parameter — only useLocation().pathname and the override context', () => {
    const source = readFileSync(join(import.meta.dirname, 'NavItemLink.tsx'), 'utf8')
    expect(source).not.toMatch(/useSearchParams|location\.search/)
  })

  const SRC_ROOT = join(import.meta.dirname, '..', '..')

  function collectSrcFiles(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
      const abs = join(dir, entry.name)
      if (entry.isDirectory()) {
        collectSrcFiles(abs, out)
      } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
        out.push(abs)
      }
    }
    return out
  }

  it('4/7. ActivePathOverrideProvider is imported (not merely mentioned in a comment) only by the dev-only preview harness, nowhere in production code', () => {
    const files = collectSrcFiles(SRC_ROOT)
    // Matches a real import statement or a real JSX usage — not a doc
    // comment mentioning the name (e.g. routes.tsx's own explanatory
    // comment on why the dev route wires this up).
    const realUsage = /import\s*{[^}]*\bActivePathOverrideProvider\b[^}]*}\s*from|<ActivePathOverrideProvider\b/
    const consumers = files.filter((f) => realUsage.test(readFileSync(f, 'utf8')))
    const relative = consumers.map((f) => f.slice(SRC_ROOT.length + 1).split('\\').join('/'))
    expect(relative).toEqual(['features/dev/AppShellPreviewHarness.tsx'])
  })

  it('5/7. AppShell.tsx (the real, production-mounted shell) never imports the preview harness or the override provider', () => {
    const source = readFileSync(join(SRC_ROOT, 'components/layout/AppShell.tsx'), 'utf8')
    expect(source).not.toMatch(/ActivePathOverrideProvider|AppShellPreviewHarness|useSearchParams/)
  })

  it('6/7. Sidebar.tsx and MobileNavigation.tsx use NavItemLink structurally, but never construct or read any override themselves', () => {
    for (const rel of ['components/layout/Sidebar.tsx', 'components/layout/MobileNavigation.tsx']) {
      const source = readFileSync(join(SRC_ROOT, rel), 'utf8')
      expect(source).toMatch(/NavItemLink/)
      expect(source).not.toMatch(/ActivePathOverride|useSearchParams/)
    }
  })
})
