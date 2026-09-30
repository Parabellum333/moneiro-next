import { BarChart3, Download, SlidersHorizontal, Star } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Button,
  Card,
  Checkbox,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  LoadingState,
  PageHeader,
  Select,
} from '@/components/ui'
import { formatDecimalString, toMinorUnits } from '@/features/finance/money'
import { formatIsoDate } from '@/i18n/format'
import { categoryDeltas, categoryIdentity } from './categoryComparison'
import { netWorthHistory, sparklinePoints } from './netWorthHistory'
import type { NetWorthHistory } from './netWorthHistory'
import type { CategoryDelta } from './categoryComparison'
import type {
  CashFlowSummary,
  CategorySummary,
  NetWorthDailyRow,
  ReportDataset,
  ReportSelection,
} from './reportModel'
import {
  cashFlowSummary,
  categorySummary,
  endingNetWorth,
  previousReportSelection,
  reportRangeError,
} from './reportModel'

export interface ReportFilterOption {
  value: string
  label: string
}

export interface ReportsViewProps {
  mode: 'simple' | 'advanced'
  language: string
  draft: ReportSelection
  applied: ReportSelection
  current: ReportDataset | null
  previous: ReportDataset | null
  comparisonEnabled: boolean
  accounts: ReportFilterOption[]
  categories: ReportFilterOption[]
  currencies: ReportFilterOption[]
  isLoading: boolean
  isError: boolean
  staleDataError?: boolean
  filterDataError: boolean
  accessDataError?: boolean
  canExport: boolean
  exportAccessKnown: boolean
  exportState: 'idle' | 'loading' | 'success' | 'error'
  categoryLabel: (row: CategorySummary) => string
  onDraftChange: (selection: ReportSelection) => void
  onApply: () => void
  onReset: () => void
  onComparisonChange: (enabled: boolean) => void
  onRetry: () => void
  onRetryFilterData?: () => void
  onRetryAccessData?: () => void
  onExport: () => void
  /** Track C, CI-A5 — category ids highlighted on Today; omitted in previews. */
  watchedCategories?: Set<string>
  onToggleWatch?: (categoryId: string) => void
}

/**
 * Gate 34 — centralized on `formatIsoDate`: same explicit UTC day/month/year
 * options as before, so rendered output is unchanged; locale resolution,
 * invalid-input handling and bidi isolation now come from the single helper.
 */
function formatDate(value: string, language: string): string {
  return formatIsoDate(value, language, { day: 'numeric', month: 'short', year: 'numeric' })
}

function money(value: string, currency: string, language: string): string {
  return `${formatDecimalString(value, language, 4)} ${currency}`
}

function ratioWidth(value: string, maximum: string): number {
  try {
    const current = toMinorUnits(value)
    const max = toMinorUnits(maximum)
    if (current <= 0n || max <= 0n) return 0
    const percentage = (current * 100n) / max
    return Number(percentage === 0n ? 1n : percentage)
  } catch {
    return 0
  }
}

function FilterChoices({
  legend,
  options,
  selected,
  onChange,
}: {
  legend: string
  options: ReportFilterOption[]
  selected: string[]
  onChange: (values: string[]) => void
}) {
  return (
    <fieldset className="min-w-0 rounded-lg border border-border p-3">
      <legend className="px-1 text-sm font-medium text-ink">{legend}</legend>
      <div className="mt-1 flex max-h-40 flex-col gap-1 overflow-y-auto">
        {options.map((option) => (
          <Checkbox
            key={option.value}
            label={option.label}
            checked={selected.includes(option.value)}
            onChange={(event) => onChange(
              event.currentTarget.checked
                ? [...selected, option.value]
                : selected.filter((value) => value !== option.value),
            )}
          />
        ))}
      </div>
    </fieldset>
  )
}

function CashFlowCard({
  row,
  prior,
  language,
  compare,
}: {
  row: CashFlowSummary
  prior?: CashFlowSummary
  language: string
  compare: boolean
}) {
  const { t } = useTranslation('reports')
  const candidates = [row.incomeAmount, row.expenseAmount]
  if (prior) candidates.push(prior.incomeAmount, prior.expenseAmount)
  const maximum = candidates.reduce((max, value) => {
    try {
      return toMinorUnits(value) > toMinorUnits(max) ? value : max
    } catch {
      return max
    }
  }, '0.0000')
  const values = [
    { key: 'income-current', label: t('income'), value: row.incomeAmount, tone: 'bg-positive' },
    { key: 'expense-current', label: t('expense'), value: row.expenseAmount, tone: 'bg-warning' },
    ...(compare && prior ? [
      { key: 'income-previous', label: `${t('previousPeriod')} · ${t('income')}`, value: prior.incomeAmount, tone: 'bg-primary/45' },
      { key: 'expense-previous', label: `${t('previousPeriod')} · ${t('expense')}`, value: prior.expenseAmount, tone: 'bg-ink-subtle/45' },
    ] : []),
  ]

  return (
    <Card elevation="plain" className="min-w-0 p-4" data-report-currency={row.currency}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="text-lg font-semibold text-ink">{row.currency}</h3>
        <span className="text-xs text-ink-subtle">
          {t('transactions', { count: row.transactionCount })}
        </span>
      </div>
      <div className="mt-4 flex flex-col gap-3">
        {values.map((item) => (
          <div key={item.key} className="min-w-0">
            <div className="mb-1 flex flex-wrap justify-between gap-2 text-sm">
              <span className="text-ink-muted">{item.label}</span>
              <span className="break-all font-semibold text-ink">{money(item.value, row.currency, language)}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-surface-muted" aria-hidden="true">
              <div
                className={`h-full rounded-full ${item.tone}`}
                style={{ width: `${ratioWidth(item.value, maximum)}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </Card>
  )
}

function NetWorthCard({
  row,
  language,
  history,
}: {
  row: NetWorthDailyRow
  language: string
  history?: NetWorthHistory
}) {
  const { t } = useTranslation('reports')
  // Track C, CI-A9 — the period as a line, with the change stated in words.
  const showTrend = history !== undefined && history.points.length > 1
  return (
    <Card elevation="plain" className="min-w-0 p-4" data-report-net-worth={row.currency}>
      <p className="text-sm font-medium text-ink-muted">{row.currency}</p>
      <p className="mt-1 break-all text-xl font-semibold text-ink">
        {money(row.netWorth, row.currency, language)}
      </p>
      {showTrend && (
        <>
          <svg
            viewBox="0 0 200 48"
            className="mt-2 h-12 w-full"
            aria-hidden="true"
            focusable="false"
            preserveAspectRatio="none"
          >
            <polyline
              points={sparklinePoints(history, 200, 48, 3)}
              fill="none"
              className={history.change.startsWith('-') ? 'stroke-danger' : 'stroke-positive'}
              strokeWidth={2}
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <p className="mt-1 text-xs text-ink-muted" data-net-worth-change>
            {t('netWorthChange', {
              amount: `${history.change.startsWith('-') ? '' : '+'}${money(history.change, row.currency, language)}`,
              date: formatDate(history.startDate, language),
            })}
          </p>
        </>
      )}
      <p className="mt-2 text-xs text-ink-subtle">
        {formatDate(row.reportDate, language)} · {t('workbook.accountsCount')}: {row.accountCount}
      </p>
    </Card>
  )
}

function CategoryRow({
  row,
  language,
  label,
  delta,
  watched,
  onToggleWatch,
}: {
  row: CategorySummary
  language: string
  label: string
  delta?: CategoryDelta
  watched?: boolean
  onToggleWatch?: () => void
}) {
  const { t } = useTranslation('reports')
  const change = delta?.delta
  return (
    <li className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-border py-3 last:border-0">
      <div className="flex min-w-0 items-center gap-1">
        {onToggleWatch && (
          <IconButton
            label={t(watched ? 'unwatchCategory' : 'watchCategory', { name: label })}
            aria-pressed={watched}
            icon={
              <Star
                className={watched ? 'h-4 w-4 fill-warning text-warning' : 'h-4 w-4 text-ink-subtle'}
                aria-hidden="true"
              />
            }
            onClick={onToggleWatch}
          />
        )}
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-ink">{label}</p>
          <p className="text-xs text-ink-subtle">{t('transactions', { count: row.transactionCount })}</p>
          {change !== undefined && change !== '0.0000' && (
            <p className="text-xs text-ink-muted" data-category-delta={change.startsWith('-') ? 'down' : 'up'}>
              {change.startsWith('-')
                ? t('categoryLess', { amount: money(change.slice(1), row.currency, language) })
                : t('categoryMore', { amount: money(change, row.currency, language) })}
            </p>
          )}
        </div>
      </div>
      <span className="break-all text-sm font-semibold text-ink">
        {money(row.expenseAmount, row.currency, language)}
      </span>
    </li>
  )
}

export function ReportsView({
  mode,
  language,
  draft,
  applied,
  current,
  previous,
  comparisonEnabled,
  accounts,
  categories,
  currencies,
  isLoading,
  isError,
  staleDataError = false,
  filterDataError,
  accessDataError = false,
  canExport,
  exportAccessKnown,
  exportState,
  categoryLabel,
  onDraftChange,
  onApply,
  onReset,
  onComparisonChange,
  onRetry,
  onRetryFilterData,
  onRetryAccessData,
  onExport,
  watchedCategories,
  onToggleWatch,
}: ReportsViewProps) {
  const { t } = useTranslation(['common', 'reports'])
  const rangeError = reportRangeError(draft.dateFrom, draft.dateTo)
  const summaries = current ? cashFlowSummary(current.cashFlow, applied.status) : []
  const priorSummaries = new Map(
    current && previous
      ? cashFlowSummary(previous.cashFlow, applied.status).map((row) => [row.currency, row])
      : [],
  )
  const netWorth = current ? endingNetWorth(current.netWorth) : []
  const netWorthTrend = current ? netWorthHistory(current.netWorth) : new Map<string, NetWorthHistory>()
  const spending = current ? categorySummary(current.spending, applied.status) : []
  const deltas =
    comparisonEnabled && previous
      ? categoryDeltas(spending, categorySummary(previous.spending, applied.status))
      : null
  const hasData = summaries.length > 0 || netWorth.length > 0 || spending.length > 0
  const priorSelection = previousReportSelection(applied)
  const statusNote = applied.status === 'cleared'
    ? t('reports:statusNoteCleared')
    : applied.status === 'pending'
      ? t('reports:statusNotePending')
      : t('reports:statusNoteAll')

  return (
    <div className="mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-6" data-reports-mode={mode}>
      <PageHeader
        title={t('reports:title')}
        description={t('reports:description')}
        actions={mode === 'advanced' && canExport ? (
          <Button
            variant="secondary"
            leadingIcon={<Download className="h-4 w-4" aria-hidden="true" />}
            loading={exportState === 'loading'}
            disabled={!hasData || isLoading || isError}
            onClick={onExport}
            data-report-action="export"
          >
            {exportState === 'loading' ? t('reports:exportLoading') : t('reports:export')}
          </Button>
        ) : undefined}
      />

      {mode === 'advanced' && (
        <Card className="min-w-0" data-report-filters="advanced">
          <div className="mb-4 flex items-center gap-2">
            <SlidersHorizontal className="h-5 w-5 text-primary" aria-hidden="true" />
            <div>
              <h2 className="text-lg font-semibold text-ink">{t('reports:advancedFilters')}</h2>
              <p className="text-sm text-ink-muted">{t('reports:filtersDescription')}</p>
            </div>
          </div>
          <div className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Input
              type="date"
              label={t('reports:dateFrom')}
              value={draft.dateFrom}
              max={draft.dateTo}
              onChange={(event) => onDraftChange({ ...draft, dateFrom: event.currentTarget.value })}
              error={rangeError === 'invalid' ? t('reports:rangeInvalid') : rangeError === 'too_long' ? t('reports:rangeTooLong') : undefined}
            />
            <Input
              type="date"
              label={t('reports:dateTo')}
              value={draft.dateTo}
              min={draft.dateFrom}
              onChange={(event) => onDraftChange({ ...draft, dateTo: event.currentTarget.value })}
            />
            <Select
              label={t('reports:status')}
              value={draft.status}
              options={[
                { value: 'cleared', label: t('reports:statuses.cleared') },
                { value: 'pending', label: t('reports:statuses.pending') },
                { value: 'all', label: t('reports:statuses.all') },
              ]}
              onChange={(event) => onDraftChange({
                ...draft,
                status: event.currentTarget.value as ReportSelection['status'],
              })}
            />
            <FilterChoices
              legend={t('reports:accounts')}
              options={accounts}
              selected={draft.accountIds}
              onChange={(accountIds) => onDraftChange({ ...draft, accountIds })}
            />
            <FilterChoices
              legend={t('reports:categories')}
              options={categories}
              selected={draft.categoryIds}
              onChange={(categoryIds) => onDraftChange({ ...draft, categoryIds })}
            />
            <FilterChoices
              legend={t('reports:currencies')}
              options={currencies}
              selected={draft.currencies}
              onChange={(selectedCurrencies) => onDraftChange({ ...draft, currencies: selectedCurrencies })}
            />
          </div>
          <div className="mt-4 flex flex-col gap-3 border-t border-border pt-4">
            <Checkbox
              label={t('reports:comparison')}
              checked={comparisonEnabled}
              onChange={(event) => onComparisonChange(event.currentTarget.checked)}
            />
            <p className="text-sm text-ink-subtle">{t('reports:comparisonDescription')}</p>
            <div className="flex flex-wrap gap-3">
              <Button onClick={onApply} disabled={rangeError !== null}>{t('reports:apply')}</Button>
              <Button variant="ghost" onClick={onReset}>{t('reports:reset')}</Button>
            </div>
          </div>
        </Card>
      )}

      {filterDataError && (
        <ErrorState
          tone="warning"
          title={t('common:errorTitle')}
          onRetry={onRetryFilterData}
          retryLabel={t('common:retry')}
        >
          {t('reports:filterDataError')}
        </ErrorState>
      )}
      {staleDataError && (
        <ErrorState
          tone="warning"
          title={t('common:errorTitle')}
          onRetry={onRetry}
          retryLabel={t('common:retry')}
        >
          {t('common:loadError')}
        </ErrorState>
      )}
      {accessDataError && (
        <ErrorState
          tone="warning"
          title={t('common:errorTitle')}
          onRetry={onRetryAccessData}
          retryLabel={t('common:retry')}
        >
          {t('common:loadError')}
        </ErrorState>
      )}
      {mode === 'advanced' && exportAccessKnown && !canExport && (
        <Alert tone="info">{t('reports:exportOwnerOnly')}</Alert>
      )}
      {exportState === 'success' && <Alert tone="positive">{t('reports:exportSuccess')}</Alert>}
      {exportState === 'error' && <Alert tone="danger">{t('reports:exportError')}</Alert>}

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-ink-muted">
        <span>{t('reports:period', {
          from: formatDate(applied.dateFrom, language),
          to: formatDate(applied.dateTo, language),
        })}</span>
        <span>{statusNote}</span>
      </div>

      {isLoading ? (
        <LoadingState label={t('reports:loading')} />
      ) : isError ? (
        <ErrorState
          title={t('reports:loadErrorTitle')}
          onRetry={onRetry}
          retryLabel={t('reports:retry')}
        >
          {t('reports:loadErrorBody')}
        </ErrorState>
      ) : !hasData ? (
        <EmptyState
          headingLevel={2}
          icon={BarChart3}
          title={t('reports:emptyTitle')}
          description={t('reports:emptyBody')}
        />
      ) : (
        <div className="flex min-w-0 flex-col gap-8" data-reports-state="ready">
          {summaries.length > 0 && (
            <section className="min-w-0" aria-labelledby="reports-cash-flow-title">
              <h2 id="reports-cash-flow-title" className="text-lg font-semibold text-ink">
                {t('reports:summaryTitle')}
              </h2>
              <p className="mt-1 text-sm text-ink-muted">{t('reports:summaryDescription')}</p>
              {comparisonEnabled && previous && (
                <p className="mt-1 text-sm text-ink-subtle">
                  {t('reports:previousPeriod')}: {t('reports:period', {
                    from: formatDate(priorSelection.dateFrom, language),
                    to: formatDate(priorSelection.dateTo, language),
                  })}
                </p>
              )}
              <div className="mt-4 grid min-w-0 gap-4 lg:grid-cols-2">
                {summaries.map((row) => (
                  <CashFlowCard
                    key={row.currency}
                    row={row}
                    prior={priorSummaries.get(row.currency)}
                    compare={comparisonEnabled && previous !== null}
                    language={language}
                  />
                ))}
              </div>
            </section>
          )}

          {netWorth.length > 0 && (
            <section className="min-w-0" aria-labelledby="reports-net-worth-title">
              <h2 id="reports-net-worth-title" className="text-lg font-semibold text-ink">
                {t('reports:netWorthTitle')}
              </h2>
              <p className="mt-1 text-sm text-ink-muted">{t('reports:netWorthDescription')}</p>
              <div className="mt-4 grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {netWorth.map((row) => (
                  <NetWorthCard
                    key={row.currency}
                    row={row}
                    language={language}
                    history={netWorthTrend.get(row.currency)}
                  />
                ))}
              </div>
              <p className="mt-3 text-xs text-ink-subtle">{t('reports:netWorthNote')}</p>
            </section>
          )}

          {spending.length > 0 && (
            <section className="min-w-0" aria-labelledby="reports-categories-title">
              <h2 id="reports-categories-title" className="text-lg font-semibold text-ink">
                {t('reports:categoriesTitle')}
              </h2>
              <p className="mt-1 text-sm text-ink-muted">{t('reports:categoriesDescription')}</p>
              <div className="mt-4 grid min-w-0 gap-4 lg:grid-cols-2">
                {[...new Set(spending.map((row) => row.currency))].map((currency) => (
                  <Card key={currency} elevation="plain" className="min-w-0 p-4">
                    <h3 className="text-base font-semibold text-ink">{currency}</h3>
                    <ul className="mt-2">
                      {spending.filter((row) => row.currency === currency).map((row) => (
                        <CategoryRow
                          key={`${row.categoryId ?? 'uncategorized'}-${row.currency}`}
                          row={row}
                          language={language}
                          label={categoryLabel(row) || t('reports:uncategorized')}
                          delta={deltas?.get(categoryIdentity(row))}
                          watched={row.categoryId ? watchedCategories?.has(row.categoryId) : false}
                          onToggleWatch={
                            row.categoryId && onToggleWatch
                              ? () => onToggleWatch(row.categoryId!)
                              : undefined
                          }
                        />
                      ))}
                    </ul>
                  </Card>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
