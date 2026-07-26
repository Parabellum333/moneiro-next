import { Suspense, useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { LogOut, Menu, Plus } from 'lucide-react'
import { Sidebar } from './Sidebar'
import { MobileNavigation } from './MobileNavigation'
import { BottomSheet, Button, IconButton, Logo } from '@/components/ui'
import { MOBILE_MENU } from '@/app/navigation'
import type { NavItem } from '@/app/navigation'
import { useAuth } from '@/features/auth/AuthProvider'
import { AddFlow } from '@/features/finance/components/AddFlow'
import { HouseholdGate } from '@/components/routing/HouseholdGate'
import { RouteFallback } from '@/components/routing/RouteFallback'
import { cn } from '@/lib/cn'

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

        <main
          id="main-content"
          className="mx-auto w-full max-w-6xl flex-1 px-4 pb-[calc(4rem+env(safe-area-inset-bottom)+1.5rem)] pt-6 sm:px-6 lg:px-8 lg:pb-12 lg:pt-10"
        >
          <HouseholdGate>
            <Suspense fallback={<RouteFallback />}>
              <Outlet />
            </Suspense>
          </HouseholdGate>
        </main>
      </div>

      <MobileNavigation onAdd={() => setAddOpen(true)} />

      {/* Desktop add affordance (phones use the bottom-bar centre button). */}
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
