import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Inbox, Scale } from 'lucide-react'
import { Alert, Badge, BackLink, Button, Card, EmptyState, ErrorState, Input, Skeleton } from '@/components/ui'
import { formatMoney } from '@/features/finance/money'
import { IMPORT_STATUS_TONE, isLifecycleReadOnly, LINE_FILTERS } from '../statementsContract'
import type { LineFilter } from '../statementsContract'
import type { LineTally } from '../statementsModel'

/**
 * Premium 1.0 Gate 9b-b — the statement detail surface, as a PURE view.
 *
 * It owns the identity of the import, the shape of the line list and every
 * honesty disclosure. It does NOT own a single line's actions: those live in
 * `StatementLineItem`, which the container passes in as `children`. That split
 * is deliberate — this gate reshapes the statement surface, and Gate 9b-c
 * reshapes the matching interaction inside a line. Keeping the boundary here
 * means 9b-c can replace the line item without touching this file.
 */

export interface StatementIdentity {
  accountName: string | null
  currency: string
  format: string
  fileName: string | null
  status: string
  importedLabel: string
  periodLabel: string | null
  openingBalance: string | null
  closingBalance: string | null
}

export interface StatementDetailViewProps {
  /** How many rows were actually LOADED — `rows.length` of the bounded page.
   *  The tally counts the same rows; this is passed separately so the view can
   *  never quote a total it did not render. */
  loadedCount: number
  identity: StatementIdentity | null
  isLoading: boolean
  isError: boolean
  /** Null when the import does not exist or is not visible to this household. */
  notFound: boolean
  tally: LineTally
  /** How many lines survive the current filter + search. */
  visibleCount: number
  filter: LineFilter
  onFilterChange: (filter: LineFilter) => void
  search: string
  onSearchChange: (search: string) => void
  /** True when Gate 9b-a capped the line read for this import. */
  linesTruncated: boolean
  /** True when the candidate/match reads were capped, so suggestions may be partial. */
  candidatesTruncated: boolean
  /** Reconcile destination, or null when the account is not resolved yet. */
  reconcileHref: string | null
  onReconcile: () => void
  language: string
  /** The real, already-built line items. */
  children: ReactNode
}

export function StatementDetailView({
  identity,
  loadedCount,
  isLoading,
  isError,
  notFound,
  tally,
  visibleCount,
  filter,
  onFilterChange,
  search,
  onSearchChange,
  linesTruncated,
  candidatesTruncated,
  reconcileHref,
  onReconcile,
  language,
  children,
}: StatementDetailViewProps) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])

  if (isLoading) {
    return (
      <div className="flex flex-col gap-6">
        <BackLink to="/app/money/statements">{t('reconciliation:detail.back')}</BackLink>
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (isError) {
    return (
      <div className="flex flex-col gap-6">
        <BackLink to="/app/money/statements">{t('reconciliation:detail.back')}</BackLink>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          {t('reconciliation:detail.title')}
        </h1>
        <ErrorState title={t('errors:routeErrorTitle')}>{t('reconciliation:errors.generic')}</ErrorState>
      </div>
    )
  }

  if (notFound || !identity) {
    return (
      <div className="flex flex-col gap-6">
        <BackLink to="/app/money/statements">{t('reconciliation:detail.back')}</BackLink>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          {t('reconciliation:detail.title')}
        </h1>
        <ErrorState tone="warning" title={t('reconciliation:detail.notFound')} linkTo="/app/money/statements" linkLabel={t('reconciliation:detail.back')}>
          {t('reconciliation:detail.notFoundHint')}
        </ErrorState>
      </div>
    )
  }

  const readOnly = isLifecycleReadOnly(identity.status)
  const money = (value: string) => formatMoney(value, identity.currency, language)

  return (
    /* Gate 9b-b.1 — the lifecycle and the truncation flags are published as
       data, not inferred from copy. A report that reads prose reads the
       translation, and eventually reads it wrong. */
    <div
      className="flex flex-col gap-6"
      data-statement-surface="detail"
      data-statement-lifecycle={identity.status}
      data-statement-readonly={readOnly ? 'true' : 'false'}
      data-loaded-count={loadedCount}
      data-lines-truncated={linesTruncated ? 'true' : 'false'}
      data-candidates-truncated={candidatesTruncated ? 'true' : 'false'}
    >
      <BackLink to="/app/money/statements">{t('reconciliation:detail.back')}</BackLink>

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            {identity.accountName ?? t('reconciliation:detail.title')}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
            <Badge tone={IMPORT_STATUS_TONE[identity.status as keyof typeof IMPORT_STATUS_TONE] ?? 'neutral'}>
              {t(`reconciliation:statements.status.${identity.status}` as 'reconciliation:statements.status.staging')}
            </Badge>
            <span className="uppercase">{identity.format}</span>
            <span aria-hidden="true">·</span>
            <span>{identity.currency}</span>
            <span aria-hidden="true">·</span>
            <span>{identity.importedLabel}</span>
          </div>
          {/* The lifecycle in words — never colour alone. */}
          <p className="max-w-prose text-xs text-ink-subtle">
            {t(`reconciliation:statements.statusExplain.${identity.status}` as 'reconciliation:statements.statusExplain.staging')}
          </p>
        </div>
        {reconcileHref && (
          <Button
            variant="secondary"
            leadingIcon={<Scale className="h-5 w-5" aria-hidden="true" />}
            onClick={onReconcile}
          >
            {/* Same destination either way; a finalized statement is read-only,
                so inviting the user to "Reconcile" it would promise an action
                the lifecycle no longer allows. */}
            {readOnly
              ? t('reconciliation:detail.viewReconciliation')
              : t('reconciliation:actions.reconcile')}
          </Button>
        )}
      </header>

      <section className="flex flex-col gap-3" aria-labelledby="statement-summary-heading">
        <h2 id="statement-summary-heading" className="text-lg font-semibold text-ink">
          {t('reconciliation:detail.summary')}
        </h2>
        <Card elevation="plain" className="p-4">
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Fact
              label={t('reconciliation:detail.factRows')}
              value={String(tally.total)}
              financialField="rows"
            />
            <Fact label={t('reconciliation:detail.factOpen')} value={String(tally.open)} tone={tally.open > 0 ? 'warning' : 'muted'} />
            <Fact label={t('reconciliation:detail.factMatched')} value={String(tally.matched)} />
            <Fact label={t('reconciliation:detail.factIgnored')} value={String(tally.ignored)} />
            {identity.periodLabel && (
              <Fact label={t('reconciliation:statements.period')} value={identity.periodLabel} />
            )}
            {identity.fileName && (
              <Fact label={t('reconciliation:detail.factFile')} value={identity.fileName} />
            )}
            {identity.openingBalance != null && (
              <Fact label={t('reconciliation:reconcile.opening')} value={money(identity.openingBalance)} />
            )}
            {identity.closingBalance != null && (
              <Fact label={t('reconciliation:reconcile.closing')} value={money(identity.closingBalance)} />
            )}
          </dl>
        </Card>

        {readOnly && <Alert tone="info">{t('reconciliation:detail.completedReadonly')}</Alert>}
        {linesTruncated && (
          <Alert tone="warning">{t('reconciliation:bounded.lines', { count: loadedCount })}</Alert>
        )}
        {candidatesTruncated && <Alert tone="info">{t('reconciliation:bounded.candidates')}</Alert>}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="statement-lines-heading">
        <h2 id="statement-lines-heading" className="text-lg font-semibold text-ink">
          {t('reconciliation:detail.lines')}
        </h2>

        <div
          role="tablist"
          aria-label={t('reconciliation:detail.filterLabel')}
          className="inline-flex flex-wrap gap-1 rounded-lg bg-surface-muted p-1"
        >
          {LINE_FILTERS.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={filter === id}
              onClick={() => onFilterChange(id)}
              className={
                'min-h-touch rounded-md px-4 text-sm font-medium transition-colors ' +
                (filter === id ? 'bg-surface text-ink shadow-card' : 'text-ink-muted hover:text-ink')
              }
            >
              {t(`reconciliation:detail.filter.${id}` as 'reconciliation:detail.filter.all')}
            </button>
          ))}
        </div>

        <Input
          label={t('reconciliation:detail.search')}
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
        />

        {/* The scope this list actually covers, stated rather than implied. */}
        {/* When the read was capped, `tally.total` is the number of rows LOADED,
            not the statement's total — so the sentence says exactly that instead
            of quietly redefining "total". */}
        <p role="status" className="text-xs text-ink-subtle">
          {linesTruncated
            ? t('reconciliation:detail.showingCountTruncated', {
                visible: visibleCount,
                total: tally.total,
              })
            : t('reconciliation:detail.showingCount', {
                visible: visibleCount,
                total: tally.total,
              })}
        </p>

        {tally.total === 0 ? (
          <EmptyState
            icon={Inbox}
            title={t('reconciliation:detail.emptyImport')}
            description={t('reconciliation:detail.emptyImportHint')}
          />
        ) : visibleCount === 0 ? (
          <Alert tone="info">{t('reconciliation:detail.noneMatchFilter')}</Alert>
        ) : (
          <ul className="flex flex-col gap-3">{children}</ul>
        )}
      </section>
    </div>
  )
}

function Fact({
  label,
  value,
  tone,
  financialField,
}: {
  label: string
  value: string
  tone?: 'warning' | 'muted'
  /** Marks a figure the preview audit measures against the viewport. */
  financialField?: string
}) {
  const valueClass =
    tone === 'warning' ? 'text-warning' : tone === 'muted' ? 'text-ink-muted' : 'text-ink'
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd
        className={'truncate text-sm font-medium tabular-nums ' + valueClass}
        data-financial-field={financialField}
      >
        {value}
      </dd>
    </div>
  )
}
