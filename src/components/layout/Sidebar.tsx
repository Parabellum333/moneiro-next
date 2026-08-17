import { NavLink } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { LogOut } from 'lucide-react'
import { Logo } from '@/components/ui'
import { HELP_ITEM, NAV_ITEMS } from '@/app/navigation'
import { useAuth } from '@/features/auth/AuthProvider'
import { cn } from '@/lib/cn'
import { NavItemLink } from './NavItemLink'

/**
 * Desktop persistent sidebar. Hidden below the desktop breakpoint.
 *
 * Gate 7a.3 — `lg:sticky lg:top-0 lg:h-screen lg:h-dvh` (not the previous
 * plain flex item): confirmed by direct reproduction that without a height
 * constraint of its own, `<aside>` (a flex item in `AppShell`'s outer,
 * unconstrained flex row) stretches to match `<main>`'s full content
 * height via `align-items: stretch` — on a long page this pushes the
 * footer (Help/Logout) far below the 900px viewport (measured at
 * `top: 1340`/`top: 1384` against a 1440px-tall document), even though
 * `scrollY` was still `0`. `sticky top-0` pins the sidebar to the viewport
 * as the page scrolls (the ancestor that actually scrolls is the
 * document/body, not a wrapper — `sticky` needs no extra scroll-container
 * setup here); `h-screen h-dvh` caps its own height at the viewport's
 * (not main's) — `h-screen` first as a `100vh` fallback for browsers
 * without dynamic-viewport-unit support, `h-dvh` after it to win when
 * supported (an unsupported-unit declare is dropped, not applied, per the
 * CSS cascade — this is the standard fallback pattern, not a guess).
 * `nav` already had `flex-1 overflow-y-auto` before this gate, so if the
 * primary nav list ever gets long enough to not fit, it scrolls
 * internally while the footer (`shrink-0` below) stays pinned at the
 * sidebar's own bottom — Help/Logout never become unreachable, even at a
 * short viewport.
 */
export function Sidebar() {
  const { t } = useTranslation()
  const { signOut } = useAuth()
  const HelpIcon = HELP_ITEM.icon

  return (
    <aside className="hidden w-64 shrink-0 border-e border-border bg-surface lg:sticky lg:top-0 lg:flex lg:h-screen lg:h-dvh lg:flex-col">
      <div className="flex h-16 shrink-0 items-center px-6">
        <Logo variant="full" className="h-7" />
      </div>
      <nav
        aria-label={t('navigation:primary')}
        className="flex-1 overflow-y-auto px-4 py-3"
      >
        <ul className="flex flex-col gap-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            return (
              <li key={item.id}>
                <NavItemLink
                  to={item.path}
                  className={({ isActive }) =>
                    cn(
                      'group relative flex min-h-touch items-center gap-3 rounded-lg ps-3 pe-3 text-sm ' +
                        'transition-colors duration-150 focus-visible:outline focus-visible:outline-2 ' +
                        'focus-visible:outline-offset-2 focus-visible:outline-focus',
                      isActive
                        ? 'bg-primary-soft/70 font-semibold text-primary'
                        : 'font-medium text-ink-muted hover:bg-surface-muted hover:text-ink',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span
                        aria-hidden="true"
                        className={cn(
                          'absolute inset-y-2 start-0 w-1 rounded-full bg-primary transition-opacity duration-150',
                          isActive ? 'opacity-100' : 'opacity-0',
                        )}
                      />
                      <Icon
                        className={cn(
                          'h-5 w-5 shrink-0',
                          isActive ? 'text-primary' : 'text-ink-subtle',
                        )}
                        aria-hidden="true"
                      />
                      {t(`navigation:${item.labelKey}`)}
                    </>
                  )}
                </NavItemLink>
              </li>
            )
          })}
        </ul>
      </nav>
      <div className="shrink-0 border-t border-border p-3">
        {/* Gate 7a — Help had no desktop entry point at all (Gate 3a §3/§17
            handoff finding). Deliberately not part of NAV_ITEMS/the primary
            list above (order/count stays the fixed 7-item contract) — a
            second, smaller destination in the same footer as sign-out,
            mirroring how the mobile More sheet reaches it. */}
        <NavLink
          to={HELP_ITEM.path}
          className={({ isActive }) =>
            cn(
              'flex min-h-touch w-full items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
              isActive ? 'text-primary' : 'text-ink-muted hover:bg-surface-muted hover:text-ink',
            )
          }
        >
          <HelpIcon className="h-5 w-5 shrink-0 text-ink-subtle" aria-hidden="true" />
          {t(`navigation:${HELP_ITEM.labelKey}`)}
        </NavLink>
        <button
          type="button"
          onClick={() => void signOut()}
          className="flex min-h-touch w-full items-center gap-3 rounded-lg px-3 text-sm font-medium text-ink-muted transition-colors duration-150 hover:bg-surface-muted hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <LogOut className="h-5 w-5 shrink-0 text-ink-subtle" aria-hidden="true" />
          {t('navigation:signOut')}
        </button>
      </div>
    </aside>
  )
}
