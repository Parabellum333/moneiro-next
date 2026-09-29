import { Suspense, useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { LogOut, Menu, Plus } from 'lucide-react'
import { AdvancedRouteGuard } from '@/features/displayMode/AdvancedRouteGuard'
import { Sidebar } from './Sidebar'
import { MobileNavigation } from './MobileNavigation'
import { BottomSheet, Button, IconButton, Logo } from '@/components/ui'
import { MOBILE_MENU } from '@/app/navigation'
import type { NavItem } from '@/app/navigation'
import { useAuth } from '@/features/auth/AuthProvider'
import { useDiagnosticsVisit } from '@/features/diagnostics/useDiagnosticsVisit'
import { AddFlow } from '@/features/finance/components/AddFlow'
import { HouseholdGate } from '@/components/routing/HouseholdGate'
import { RouteFallback } from '@/components/routing/RouteFallback'
import { cn } from '@/lib/cn'

/**
 * Gate 7a — moves focus to `<main>` on every real route change (pathname
 * only, never search/hash — so a tab switch via `?tab=` on e.g. PlansPage
 * never steals focus), skipping the very first render (initial hard load
 * already has its own natural focus position; this is for in-app SPA
 * navigation only). Never fires on modal/sheet open — none of AppShell's
 * own modals (AddFlow, the header menu sheet) change the URL pathname, they
 * are local `useState` toggles. `main` carries `tabIndex={-1}` (below) so it
 * can receive focus programmatically without becoming a permanent Tab stop.
 *
 * Gate 7a.2 — `focus({ preventScroll: true })`, not plain `focus()`:
 * confirmed by direct reproduction in real Chromium (mobile viewport) that
 * the browser's own default scroll-into-view behavior on a plain
 * `main.focus()` call scrolls the page down by exactly the mobile header's
 * height (56px), pushing the non-sticky header (and the More sheet
 * trigger inside it) fully off-screen above the viewport — independent of
 * *when* focus() fires; it is the browser's own focus-scroll heuristic,
 * not a route-change-specific bug. `preventScroll: true` keeps the
 * existing scroll-anchored screen-reader/keyboard focus contract (main
 * still genuinely receives focus — confirmed unchanged by direct
 * measurement) while leaving `window.scrollY` untouched.
 *
 * The `isFirstRender` ref guard above is also insufficient on its own:
 * React 18 StrictMode's dev-only double-invocation of effects (mount →
 * cleanup → mount again, synchronously, before paint) runs this effect
 * body twice on the very first real mount without resetting the ref
 * (`useRef` state survives across that simulated remount) — the first
 * pass flips `isFirstRender.current` to `false` and skips; the second
 * pass then sees `false` and calls focus() anyway, confirmed by direct
 * reproduction (`document.activeElement` was already `<main>` at
 * `scrollY=56` immediately after a fresh dev-server load, before any real
 * navigation ever occurred). This is dev-only (StrictMode's double-invoke
 * is stripped from production builds), but `preventScroll` neutralizes its
 * only user-visible symptom either way — the underlying dev-mode
 * double-focus itself is not otherwise addressed here as it would require
 * either accepting a component remount (real, not simulated) or a
 * different one-shot-guard primitive, out of this fix's minimal scope for
 * a symptom that doesn't reach production.
 */
function useRouteChangeFocus(ref: RefObject<HTMLElement | null>): void {
  const { pathname } = useLocation()
  const isFirstRender = useRef(true)

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false
      return
    }
    ref.current?.focus({ preventScroll: true })
  }, [pathname, ref])
}

/**
 * Application frame: persistent sidebar on desktop/tablet, bottom navigation on
 * phones, with a shared scrollable content region. The mobile header carries a
 * menu button that opens a sheet with the secondary destinations.
 */
export function AppShell() {
  const { t } = useTranslation()
  const { signOut } = useAuth()
  const [addOpen, setAddOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const mainRef = useRef<HTMLElement>(null)
  useRouteChangeFocus(mainRef)
  // AN-1 — one surface-visit record per in-app navigation (no-op unless the
  // user opted in via Settings → Privacy & security).
  useDiagnosticsVisit()

  return (
    <div className="flex min-h-screen bg-canvas">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-surface focus:px-4 focus:py-2 focus:text-ink focus:shadow-pop"
      >
        {t('accessibility:skipToContent')}
      </a>

      <Sidebar />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b border-border bg-surface px-4 sm:px-6 lg:hidden">
          <Logo variant="full" className="h-6" />
          <IconButton
            label={t('accessibility:openMenu')}
            icon={<Menu className="h-5 w-5" />}
            onClick={() => setMenuOpen(true)}
          />
        </header>

        {/* Gate 7a.1 — `focus:outline-none` only, deliberately no
            `focus-visible:outline`: Chromium's `:focus-visible` heuristic
            treats a programmatic `.focus()` call on a non-interactive
            element (main is never a normal Tab stop — see `tabIndex={-1}`)
            as visible-worthy, which produced a large persistent blue
            rectangle around the entire content region on every route
            change. `main` itself is not an interactive control and isn't
            part of the tab order, so it needs no visible focus ring of its
            own; the skip link already has its own clear, independent focus
            treatment (background + shadow, not outline-based) below, and
            every real interactive control (links, buttons) keeps its own
            `focus-visible:outline` untouched. */}
        <main
          id="main-content"
          ref={mainRef}
          tabIndex={-1}
          className="mx-auto w-full max-w-6xl flex-1 px-4 pb-[calc(4rem+env(safe-area-inset-bottom)+1.5rem)] pt-6 sm:px-6 lg:pb-12 lg:pt-10 lg:ps-8 lg:pe-[var(--fab-gutter)] focus:outline-none"
        >
          <HouseholdGate>
            {/* Gate 12-b — § 7's Advanced-route rule, applied in ONE place.
                It sits here rather than in `routes.tsx` deliberately: the
                route table, its paths and every deep-link literal stay exactly
                as they were, and a future route inherits the rule by existing
                rather than by remembering to opt in. It is purely a display
                rule — it runs inside ProtectedRoute/ProfileGate, so it can
                neither grant nor revoke anything. */}
            <AdvancedRouteGuard>
              <Suspense fallback={<RouteFallback />}>
                <Outlet />
              </Suspense>
            </AdvancedRouteGuard>
          </HouseholdGate>
        </main>
      </div>

      <MobileNavigation onAdd={() => setAddOpen(true)} />

      {/* Desktop add affordance (phones use the bottom-bar centre button).

          Gate 9a.1 — the FAB is `fixed` to the VIEWPORT, so at desktop widths
          it floated over the right edge of `main`, physically covering real
          controls: a geometric audit found 24 intersections across Today and
          Money at 1024x600, 1366x768 and 1440x900 (transaction Archive
          buttons, Today's shortcut links, account rows). `main` now reserves
          a real gutter for it (`lg:pe-[var(--fab-gutter)]`, defined in
          global.css from this element's own `end-8` offset + its 56px width +
          breathing room), so no content can ever sit underneath. Reserved
          centrally, once, in the shell — never patched per page or per row.
          Mobile is untouched: below `lg` this button does not render at all
          and the bottom bar's centre button remains the Add action. */}
      <button
        type="button"
        onClick={() => setAddOpen(true)}
        aria-label={t('navigation:add')}
        className="fixed bottom-8 end-8 z-30 hidden h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-contrast shadow-pop transition-all duration-150 hover:bg-primary-hover active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus lg:inline-flex"
      >
        <Plus className="h-6 w-6" aria-hidden="true" />
      </button>

      {/* Central Add flow: transaction / transfer / account. */}
      <Suspense fallback={null}>
        <AddFlow open={addOpen} onClose={() => setAddOpen(false)} />
      </Suspense>

      {/* Header menu sheet — secondary destinations. */}
      <BottomSheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={t('navigation:menu')}
        closeLabel={t('common:close')}
      >
        <ul className="flex flex-col gap-1">
          {MOBILE_MENU.map((item) => (
            <li key={item.id}>
              <MenuLink item={item} onNavigate={() => setMenuOpen(false)} />
            </li>
          ))}
        </ul>
        <div className="mt-4 border-t border-border pt-4">
          <Button
            variant="secondary"
            fullWidth
            leadingIcon={<LogOut className="h-5 w-5" aria-hidden="true" />}
            onClick={() => {
              setMenuOpen(false)
              void signOut()
            }}
          >
            {t('navigation:signOut')}
          </Button>
        </div>
      </BottomSheet>
    </div>
  )
}

function MenuLink({
  item,
  onNavigate,
}: {
  item: NavItem
  onNavigate: () => void
}) {
  const { t } = useTranslation()
  const Icon = item.icon
  return (
    <NavLink
      to={item.path}
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          'flex min-h-touch items-center gap-3 rounded-md px-3 text-base font-medium ' +
            'transition-colors duration-150 focus-visible:outline focus-visible:outline-2 ' +
            'focus-visible:outline-offset-2 focus-visible:outline-focus',
          isActive ? 'bg-primary-soft text-primary' : 'text-ink hover:bg-surface-muted',
        )
      }
    >
      <Icon className="h-5 w-5 shrink-0 text-ink-subtle" aria-hidden="true" />
      {t(`navigation:${item.labelKey}`)}
    </NavLink>
  )
}
