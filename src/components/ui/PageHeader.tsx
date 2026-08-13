import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

interface PageHeaderProps {
  title: ReactNode
  description?: ReactNode
  /** Primary/secondary actions, already localized — rendered as-is, no
   *  layout assumptions about what they are. */
  actions?: ReactNode
  /** The heading element to render — `h1` for a real page title (the
   *  default), `h2` when this header sits inside a surface that already has
   *  its own `h1` (e.g. a modal, a tab panel under a page heading). */
  as?: 'h1' | 'h2'
  className?: string
}

/**
 * Premium 1.0 Gate 5 — the page-title/description/actions header pattern
 * already repeated (hand-written) across MoneyPage, CategoriesPage,
 * StatementsListPage, GoalDetailPage, DebtContractPage, AccountDetailPage,
 * and others (`<header><h1>…</h1>{actions}</header>`), consolidated into one
 * primitive. Purely presentational — no routing, no business logic, no
 * dependency on any specific page. Migrating existing pages to use this is
 * Gate 6's job, not this gate's.
 */
export function PageHeader({ title, description, actions, as: Heading = 'h1', className }: PageHeaderProps) {
  return (
    <header className={cn('flex flex-wrap items-start justify-between gap-4', className)}>
      <div className="flex min-w-0 flex-col gap-1">
        <Heading className="text-2xl font-semibold tracking-tight text-ink">{title}</Heading>
        {description && <p className="text-sm text-ink-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
