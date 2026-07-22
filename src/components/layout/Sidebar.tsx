import { NavLink } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Logo } from '@/components/ui'
import { NAV_ITEMS } from '@/app/navigation'
import { cn } from '@/lib/cn'

/** Desktop / tablet persistent sidebar. Hidden on phones. */
export function Sidebar() {
  const { t } = useTranslation()

  return (
    <aside className="hidden w-60 shrink-0 border-e border-border bg-surface md:flex md:flex-col lg:w-64">
      <div className="flex h-16 items-center px-5 lg:px-6">
        <Logo variant="full" className="h-7" />
      </div>
      <nav
        aria-label={t('nav.primary')}
        className="flex-1 overflow-y-auto px-3 py-3 lg:px-4"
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
                      {t(`nav.${item.labelKey}`)}
                    </>
                  )}
                </NavLink>
              </li>
            )
          })}
        </ul>
      </nav>
    </aside>
  )
}
