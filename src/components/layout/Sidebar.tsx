import { NavLink } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Logo } from '@/components/ui'
import { NAV_ITEMS } from '@/app/navigation'
import { cn } from '@/lib/cn'

/** Desktop / tablet persistent sidebar. Hidden on phones. */
export function Sidebar() {
  const { t } = useTranslation()

  return (
    <aside className="hidden w-64 shrink-0 border-e border-border bg-surface md:flex md:flex-col">
      <div className="flex h-16 items-center px-6">
        <Logo variant="full" className="h-7" />
      </div>
      <nav aria-label={t('nav.primary')} className="flex-1 overflow-y-auto px-3 py-2">
        <ul className="flex flex-col gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            return (
              <li key={item.id}>
                <NavLink
                  to={item.path}
                  className={({ isActive }) =>
                    cn(
                      'flex min-h-touch items-center gap-3 rounded-md px-3 text-sm font-medium ' +
                        'transition-colors focus-visible:outline focus-visible:outline-2 ' +
                        'focus-visible:outline-offset-2 focus-visible:outline-focus',
                      isActive
                        ? 'bg-primary-soft text-primary'
                        : 'text-ink-muted hover:bg-surface-muted hover:text-ink',
                    )
                  }
                >
                  <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                  {t(`nav.${item.labelKey}`)}
                </NavLink>
              </li>
            )
          })}
        </ul>
      </nav>
    </aside>
  )
}
