import { useState } from 'react'
import { NavLink } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Plus, MoreHorizontal } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { BottomSheet, Button } from '@/components/ui'
import {
  MOBILE_PRIMARY,
  MOBILE_SECONDARY,
  MOBILE_MORE,
} from '@/app/navigation'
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
          'flex min-h-touch min-w-touch flex-col items-center justify-center gap-0.5 rounded-md px-1 py-1 ' +
            'whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
          isActive ? 'text-primary' : 'text-ink-muted',
        )
      }
    >
      <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span className="text-xs font-medium leading-none">
        {t(`nav.${item.shortLabelKey ?? item.labelKey}`)}
      </span>
    </NavLink>
  )
}

/**
 * Phone bottom navigation. A raised central "Add" button sits between the two
 * primary destinations and the secondary ones; remaining destinations live in a
 * "More" bottom sheet. Hidden on tablet and desktop.
 */
export function MobileNavigation({ onAdd }: { onAdd?: () => void }) {
  const { t } = useTranslation()
  const [moreOpen, setMoreOpen] = useState(false)

  return (
    <>
      <nav
        aria-label={t('nav.primary')}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <div className="mx-auto flex max-w-xl items-stretch justify-between px-0">
          {MOBILE_PRIMARY.map((item) => (
            <BarLink key={item.id} item={item} />
          ))}

          <div className="flex shrink-0 items-center justify-center">
            <button
              type="button"
              onClick={onAdd}
              aria-label={t('nav.add')}
              className="-mt-6 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-contrast shadow-pop transition-colors hover:bg-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              <Plus className="h-6 w-6" aria-hidden="true" />
            </button>
          </div>

          {MOBILE_SECONDARY.map((item) => (
            <BarLink key={item.id} item={item} />
          ))}

          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
            className="flex min-h-touch min-w-touch flex-col items-center justify-center gap-0.5 rounded-md px-1 py-1 whitespace-nowrap text-ink-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            <MoreHorizontal className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="text-xs font-medium leading-none">
              {t('nav.more')}
            </span>
          </button>
        </div>
      </nav>

      <BottomSheet
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        title={t('nav.more')}
        closeLabel={t('common.close')}
      >
        <ul className="flex flex-col gap-1">
          {MOBILE_MORE.map((item) => (
            <li key={item.id}>
              <MoreLink item={item} onNavigate={() => setMoreOpen(false)} />
            </li>
          ))}
        </ul>
        <div className="mt-4">
          <Button variant="secondary" fullWidth onClick={() => setMoreOpen(false)}>
            {t('common.close')}
          </Button>
        </div>
      </BottomSheet>
    </>
  )
}

function MoreLink({
  item,
  onNavigate,
}: {
  item: NavItem
  onNavigate: () => void
}) {
  const { t } = useTranslation()
  const Icon: LucideIcon = item.icon
  return (
    <NavLink
      to={item.path}
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          'flex min-h-touch items-center gap-3 rounded-md px-3 text-base font-medium ' +
            'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
          isActive ? 'bg-primary-soft text-primary' : 'text-ink hover:bg-surface-muted',
        )
      }
    >
      <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
      {t(`nav.${item.labelKey}`)}
    </NavLink>
  )
}
