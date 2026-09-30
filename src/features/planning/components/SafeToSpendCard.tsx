import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { ArrowRight, Wallet, TrendingUp, PiggyBank, CalendarClock } from 'lucide-react'
import { Alert, Button, Card, ErrorState, Modal, Skeleton } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatIsoDate } from '@/i18n/format'
import { formatMoney } from '@/features/finance/money'
import { categoryLabel } from '@/features/finance/model'
import type { CategoryView } from '@/features/finance/model'
import { useCategories } from '@/features/finance/useFinance'
import { useSafeToSpend } from '../useSafeToSpend'
import type { SafeToSpend } from '../useSafeToSpend'
import type { Exclusion } from '../safeToSpend'
import { dailyAllowance } from '../dailyAllowance'

function exclusionLabel(ex: Exclusion, t: TFunction): string {
  const key =
    ex.reason === 'foreign_account'
      ? 'planning:safeToSpend.excludedAccount'
      : ex.reason === 'foreign_debt'
        ? 'planning:safeToSpend.excludedDebt'
        : ex.reason === 'foreign_reserve'
          ? 'planning:safeToSpend.excludedReserve'
          : ex.reason === 'foreign_contribution'
            ? 'planning:safeToSpend.excludedContribution'
            : 'planning:safeToSpend.excludedBill'
  return `${tk(t, key).replace('{{currency}}', ex.currency)} (${ex.count})`
}

/**
 * Premium 1.0 Gate 8a — `compact` is Today's variant. Today renders the same
 * facts in dedicated, individually-tested sections of its own (upcoming
 * obligations, local alerts with their real destinations), so repeating them
 * inside this card would be the same information twice on one screen. The
 * hero figure, the horizon line, the foreign-currency exclusions and the
 * "see the calculation" breakdown are identical in both variants — nothing
 * about the calculation, its inputs or its presentation of the number itself
 * changes between them.
 *
 * `full` (the default) is byte-for-byte the pre-Gate-8a behaviour, so
 * `OverviewTab` (Plans → Overview) is untouched.
 */
export type SafeToSpendVariant = 'full' | 'compact'

export interface SafeToSpendCardProps {
  variant?: SafeToSpendVariant
  /** `h2` when this card is a titled section of a page that owns the `h1`
   *  (Today). `span` (the default) keeps the pre-existing, non-heading title
   *  used inside the Plans Overview tab. */
  titleAs?: 'span' | 'h2'
}

/**
 * Container: reads the engine's composed result and the categories needed to
 * name a bill, then renders the pure view. `safeToSpend.ts` remains the only
 * implementation of the calculation — this file performs no money arithmetic
 * of its own beyond formatting what the engine returned.
 */
export function SafeToSpendCard({ variant = 'full', titleAs = 'span' }: SafeToSpendCardProps = {}) {
  const s = useSafeToSpend()
  const categories = useCategories()
  return (
    <SafeToSpendView
      data={s}
      categories={categories.data ?? []}
      categoriesError={categories.isError}
      onRetryCategories={() => {
        void categories.refetch()
      }}
      variant={variant}
      titleAs={titleAs}
    />
  )
}

export interface SafeToSpendViewProps extends SafeToSpendCardProps {
  /** Exactly what `useSafeToSpend()` returns — never a re-derived variant. */
  data: SafeToSpend
  categories: CategoryView[]
  categoriesError?: boolean
  onRetryCategories?: () => void
}

/**
 * Pure presentation of an already-computed Safe-to-Spend result. Takes the
 * hook's return value as-is so a dev harness can render the real card from a
 * static fixture without any backend, and so no second implementation of the
 * formula can creep into a preview path.
 */
export function SafeToSpendView({
  data: s,
  categories,
  categoriesError = false,
  onRetryCategories,
  variant = 'full',
  titleAs = 'span',
}: SafeToSpendViewProps) {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'planning'])
  const navigate = useNavigate()
  const [breakdownOpen, setBreakdownOpen] = useState(false)

  if (s.isError && !s.result) {
    return (
      <Card data-today-state="error" data-today-section="safe-to-spend">
        <ErrorState
          title={t('common:errorTitle')}
          onRetry={s.retry}
          retryLabel={t('common:retry')}
        >
          {t('common:loadError')}
        </ErrorState>
      </Card>
    )
  }
  if (s.isLoading || !s.result) {
    return (
      <div data-today-state="loading" data-today-section="safe-to-spend">
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }

  const Title = titleAs
  const showSecondary = variant === 'full'
  const r = s.result
  const money = (amt: string) => formatMoney(amt, s.base ?? 'RON', i18n.language)
  // Gate 8a.1 — every stored `YYYY-MM-DD` this card shows is rendered in the
  // UI locale. The ISO values themselves are untouched: horizons, comparisons
  // and the engine's own inputs still use the raw strings.
  const day = (value: string) => formatIsoDate(value, i18n.language)
  const hasDeficit = r.deficit !== '0.0000'
  const catName = (id: string | null) => {
    if (!id) return ''
    const c = categories.find((x) => x.id === id)
    return c ? categoryLabel(c, (k) => tk(t, k)) : ''
  }

  // Nothing eligible selected yet → real setup CTAs.
  const noSpendable = r.availableBalance === '0.0000'
  // Track C, CI-A4 — the same result, spread over the days it has to last.
  const allowance = dailyAllowance(r.safeToSpend, s.today, r.horizonEnd)
  const showAllowance = !noSpendable && r.safeToSpend !== '0.0000'

  return (
    <Card className="flex flex-col gap-4">
      {s.isError && (
        <ErrorState
          tone="warning"
          title={t('common:errorTitle')}
          onRetry={s.retry}
          retryLabel={t('common:retry')}
        >
          {t('common:loadError')}
        </ErrorState>
      )}
      {categoriesError && (
        <ErrorState
          tone="warning"
          title={t('common:errorTitle')}
          onRetry={onRetryCategories}
          retryLabel={t('common:retry')}
        >
          {t('common:loadError')}
        </ErrorState>
      )}
      <div className="flex flex-col gap-1">
        <Title className="text-sm font-medium text-ink-muted">{t('planning:safeToSpend.title')}</Title>
        <span className="text-3xl font-semibold tracking-tight text-ink">{money(r.safeToSpend)}</span>
        <span className="text-sm text-ink-subtle">
          {r.usedThirtyDayFallback
            ? t('planning:safeToSpend.thirtyDayFallback')
            : `${t('planning:safeToSpend.period')} · ${tk(t, 'planning:safeToSpend.until').replace('{{date}}', day(r.horizonEnd))}`}
        </span>
        {showAllowance && (
          <span className="text-base font-medium text-ink" data-testid="safe-to-spend-per-day">
            {t('planning:safeToSpend.perDay', { amount: money(allowance.perDay), count: allowance.days })}
          </span>
        )}
      </div>

      {showSecondary && hasDeficit && (
        <Alert tone="warning" title={t('planning:safeToSpend.deficit')}>{money(r.deficit)}</Alert>
      )}
      {showSecondary && s.overdueCount > 0 && (
        <Alert tone="danger">{tk(t, 'planning:safeToSpend.overdueWarning').replace('{{count}}', String(s.overdueCount))}</Alert>
      )}
      {s.hasVariableRateDue && (
        <Alert tone="info">{t('planning:safeToSpend.variableRateNote')}</Alert>
      )}
      {showSecondary && r.reservationsUncovered !== '0.0000' && (
        <Alert tone="warning" title={t('planning:safeToSpend.reservationsUncovered')}>
          {money(r.reservationsUncovered)}
        </Alert>
      )}
      {/* Kept in BOTH variants on purpose: this is the multi-currency
          disclosure — the exact record of what the base-currency figure above
          leaves out. Dropping it in compact mode would make a partial number
          look complete. */}
      {r.exclusions.length > 0 && (
        <Alert tone="info" title={t('planning:safeToSpend.excludedTitle')}>
          <ul className="list-disc ps-4">{r.exclusions.map((ex, i) => <li key={i}>{exclusionLabel(ex, t)}</li>)}</ul>
        </Alert>
      )}

      <div className="flex flex-col gap-1 text-sm">
        <span className="text-ink-muted">
          {t('planning:safeToSpend.nextIncome')}:{' '}
          {s.nextIncomeDueDate ? day(s.nextIncomeDueDate) : t('planning:safeToSpend.noIncome')}
        </span>
      </div>

      {showSecondary && s.upcomingBills.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold text-ink">{t('planning:safeToSpend.upcomingTitle')}</span>
          <ul className="flex flex-col gap-1">
            {s.upcomingBills.slice(0, 3).map((b) => (
              <li key={b.occurrenceId} className="flex items-center justify-between gap-3 text-sm">
                <span className="truncate text-ink">{b.merchant || catName(b.categoryId) || day(b.dueDate)}</span>
                <span className="shrink-0 text-ink-muted">{day(b.dueDate)} · {formatMoney(b.amount, b.currency, i18n.language)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" trailingIcon={<ArrowRight className="h-4 w-4 rtl-flip" aria-hidden="true" />} onClick={() => setBreakdownOpen(true)}>
          {t('planning:safeToSpend.seeCalculation')}
        </Button>
      </div>

      {/* Contextual real CTAs for missing pieces. */}
      {showSecondary && (noSpendable || s.nextIncomeDueDate === null) && (
        <div className="flex flex-col gap-2 border-t border-border pt-4">
          {noSpendable && (
            <button type="button" className="flex min-h-touch items-center gap-2 text-start text-sm font-medium text-primary hover:underline" onClick={() => navigate('/app/money')}>
              <Wallet className="h-4 w-4" aria-hidden="true" />{t('planning:safeToSpend.ctaSelectAccounts')}
            </button>
          )}
          {s.nextIncomeDueDate === null && (
            <button type="button" className="flex min-h-touch items-center gap-2 text-start text-sm font-medium text-primary hover:underline" onClick={() => navigate('/app/plans?tab=recurring')}>
              <TrendingUp className="h-4 w-4" aria-hidden="true" />{t('planning:safeToSpend.ctaAddIncome')}
            </button>
          )}
          <button type="button" className="flex min-h-touch items-center gap-2 text-start text-sm font-medium text-primary hover:underline" onClick={() => navigate('/app/plans?tab=budget')}>
            <PiggyBank className="h-4 w-4" aria-hidden="true" />{t('planning:safeToSpend.ctaCreateBudget')}
          </button>
          <button type="button" className="flex min-h-touch items-center gap-2 text-start text-sm font-medium text-primary hover:underline" onClick={() => navigate('/app/plans?tab=recurring')}>
            <CalendarClock className="h-4 w-4" aria-hidden="true" />{t('planning:safeToSpend.ctaAddBills')}
          </button>
        </div>
      )}

      <Modal open={breakdownOpen} onClose={() => setBreakdownOpen(false)} title={t('planning:safeToSpend.breakdownTitle')} closeLabel={t('common:close')}>
        <dl className="flex flex-col divide-y divide-border">
          {(
            [
              { key: 'availableBalance', display: money(r.availableBalance) },
              { key: 'budgetReserved', display: `− ${money(r.budgetReserved)}` },
              { key: 'billsUncovered', display: `− ${money(r.billsUncovered)}` },
              { key: 'debtPayments', display: `− ${money(r.debtPaymentsDue)}` },
              { key: 'goalReserved', display: `− ${money(r.goalReserved)}` },
              { key: 'plannedContributions', display: `− ${money(r.plannedContributions)}` },
            ] as const
          ).map((row) => (
            <div key={row.key} className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-sm text-ink-muted">{tk(t, `planning:safeToSpend.${row.key}`)}</dt>
              <dd className="text-sm font-medium text-ink">{row.display}</dd>
            </div>
          ))}
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-base font-semibold text-ink">{t('planning:safeToSpend.result')}</dt>
            <dd className="text-base font-semibold text-ink">{money(r.safeToSpend)}</dd>
          </div>
          {hasDeficit && (
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-sm text-danger">{t('planning:safeToSpend.deficit')}</dt>
              <dd className="text-sm font-medium text-danger">{money(r.deficit)}</dd>
            </div>
          )}
        </dl>
        {r.exclusions.length > 0 && (
          <div className="mt-4">
            <p className="mb-1 text-sm font-semibold text-ink">{t('planning:safeToSpend.excludedTitle')}</p>
            <ul className="list-disc ps-5 text-sm text-ink-muted">
              {r.exclusions.map((ex, i) => <li key={i}>{exclusionLabel(ex, t)}</li>)}
            </ul>
          </div>
        )}
      </Modal>
    </Card>
  )
}
