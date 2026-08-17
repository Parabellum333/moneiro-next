import { useTranslation } from 'react-i18next'
import { Plus } from 'lucide-react'
import { MOBILE_PRIMARY, MOBILE_SECONDARY } from '@/app/navigation'
import type { NavItem } from '@/app/navigation'
import { cn } from '@/lib/cn'
import { NavItemLink } from './NavItemLink'

/**
 * Gate 7a.1 — the active indicator can never rely on color alone (§2 of
 * this gate's own instructions): a soft pill behind the icon, plus the
 * existing primary-color icon/label, together give a real shape/contrast
 * difference a color-blind or low-vision user can still perceive, not just
 * a subtle icon/text tint shift. `aria-current="page"` comes from
 * `NavItemLink`'s real-match computation (see that file — a drop-in for
 * `NavLink` that also honors the dev-preview harness's active-path
 * override), unchanged in production.
 */
function BarLink({ item }: { item: NavItem }) {
  const { t } = useTranslation()
  const Icon = item.icon
  return (
    <NavItemLink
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
      {({ isActive }) => (
        <>
          <span
            className={cn(
              'flex h-7 w-11 items-center justify-center rounded-full transition-colors duration-150',
              isActive && 'bg-primary-soft',
            )}
          >
            <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
          </span>
          <span className="text-xs font-medium leading-none">
            {t(`navigation:${item.shortLabelKey ?? item.labelKey}`)}
          </span>
        </>
      )}
    </NavItemLink>
  )
}

/**
 * Phone bottom navigation — Gate 3a §17 decision 2: exactly four persistent
 * destinations (Today, Money, Plans, Settings) plus a raised central Add
 * button. Remaining destinations (Documents, Reports, Moneiro AI, Help) live
 * in the header menu sheet, not here. Hidden on tablet and desktop. Its
 * height is exposed via CSS custom property `--mobile-nav-h` so the shell
 * can reserve exactly enough bottom padding.
 *
 * Uses its own `navigation:primaryMobile` accessible name, distinct from
 * `Sidebar`'s `navigation:primary` — both render a `<nav aria-label>` with
 * the same role, and Tailwind's breakpoint classes only visually (CSS
 * `display`) hide whichever one doesn't apply at the current viewport;
 * giving them distinct names keeps the two landmarks unique regardless of
 * whether a given accessibility-tree scan resolves that CSS.
 */
export function MobileNavigation({ onAdd }: { onAdd?: () => void }) {
  const { t } = useTranslation()

  return (
    <nav
      aria-label={t('navigation:primaryMobile')}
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
