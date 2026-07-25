import { NavLink } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Plus } from 'lucide-react'
import { MOBILE_PRIMARY, MOBILE_SECONDARY } from '@/app/navigation'
import type { NavItem } from '@/app/navigation'
import { cn } from '@/lib/cn'

function BarLink({ item }: { item: NavItem }) {
  const { t } = useTranslation()
  const Icon = item.icon
  return (
    <NavLink
      to={item.path}
      className={({ isActive }) =>
        cn(
          'flex min-h-touch min-w-touch flex-col items-center justify-center gap-1 rounded-md px-2 py-1 ' +
            'whitespace-nowrap transition-colors duration-150 focus-visible:outline focus-visible:outline-2 ' +
            'focus-visible:outline-offset-2 focus-visible:outline-focus',
          isActive ? 'text-primary' : 'text-ink-muted hover:text-ink',
        )
      }
    >
      <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span className="text-xs font-medium leading-none">
        {t(`navigation:${item.shortLabelKey ?? item.labelKey}`)}
      </span>
    </NavLink>
  )
}

/**
 * Phone bottom navigation — five positions: Today, Money, a raised central Add
 * button, Plans and AI. Remaining destinations live in the header menu sheet.
 * Hidden on tablet and desktop. Its height is exposed via CSS custom property
 * `--mobile-nav-h` so the shell can reserve exactly enough bottom padding.
 */
export function MobileNavigation({ onAdd }: { onAdd?: () => void }) {
  const { t } = useTranslation()

  return (
    <nav
      aria-label={t('navigation:primary')}
      style={{ ['--mobile-nav-h' as string]: '4rem' }}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <div className="mx-auto flex h-[var(--mobile-nav-h)] max-w-xl items-stretch justify-between px-1">
        {MOBILE_PRIMARY.map((item) => (
          <BarLink key={item.id} item={item} />
        ))}

        <div className="flex shrink-0 items-center justify-center">
          <button
            type="button"
            onClick={onAdd}
            aria-label={t('navigation:add')}
            className="-mt-6 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-contrast shadow-pop transition-all duration-150 hover:bg-primary-hover active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            <Plus className="h-6 w-6" aria-hidden="true" />
          </button>
        </div>

        {MOBILE_SECONDARY.map((item) => (
          <BarLink key={item.id} item={item} />
        ))}
      </div>
    </nav>
  )
}
