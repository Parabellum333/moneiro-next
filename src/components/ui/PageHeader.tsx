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
 * dependency on any specific page.
 *
 * Class values below are pixel-matched against the real, pre-existing
 * AccountDetailPage.tsx/DebtContractPage.tsx markup (Gate 6's first real
 * adopters) — no `gap` on the title/description wrapper (neither original
 * had one) and `shrink-0` on the actions wrapper (AccountDetailPage's
 * original had it, preventing two action buttons from ever shrinking the
 * title). A different real header shape exists elsewhere (e.g.
 * FxConverterPage.tsx/CategoriesPage.tsx use `gap-1` directly between
 * title and description, with no actions at all) — deliberately not
 * accommodated here rather than adding a second spacing variant for a
 * cosmetic 4px difference; see docs/ui-design-foundations.md's backlog.
 */
export function PageHeader({ title, description, actions, as: Heading = 'h1', className }: PageHeaderProps) {
  return (
    <header className={cn('flex flex-wrap items-start justify-between gap-4', className)}>
      <div className="flex min-w-0 flex-col">
        <Heading className="text-2xl font-semibold tracking-tight text-ink">{title}</Heading>
        {description && <p className="text-sm text-ink-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  )
}
