import { useEffect, useId, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Menu, X } from 'lucide-react'
import { IconButton, LinkButton, Logo, Portal } from '@/components/ui'
import { SUPPORTED_LANGUAGES } from '@/i18n/config'
import { useFocusTrap } from '@/lib/useFocusTrap'
import { useScrollLock } from '@/lib/useScrollLock'
import { cn } from '@/lib/cn'
import { PUBLIC_FOOTER_NAV, PUBLIC_HEADER_NAV } from './publicNavigation'
import { InstallAppButton } from '@/features/pwa/InstallAppButton'

/**
 * Etapa 8B — shared frame for every public (unauthenticated) page: header
 * with logo/nav/CTA, an accessible mobile menu, a skip-to-content link
 * (matching `/app/*`'s own `#main-content` convention), and a footer
 * linking every public route. Deliberately excludes anything the etapa's
 * own contract forbids: no analytics, no cookie banner, no external
 * fonts/images, no new CSP origin, no unverified trust claims.
 *
 * Renders standalone — it is never nested inside `ProtectedRoute`/
 * `PublicOnlyRoute`/`OnboardingGuard`, so it never depends on `useAuth()`
 * resolving first; every public page is reachable immediately regardless
 * of auth status. (`AuthProvider` itself still wraps the whole app in
 * `App.tsx` and starts its own `getSession()` call on every page load —
 * that ambient bootstrap is unchanged by this etapa; see
 * docs/public-site-and-legal.md for why restructuring it was judged
 * higher-risk than this etapa's own scope justifies.)
 */
export function PublicLayout({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation('public')
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuNode, setMenuNode] = useState<HTMLDivElement | null>(null)
  const menuTitleId = useId()

  useScrollLock(menuOpen)
  useFocusTrap(menuNode, menuOpen)

  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [menuOpen])

  // Close the mobile menu automatically on any in-app navigation.
  const closeMenu = () => setMenuOpen(false)

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      'min-h-touch rounded-md px-3 text-sm font-medium transition-colors',
      'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
      isActive ? 'text-primary' : 'text-ink-muted hover:text-ink',
    )

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-[70] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-contrast"
      >
        {t('nav.skipToContent')}
      </a>

      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link
            to="/"
            className="flex items-center rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            <Logo variant="full" className="h-7" />
          </Link>

          <nav
            className="hidden items-center gap-1 lg:flex"
            aria-label={t('nav.home')}
          >
            {PUBLIC_HEADER_NAV.map((item) => (
              <NavLink key={item.id} to={item.path} className={navLinkClass}>
                {t(item.labelKey)}
              </NavLink>
            ))}
          </nav>

          <div className="hidden items-center gap-2 lg:flex">
            <div className="flex items-center gap-1" role="group" aria-label={t('nav.openMenu')}>
              {SUPPORTED_LANGUAGES.map((lng) => (
                <button
                  key={lng}
                  type="button"
                  onClick={() => void i18n.changeLanguage(lng)}
                  aria-pressed={i18n.language.startsWith(lng)}
                  className={cn(
                    'min-h-touch min-w-touch rounded-md px-2.5 text-sm font-medium transition-colors',
                    'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                    i18n.language.startsWith(lng)
                      ? 'bg-primary-soft text-primary'
                      : 'text-ink-muted hover:text-ink',
                  )}
                >
                  {lng.toUpperCase()}
                </button>
              ))}
            </div>
            <Link
              to="/auth/sign-in"
              className="min-h-touch inline-flex items-center rounded-md px-3 text-sm font-medium text-ink-muted hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              {t('nav.signIn')}
            </Link>
            <LinkButton to="/auth/sign-up" variant="primary">
              {t('nav.getStarted')}
            </LinkButton>
          </div>

          <IconButton
            label={t('nav.openMenu')}
            icon={<Menu className="h-5 w-5" />}
            variant="ghost"
            className="lg:hidden"
            onClick={() => setMenuOpen(true)}
          />
        </div>
      </header>

      {menuOpen && (
        <Portal>
          <div className="fixed inset-0 z-[60] md:hidden">
            <div
              className="absolute inset-0 bg-ink/40"
              onClick={closeMenu}
              aria-hidden="true"
            />
            <div
              ref={setMenuNode}
              role="dialog"
              aria-modal="true"
              aria-labelledby={menuTitleId}
              tabIndex={-1}
              className="absolute inset-y-0 end-0 flex w-full max-w-xs flex-col gap-6 bg-surface p-6 shadow-pop"
            >
              <div className="flex items-center justify-between">
                <span id={menuTitleId} className="text-base font-semibold text-ink">
                  {t('nav.openMenu')}
                </span>
                <IconButton
                  label={t('nav.closeMenu')}
                  icon={<X className="h-5 w-5" />}
                  onClick={closeMenu}
                />
              </div>

              <nav className="flex flex-col gap-1" aria-label={t('nav.home')}>
                {PUBLIC_HEADER_NAV.map((item) => (
                  <NavLink
                    key={item.id}
                    to={item.path}
                    onClick={closeMenu}
                    className={({ isActive }) =>
                      cn(
                        'min-h-touch rounded-md px-3 py-2 text-base font-medium transition-colors',
                        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                        isActive ? 'bg-primary-soft text-primary' : 'text-ink hover:bg-surface-muted',
                      )
                    }
                  >
                    {t(item.labelKey)}
                  </NavLink>
                ))}
              </nav>

              <div className="flex items-center gap-1" role="group" aria-label={t('nav.openMenu')}>
                {SUPPORTED_LANGUAGES.map((lng) => (
                  <button
                    key={lng}
                    type="button"
                    onClick={() => void i18n.changeLanguage(lng)}
                    aria-pressed={i18n.language.startsWith(lng)}
                    className={cn(
                      'min-h-touch min-w-touch rounded-md px-3 text-sm font-medium transition-colors',
                      i18n.language.startsWith(lng)
                        ? 'bg-primary-soft text-primary'
                        : 'text-ink-muted hover:text-ink',
                    )}
                  >
                    {lng.toUpperCase()}
                  </button>
                ))}
              </div>

              <div className="mt-auto flex flex-col gap-2 border-t border-border pt-4">
                <Link
                  to="/auth/sign-in"
                  onClick={closeMenu}
                  className="min-h-touch inline-flex items-center justify-center rounded-md px-3 text-sm font-medium text-ink-muted hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  {t('nav.signIn')}
                </Link>
                <LinkButton to="/auth/sign-up" variant="primary" fullWidth onClick={closeMenu}>
                  {t('nav.getStarted')}
                </LinkButton>
              </div>
            </div>
          </div>
        </Portal>
      )}

      <main id="main-content" className="flex-1">
        {children}
      </main>

      <footer className="border-t border-border bg-surface">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6">
          <div className="flex flex-col gap-6 sm:flex-row sm:justify-between">
            <div className="flex flex-col items-start gap-2">
              <Logo variant="full" className="h-6" />
              <p className="max-w-xs text-sm text-ink-subtle">{t('footer.tagline')}</p>
              {/* Etapa 9C — discreet, non-modal install affordance; renders
                  nothing at all when installation isn't currently a real
                  option (docs/pwa-architecture.md § 5.7). */}
              <InstallAppButton variant="ghost" />
            </div>
            <nav aria-label={t('footer.legalHeading')}>
              <ul className="flex flex-col gap-2 sm:items-end">
                {PUBLIC_FOOTER_NAV.map((item) => (
                  <li key={item.id}>
                    <Link
                      to={item.path}
                      className="text-sm text-ink-muted hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                    >
                      {t(item.labelKey)}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
          <p className="text-xs text-ink-subtle">
            {t('footer.copyright', { year: new Date().getFullYear() })}
          </p>
        </div>
      </footer>
    </div>
  )
}
