import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/cn'

interface EmptyStateProps {
  icon?: LucideIcon
  title: ReactNode
  description?: ReactNode
  /** Primary + secondary actions, already localized. */
  actions?: ReactNode
  /**
   * The heading level for `title`. Defaults to `3`, correct for the common
   * case — an empty state nested under a section's own `h2` (e.g. a Plans
   * tab, RecurringTab's occurrence list). Pass `2` when this empty state is
   * the first heading after a page's own `h1`, with no section `h2` in
   * between (e.g. MoneyPage's zero-accounts state) — passing the wrong
   * level for a given placement is a real `heading-order` a11y defect (see
   * `docs/ui-quality-guardrails.md`'s baseline history), not a styling
   * choice, so choose it by what precedes this component in the real page,
   * not by what "looks right".
   */
  headingLevel?: 2 | 3
  className?: string
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  actions,
  headingLevel = 3,
  className,
}: EmptyStateProps) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3'
  return (
    <div
      className={cn(
        'flex flex-col items-center gap-4 rounded-xl border border-border ' +
          'bg-surface px-6 py-10 text-center',
        className,
      )}
    >
      {Icon && (
        <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-soft text-primary">
          <Icon className="h-7 w-7" aria-hidden="true" />
        </span>
      )}
      <div className="flex max-w-md flex-col gap-2">
        <Heading className="text-base font-semibold text-ink">{title}</Heading>
        {description && <p className="text-sm text-ink-muted">{description}</p>}
      </div>
      {actions && (
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:justify-center">
          {actions}
        </div>
      )}
    </div>
  )
}
