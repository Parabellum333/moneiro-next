import {
  BarChart3,
  CalendarClock,
  CircleAlert,
  Landmark,
  ShieldCheck,
  Sparkles,
  Target,
  Wallet,
  WifiOff,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import type { LucideIcon } from 'lucide-react'
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LinkButton,
  LoadingState,
  PageHeader,
  Select,
} from '@/components/ui'
import { formatDecimalString, formatMoney } from '@/features/finance/money'
import { formatIsoDate } from '@/i18n/format'
import { cn } from '@/lib/cn'
import { INSIGHT_QUESTIONS } from './insightModel'
import type {
  DeterministicInsight,
  InsightQuestion,
  InsightUnavailableReason,
  InsightUncertainty,
} from './insightModel'

export interface AiDebtOption {
  value: string
  label: string
}

export interface AiDebtPicker {
  value: string
  options: AiDebtOption[]
  onChange: (value: string) => void
}

export interface AiViewProps {
  question: InsightQuestion
  insight: DeterministicInsight
  onQuestionChange: (question: InsightQuestion) => void
  categoryLabels?: Readonly<Record<string, string>>
  debtPicker?: AiDebtPicker
  onRetry?: () => void
}

const QUESTION_ICONS: Record<InsightQuestion, LucideIcon> = {
  safe_to_spend: Wallet,
  overdue_obligations: CalendarClock,
  cash_flow: BarChart3,
  budget_progress: Target,
  debt_interest: Landmark,
}

function questionLabel(t: TFunction<'ai'>, question: InsightQuestion): string {
  switch (question) {
    case 'safe_to_spend':
      return t('questions.safeToSpend')
    case 'overdue_obligations':
      return t('questions.overdueObligations')
    case 'cash_flow':
      return t('questions.cashFlow')
    case 'budget_progress':
      return t('questions.budgetProgress')
    case 'debt_interest':
      return t('questions.debtInterest')
  }
}

function sourceLabel(
  t: TFunction<'ai'>,
  source: DeterministicInsight['sources'][number]['id'],
): string {
  switch (source) {
    case 'safe_to_spend':
      return t('sources.safeToSpend')
    case 'today_obligations':
      return t('sources.todayObligations')
    case 'reports_cash_flow':
      return t('sources.reportsCashFlow')
    case 'budget_progress':
      return t('sources.budgetProgress')
    case 'debt_schedule':
      return t('sources.debtSchedule')
  }
}

function unavailableCopy(
  t: TFunction<'ai'>,
  reason: InsightUnavailableReason,
): { title: string; description: string } {
  switch (reason) {
    case 'source_loading':
      return {
        title: t('unavailable.loadingTitle'),
        description: t('unavailable.loadingDescription'),
      }
    case 'source_error':
      return {
        title: t('unavailable.errorTitle'),
        description: t('unavailable.errorDescription'),
      }
    case 'source_offline':
      return {
        title: t('unavailable.offlineTitle'),
        description: t('unavailable.offlineDescription'),
      }
    case 'source_incomplete':
      return {
        title: t('unavailable.incompleteTitle'),
        description: t('unavailable.incompleteDescription'),
      }
    case 'source_missing':
      return {
        title: t('unavailable.missingTitle'),
        description: t('unavailable.missingDescription'),
      }
  }
}

function uncertaintyCopy(
  t: TFunction<'ai'>,
  uncertainty: InsightUncertainty,
): string {
  switch (uncertainty) {
    case 'foreign_currency_exclusions_present':
      return t('uncertainties.foreignCurrencyExclusions')
    case 'multi_currency_values_are_separate':
      return t('uncertainties.multiCurrencySeparate')
    case 'previous_period_unavailable':
      return t('uncertainties.previousPeriodUnavailable')
    case 'unconverted_rows_present':
      return t('uncertainties.unconvertedRows')
    case 'schedule_is_an_estimate':
      return t('uncertainties.scheduleEstimate')
    case 'source_rows_truncated':
      return t('uncertainties.sourceRowsTruncated')
    case 'source_loading':
    case 'source_error':
    case 'source_offline':
    case 'source_incomplete':
    case 'source_missing':
      return unavailableCopy(t, uncertainty).description
  }
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface-muted p-4">
      <dt className="text-sm text-ink-muted">{label}</dt>
      <dd className="mt-1 break-words text-lg font-semibold tabular-nums text-ink">
        {value}
      </dd>
    </div>
  )
}

function ReadyFacts({
  insight,
  language,
  categoryLabels,
}: {
  insight: Extract<DeterministicInsight, { status: 'ready' }>
  language: string
  categoryLabels: Readonly<Record<string, string>>
}) {
  const { t } = useTranslation('ai')
  const facts = insight.facts

  if (facts.kind === 'safe_to_spend') {
    const { currency, result } = facts.data
    const money = (value: string) => formatMoney(value, currency, language)
    return (
      <Card elevation="plain" className="space-y-5" data-testid="ai-safe-to-spend">
        <div>
          <h3 className="text-base font-semibold text-ink">
            {t('facts.safeToSpend.title')}
          </h3>
          <p className="mt-1 text-sm text-ink-muted">
            {t('facts.safeToSpend.horizon', {
              date: formatIsoDate(result.horizonEnd, language),
            })}
          </p>
        </div>
        <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <Metric
            label={t('facts.safeToSpend.safe')}
            value={money(result.safeToSpend)}
          />
          <Metric
            label={t('facts.safeToSpend.available')}
            value={money(result.availableBalance)}
          />
          <Metric
            label={t('facts.safeToSpend.budget')}
            value={money(result.budgetReserved)}
          />
          <Metric
            label={t('facts.safeToSpend.bills')}
            value={money(result.billsUncovered)}
          />
          <Metric
            label={t('facts.safeToSpend.debt')}
            value={money(result.debtPaymentsDue)}
          />
          <Metric
            label={t('facts.safeToSpend.goals')}
            value={money(result.goalReserved)}
          />
          <Metric
            label={t('facts.safeToSpend.contributions')}
            value={money(result.plannedContributions)}
          />
          <Metric
            label={t('facts.safeToSpend.deficit')}
            value={money(result.deficit)}
          />
          <Metric
            label={t('facts.safeToSpend.uncovered')}
            value={money(result.reservationsUncovered)}
          />
        </dl>
      </Card>
    )
  }

  if (facts.kind === 'overdue_obligations') {
    const { items, totalCount } = facts.data
    return (
      <Card elevation="plain" className="space-y-4" data-testid="ai-overdue">
        <div>
          <h3 className="text-base font-semibold text-ink">
            {t('facts.overdue.title')}
          </h3>
          <p className="mt-1 text-sm text-ink-muted">
            {t('facts.overdue.count', { count: totalCount })}
          </p>
        </div>
        {items.length === 0 ? (
          <p className="text-sm text-ink-muted">{t('facts.overdue.empty')}</p>
        ) : (
          <ul
            className="divide-y divide-border"
            aria-label={t('facts.overdue.listLabel')}
          >
            {items.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0"
              >
                <span className="min-w-0 text-sm font-medium text-ink">
                  {item.merchant ?? t('facts.overdue.unnamed')}
                </span>
                <span className="text-sm tabular-nums text-ink-muted">
                  {formatIsoDate(item.dueDate, language)} ·{' '}
                  {formatMoney(item.amount, item.currency, language)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    )
  }

  if (facts.kind === 'cash_flow') {
    const data = facts.data
    return (
      <Card elevation="plain" className="space-y-4" data-testid="ai-cash-flow">
        <div>
          <h3 className="text-base font-semibold text-ink">
            {t('facts.cashFlow.title')}
          </h3>
          <p className="mt-1 text-sm text-ink-muted">
            {t('facts.cashFlow.period', {
              from: formatIsoDate(data.dateFrom, language),
              to: formatIsoDate(data.dateTo, language),
            })}
          </p>
        </div>
        {data.current.length === 0 ? (
          <p className="text-sm text-ink-muted">{t('facts.cashFlow.empty')}</p>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {data.current.map((row) => (
              <dl
                key={row.currency}
                className="rounded-lg border border-border p-4"
                data-ai-currency={row.currency}
              >
                <div className="mb-3 flex items-center justify-between gap-3">
                  <dt className="font-semibold text-ink">{row.currency}</dt>
                  <dd className="text-xs text-ink-muted">
                    {t('facts.cashFlow.transactions', {
                      count: row.transactionCount,
                    })}
                  </dd>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-xs text-ink-muted">
                      {t('facts.cashFlow.income')}
                    </dt>
                    <dd className="mt-1 font-medium tabular-nums text-positive">
                      {formatMoney(row.incomeAmount, row.currency, language)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-muted">
                      {t('facts.cashFlow.expense')}
                    </dt>
                    <dd className="mt-1 font-medium tabular-nums text-ink">
                      {formatMoney(row.expenseAmount, row.currency, language)}
                    </dd>
                  </div>
                </div>
              </dl>
            ))}
          </div>
        )}
      </Card>
    )
  }

  if (facts.kind === 'budget_progress') {
    const rows = facts.data.rows
    return (
      <Card
        elevation="plain"
        className="space-y-4"
        data-testid="ai-budget-progress"
      >
        <h3 className="text-base font-semibold text-ink">
          {t('facts.budget.title')}
        </h3>
        {rows.length === 0 ? (
          <p className="text-sm text-ink-muted">{t('facts.budget.empty')}</p>
        ) : (
          <div className="space-y-3">
            {rows.map((row) => (
              <dl
                key={row.allocation_id}
                className="rounded-lg border border-border p-4"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <dt className="font-medium text-ink">
                    {categoryLabels[row.category_id] ??
                      t('facts.budget.unknownCategory')}
                  </dt>
                  <dd className="text-xs text-ink-muted">{row.currency}</dd>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Metric
                    label={t('facts.budget.planned')}
                    value={formatMoney(row.planned, row.currency, language)}
                  />
                  <Metric
                    label={t('facts.budget.spentCleared')}
                    value={formatMoney(row.spent_cleared, row.currency, language)}
                  />
                  <Metric
                    label={t('facts.budget.spentPending')}
                    value={formatMoney(row.spent_pending, row.currency, language)}
                  />
                  <Metric
                    label={t('facts.budget.remaining')}
                    value={formatMoney(row.remaining, row.currency, language)}
                  />
                </div>
              </dl>
            ))}
          </div>
        )}
      </Card>
    )
  }

  const { currency, annualRate, calculationMethod, result } = facts.data
  return (
    <Card elevation="plain" className="space-y-5" data-testid="ai-debt-interest">
      <div>
        <h3 className="text-base font-semibold text-ink">
          {t('facts.debt.title')}
        </h3>
        <p className="mt-1 text-sm text-ink-muted">
          {t('facts.debt.rateAndMethod', {
            rate: formatDecimalString(annualRate, language, 4),
            method: t(`facts.debt.methods.${calculationMethod}`),
          })}
        </p>
      </div>
      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Metric
          label={t('facts.debt.payment')}
          value={formatMoney(result.contractualPayment, currency, language)}
        />
        <Metric
          label={t('facts.debt.principal')}
          value={formatMoney(result.totalPrincipal, currency, language)}
        />
        <Metric
          label={t('facts.debt.interest')}
          value={formatMoney(result.totalInterest, currency, language)}
        />
        <Metric
          label={t('facts.debt.fees')}
          value={formatMoney(result.totalFees, currency, language)}
        />
        <Metric
          label={t('facts.debt.repaid')}
          value={formatMoney(result.totalRepaid, currency, language)}
        />
        <Metric
          label={t('facts.debt.installments')}
          value={String(result.installmentsRemaining)}
        />
      </dl>
      <p className="text-sm text-ink-muted">
        {result.payoffDate
          ? t('facts.debt.payoff', {
              date: formatIsoDate(result.payoffDate, language),
            })
          : t('facts.debt.noPayoff')}
      </p>
      {result.paymentBelowInterest && (
        <Alert tone="warning">{t('facts.debt.paymentBelowInterest')}</Alert>
      )}
    </Card>
  )
}

function SourceCard({ insight }: { insight: DeterministicInsight }) {
  const { t } = useTranslation('ai')
  const source = insight.sources[0]
  if (!source) return null
  return (
    <Card
      elevation="plain"
      className="flex flex-wrap items-center justify-between gap-4"
    >
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-ink">{t('source.title')}</h3>
        <p className="mt-1 text-sm text-ink-muted">
          {sourceLabel(t, source.id)} · {t('source.authority')}
        </p>
      </div>
      <LinkButton to={source.route} variant="secondary">
        {t('source.open')}
      </LinkButton>
    </Card>
  )
}

function InsightAnswer({
  insight,
  language,
  categoryLabels,
  onRetry,
}: {
  insight: DeterministicInsight
  language: string
  categoryLabels: Readonly<Record<string, string>>
  onRetry?: () => void
}) {
  const { t } = useTranslation('ai')
  const { t: commonT } = useTranslation('common')
  if (insight.status === 'unavailable') {
    const reason = insight.uncertainties[0] ?? 'source_missing'
    const copy = unavailableCopy(t, reason)
    if (reason === 'source_loading') {
      return (
        <div className="space-y-4" data-ai-state="loading">
          <LoadingState label={copy.title} />
          <p className="text-center text-sm text-ink-muted">{copy.description}</p>
          <SourceCard insight={insight} />
        </div>
      )
    }
    if (reason === 'source_error') {
      return (
        <div className="space-y-4" data-ai-state="error">
          <ErrorState
            title={copy.title}
            onRetry={onRetry}
            retryLabel={commonT('retry')}
          >
            {copy.description}
          </ErrorState>
          <SourceCard insight={insight} />
        </div>
      )
    }
    return (
      <div className="space-y-4" data-ai-state={reason.replace('source_', '')}>
        <EmptyState
          headingLevel={3}
          icon={reason === 'source_offline' ? WifiOff : CircleAlert}
          title={copy.title}
          description={copy.description}
        />
        <SourceCard insight={insight} />
      </div>
    )
  }

  return (
    <div className="space-y-4" data-ai-state="ready">
      <Alert tone="info" title={t('answer.deterministicTitle')}>
        {t('answer.deterministicDescription')}
      </Alert>
      <ReadyFacts
        insight={insight}
        language={language}
        categoryLabels={categoryLabels}
      />
      {insight.uncertainties.length > 0 && (
        <Alert tone="warning" title={t('uncertainties.title')}>
          <ul className="list-disc space-y-1 ps-5">
            {insight.uncertainties.map((item) => (
              <li key={item}>{uncertaintyCopy(t, item)}</li>
            ))}
          </ul>
        </Alert>
      )}
      <SourceCard insight={insight} />
    </div>
  )
}

export function AiView({
  question,
  insight,
  onQuestionChange,
  categoryLabels = {},
  debtPicker,
  onRetry,
}: AiViewProps) {
  const { t, i18n } = useTranslation('ai')
  return (
    <div
      className="mx-auto flex w-full max-w-6xl flex-col gap-6"
      data-ai-experience
    >
      <PageHeader title={t('title')} description={t('description')} />

      <Card className="relative overflow-hidden bg-gradient-to-br from-primary-soft via-surface to-surface">
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex max-w-3xl gap-3">
            <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-white">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-lg font-semibold text-ink">
                {t('boundary.title')}
              </h2>
              <p className="mt-1 text-sm leading-6 text-ink-muted">
                {t('boundary.description')}
              </p>
            </div>
          </div>
          <Badge tone="positive" className="self-start">
            {t('boundary.badge')}
          </Badge>
        </div>
      </Card>

      <section aria-labelledby="ai-question-heading" className="space-y-3">
        <div>
          <h2 id="ai-question-heading" className="text-lg font-semibold text-ink">
            {t('questions.title')}
          </h2>
          <p className="text-sm text-ink-muted">{t('questions.description')}</p>
        </div>
        <div
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
          role="group"
          aria-label={t('questions.groupLabel')}
        >
          {INSIGHT_QUESTIONS.map((item) => {
            const Icon = QUESTION_ICONS[item]
            const selected = item === question
            return (
              <Button
                key={item}
                variant={selected ? 'primary' : 'secondary'}
                className={cn(
                  'min-h-[4.25rem] justify-start whitespace-normal text-start',
                  selected && 'shadow-sm',
                )}
                aria-pressed={selected}
                leadingIcon={
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                }
                onClick={() => onQuestionChange(item)}
              >
                {/* Gate 38 — the Button base is `whitespace-nowrap`; an explicit
                    span beats the inherited value regardless of utility order,
                    so expanded copy wraps instead of pushing past 320px. */}
                <span className="whitespace-normal break-words">{questionLabel(t, item)}</span>
              </Button>
            )
          })}
        </div>
      </section>

      <section aria-labelledby="ai-answer-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="ai-answer-heading" className="text-lg font-semibold text-ink">
              {t('answer.title')}
            </h2>
            <p className="text-sm text-ink-muted">{questionLabel(t, question)}</p>
          </div>
          <span className="inline-flex items-center gap-2 text-sm text-ink-muted">
            <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
            {t('answer.localEngine')}
          </span>
        </div>

        {question === 'debt_interest' &&
          debtPicker &&
          debtPicker.options.length > 0 && (
            <Select
              label={t('facts.debt.select')}
              value={debtPicker.value}
              options={debtPicker.options}
              onChange={(event) => debtPicker.onChange(event.target.value)}
            />
          )}

        <InsightAnswer
          insight={insight}
          language={i18n.language}
          categoryLabels={categoryLabels}
          onRetry={onRetry}
        />
      </section>
    </div>
  )
}
