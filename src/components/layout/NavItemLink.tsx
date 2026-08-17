import { createContext, useContext } from 'react'
import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'

/**
 * Gate 7a.1 — lets the `/dev/app-shell` preview harness supply a real,
 * deterministic "as-if-active" path (read from its own `?context=` query
 * param) instead of the actual browser pathname. A second, nested Router
 * isn't supported by react-router (confirmed: `<Router>`-family components,
 * including `<MemoryRouter>`, throw if mounted inside another Router
 * context), and the harness's real pathname can never literally be one of
 * `NAV_ITEMS`' absolute `/app/*` paths (that would collide with the real,
 * `ProtectedRoute`-guarded routes). `null` — the default, and the only
 * value ever used in the real app — means "use real matching," identical to
 * `<NavLink>`'s own behavior; this context has zero effect in production.
 */
const ActivePathOverrideContext = createContext<string | null>(null)
export const ActivePathOverrideProvider = ActivePathOverrideContext.Provider

/**
 * Faithfully replicates react-router-dom's own `NavLink` isActive algorithm
 * (`pathname === to || pathname.startsWith(to + '/')`, read directly from
 * its source) so real-app behavior is byte-identical to using `<NavLink>`
 * directly — e.g. Money stays marked active while viewing
 * `/app/money/:accountId`, exactly as it does today.
 */
function isRealMatch(pathname: string, to: string): boolean {
  return pathname === to || pathname.startsWith(`${to}/`)
}

interface NavItemLinkProps {
  to: string
  className: (args: { isActive: boolean }) => string
  children: ReactNode | ((args: { isActive: boolean }) => ReactNode)
  onClick?: () => void
}

/**
 * Drop-in for `<NavLink>`, used only by `Sidebar`/`MobileNavigation`'s
 * primary destination list, so both can honor `ActivePathOverrideContext`.
 * `<NavLink>` itself has no supported way to override its internal
 * isActive/`aria-current` computation — both are always derived from the
 * real `useLocation()` (confirmed by reading `NavLink`'s own source: an
 * explicitly-passed `aria-current` prop is consumed only as the *label* to
 * use *when* it decides the item is active, never as a forced override).
 * Outside the dev harness (no `ActivePathOverrideProvider` ancestor), this
 * component's behavior is byte-identical to `<NavLink>`.
 */
export function NavItemLink({ to, className, children, onClick }: NavItemLinkProps) {
  const location = useLocation()
  const override = useContext(ActivePathOverrideContext)
  const isActive = override !== null ? to === override : isRealMatch(location.pathname, to)

  return (
    <Link to={to} onClick={onClick} aria-current={isActive ? 'page' : undefined} className={className({ isActive })}>
      {typeof children === 'function' ? children({ isActive }) : children}
    </Link>
  )
}
