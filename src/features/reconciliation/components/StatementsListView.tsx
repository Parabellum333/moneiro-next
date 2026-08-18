import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FileUp, Inbox } from 'lucide-react'
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Skeleton,
} from '@/components/ui'
import {
  IMPORT_STATUS_TONE,
  STATEMENTS_CARDS_CLASS,
  STATEMENTS_TABLE_CLASS,
} from '../statementsContract'
import type { StatementRow } from '../statementsModel'

/**
 * Premium 1.0 Gate 9b-b — the Statements list, as a PURE view.
 *
 * No hooks beyond `useTranslation`, no query, no mutation, no router state:
 * everything it draws arrives as props, which is what lets the dev preview
 * mount the real surface instead of a lookalike. `StatementsListPage` is the
 * container and returns exactly this component.
 *
 * The layout is deliberately two shapes rather than one responsive table:
 * a table on `sm`+ where a scanning eye wants columns, and one card per
 * statement below it, where a table would either clip cells or force a
 * sideways scroll. Both render the SAME rows from the SAME model.
 */

export interface StatementsListViewProps {
  rows: StatementRow[]
  isLoading: boolean
  isError: boolean
  /** True when the import list itself was capped by Gate 9b-a. */
  importsTruncated: boolean
  /** True when the line-count scan was capped, so some counts are unknown. */
  countsTruncated: boolean
  /** True when there is no account to import into yet. */
  hasAccounts: boolean
  onImport: () => void
}

export function StatementsListView({
  rows,
  isLoading,
  isError,
  importsTruncated,
  countsTruncated,
  hasAccounts,
  onImport,
}: StatementsListViewProps) {
  const { t } = useTranslation([
    'common',
    'navigation',
    'errors',
    'accessibility',
    'reconciliation',
  ])

  return (
    /* Gate 9b-b.1 — the preview audit reads these, not the rendered prose: a
       report that infers state from copy will eventually infer it wrongly. */
    <div
      className="flex flex-col gap-6"
      data-statement-surface="list"
      data-loaded-count={rows.length}
      data-imports-truncated={importsTruncated ? 'true' : 'false'}
      data-counts-truncated={countsTruncated ? 'true' : 'false'}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            {t('reconciliation:statements.title')}
          </h1>
          <p className="max-w-prose text-sm text-ink-muted">
            {t('reconciliation:explain')}
          </p>
        </div>
        <Button
          onClick={onImport}
          disabled={!hasAccounts}
          leadingIcon={<FileUp className="h-5 w-5" aria-hidden="true" />}
        >
          {t('reconciliation:actions.import')}
        </Button>
      </header>

      {!hasAccounts && (
        <Alert tone="info">{t('reconciliation:statements.needAccount')}</Alert>
      )}

      {/* Gate 9b-a metadata, surfaced rather than absorbed. */}
      {importsTruncated && (
        <Alert tone="info">
          {/* Names what was LOADED, never the cap: a cap quoted over five
              rendered rows is a contradiction waiting to be screenshotted. */}
          {t('reconciliation:bounded.imports', { count: rows.length })}
        </Alert>
      )}
      {countsTruncated && (
        <Alert tone="info">{t('reconciliation:bounded.lineCounts')}</Alert>
      )}

      {isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : isError ? (
        <ErrorState title={t('errors:routeErrorTitle')}>
          {t('reconciliation:errors.generic')}
        </ErrorState>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Inbox}
          headingLevel={2}
          title={t('reconciliation:statements.empty')}
          description={t('reconciliation:statements.emptyHint')}
        />
      ) : (
        <section
          className="flex flex-col gap-3"
          aria-label={t('reconciliation:statements.title')}
        >
          <StatementsTable rows={rows} />
          <StatementCards rows={rows} />
        </section>
      )}
    </div>
  )
}

/** Desktop/tablet: six columns, in the order the eye needs them — account and
 *  status first, file metadata after. */
function StatementsTable({ rows }: { rows: StatementRow[] }) {
  const { t } = useTranslation([
    'common',
    'navigation',
    'errors',
    'accessibility',
    'reconciliation',
  ])
  return (
    <Card elevation="plain" className={`${STATEMENTS_TABLE_CLASS} p-0`}>
      {/* Same reason as the import preview: a scroller with no focusable
          content cannot be reached without a pointer. */}
      <div
        className="overflow-x-auto rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        tabIndex={0}
        role="region"
        aria-label={t('reconciliation:statements.tableCaption')}
      >
        <table className="w-full min-w-[44rem] text-sm">
          <caption className="sr-only">
            {t('reconciliation:statements.tableCaption')}
          </caption>
          <thead>
            <tr className="border-b border-border text-start text-ink-muted">
              <th scope="col" className="px-4 py-3 text-start font-medium">
                {t('reconciliation:statements.colAccount')}
              </th>
              <th scope="col" className="px-4 py-3 text-start font-medium">
                {t('reconciliation:statements.colStatus')}
              </th>
              <th scope="col" className="px-4 py-3 text-start font-medium">
                {t('reconciliation:statements.colDate')}
              </th>
              <th scope="col" className="px-4 py-3 text-start font-medium">
                {t('reconciliation:statements.colFile')}
              </th>
              <th scope="col" className="px-4 py-3 text-end font-medium">
                {t('reconciliation:statements.colLines')}
              </th>
              <th scope="col" className="px-4 py-3">
                <span className="sr-only">
                  {t('reconciliation:statements.colActions')}
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-border/60 last:border-0">
                <th
                  scope="row"
                  className="px-4 py-3 text-start font-medium text-ink"
                >
                  <span className="block truncate">{row.accountName ?? '—'}</span>
                  <span className="text-xs font-normal text-ink-muted">
                    {row.currency}
                  </span>
                </th>
                <td className="px-4 py-3">
                  <StatusCell status={row.status} />
                </td>
                <td className="px-4 py-3 tabular-nums text-ink">
                  <span className="block">{row.importedLabel}</span>
                  {row.periodLabel && (
                    <span className="block text-xs text-ink-muted">
                      {row.periodLabel}
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-ink-muted">
                  <span className="block max-w-[16rem] truncate">
                    {row.fileName ?? '—'}
                  </span>
                  <span className="text-xs uppercase">{row.format}</span>
                </td>
                <td
                  className="px-4 py-3 text-end tabular-nums text-ink"
                  data-financial-field="rows"
                >
                  <LineCountCell row={row} />
                </td>
                <td className="px-4 py-3 text-end">
                  <Link
                    to={row.href}
                    className="inline-flex min-h-touch items-center rounded-md px-2 text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  >
                    {t('reconciliation:statements.openNamed', {
                      account: row.accountName ?? row.format,
                    })}
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

/** Phone: one card per statement, the whole card a single link — no nested
 *  interactive elements, and nothing that needs a sideways scroll. */
function StatementCards({ rows }: { rows: StatementRow[] }) {
  const { t } = useTranslation([
    'common',
    'navigation',
    'errors',
    'accessibility',
    'reconciliation',
  ])
  return (
    <ul className={STATEMENTS_CARDS_CLASS}>
      {rows.map((row) => (
        <li key={row.id}>
          <Link
            to={row.href}
            className="block rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            <Card elevation="plain" className="flex flex-col gap-2 p-4">
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 truncate font-medium text-ink">
                  {row.accountName ?? '—'}
                </span>
                <StatusCell status={row.status} />
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-muted">
                <span>{row.importedLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="uppercase">{row.format}</span>
                <span aria-hidden="true">·</span>
                <span>{row.currency}</span>
              </div>
              {row.fileName && (
                <span className="truncate text-xs text-ink-subtle">
                  {row.fileName}
                </span>
              )}
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="text-ink-muted">
                  {t('reconciliation:statements.colLines')}
                </span>
                <span className="shrink-0 tabular-nums text-ink" data-financial-field="rows">
                  <LineCountCell row={row} />
                </span>
              </div>
            </Card>
          </Link>
        </li>
      ))}
    </ul>
  )
}

/** Status is text + explanation, never colour alone. */
function StatusCell({ status }: { status: string }) {
  const { t } = useTranslation([
    'common',
    'navigation',
    'errors',
    'accessibility',
    'reconciliation',
  ])
  const tone =
    IMPORT_STATUS_TONE[status as keyof typeof IMPORT_STATUS_TONE] ?? 'neutral'
  return (
    <Badge tone={tone}>
      {t(
        `reconciliation:statements.status.${status}` as 'reconciliation:statements.status.staging',
      )}
    </Badge>
  )
}

/**
 * A count the scan proved, or the word for "unknown".
 *
 * Never a fallback zero: when Gate 9b-a's scan could not finish, a smaller
 * number would read as a smaller statement.
 */
function LineCountCell({ row }: { row: StatementRow }) {
  const { t } = useTranslation([
    'common',
    'navigation',
    'errors',
    'accessibility',
    'reconciliation',
  ])
  if (row.lineCount.kind === 'exact') return <>{row.lineCount.value}</>
  return (
    <span className="text-ink-muted">
      {t('reconciliation:bounded.unknownCount')}
    </span>
  )
}
