import { NavLink } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { LogOut } from 'lucide-react'
import { Logo } from '@/components/ui'
import { NAV_ITEMS } from '@/app/navigation'
import { useAuth } from '@/features/auth/AuthProvider'
import { cn } from '@/lib/cn'

/** Desktop persistent sidebar. Hidden below the desktop breakpoint. */
export function Sidebar() {
  const { t } = useTranslation()
  const { signOut } = useAuth()

  return (
    <aside className="hidden w-64 shrink-0 border-e border-border bg-surface lg:flex lg:flex-col">
      <div className="flex h-16 items-center px-6">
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
                <NavLink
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
                </NavLink>
              </li>
            )
          })}
        </ul>
      </nav>
      <div className="border-t border-border p-3">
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
