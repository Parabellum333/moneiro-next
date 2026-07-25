import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { ArrowRight, Wallet, TrendingUp, PiggyBank, CalendarClock } from 'lucide-react'
import { Alert, Button, Card, Modal, Skeleton } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatMoney } from '@/features/finance/money'
import { categoryLabel } from '@/features/finance/model'
import { useCategories } from '@/features/finance/useFinance'
import { useSafeToSpend } from '../useSafeToSpend'
import type { Exclusion } from '../safeToSpend'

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

export function SafeToSpendCard() {
  const { t, i18n } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'planning'])
  const navigate = useNavigate()
  const s = useSafeToSpend()
  const categories = useCategories()
  const [breakdownOpen, setBreakdownOpen] = useState(false)

  if (s.isLoading || !s.result) {
    return <Skeleton className="h-40 w-full" />
  }

  const r = s.result
  const money = (amt: string) => formatMoney(amt, s.base ?? 'RON', i18n.language)
  const hasDeficit = r.deficit !== '0.0000'
  const catName = (id: string | null) => {
    if (!id) return ''
    const c = categories.data?.find((x) => x.id === id)
    return c ? categoryLabel(c, (k) => tk(t, k)) : ''
  }

  // Nothing eligible selected yet → real setup CTAs.
  const noSpendable = r.availableBalance === '0.0000'

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium text-ink-muted">{t('planning:safeToSpend.title')}</span>
        <span className="text-3xl font-semibold tracking-tight text-ink">{money(r.safeToSpend)}</span>
        <span className="text-sm text-ink-subtle">
          {r.usedThirtyDayFallback
            ? t('planning:safeToSpend.thirtyDayFallback')
            : `${t('planning:safeToSpend.period')} · ${tk(t, 'planning:safeToSpend.until').replace('{{date}}', r.horizonEnd)}`}
        </span>
      </div>

      {hasDeficit && (
        <Alert tone="warning" title={t('planning:safeToSpend.deficit')}>{money(r.deficit)}</Alert>
      )}
      {s.overdueCount > 0 && (
        <Alert tone="danger">{tk(t, 'planning:safeToSpend.overdueWarning').replace('{{count}}', String(s.overdueCount))}</Alert>
      )}
      {s.hasVariableRateDue && (
        <Alert tone="info">{t('planning:safeToSpend.variableRateNote')}</Alert>
      )}
      {r.reservationsUncovered !== '0.0000' && (
        <Alert tone="warning" title={t('planning:safeToSpend.reservationsUncovered')}>
          {money(r.reservationsUncovered)}
        </Alert>
      )}
      {r.exclusions.length > 0 && (
        <Alert tone="info" title={t('planning:safeToSpend.excludedTitle')}>
          <ul className="list-disc ps-4">{r.exclusions.map((ex, i) => <li key={i}>{exclusionLabel(ex, t)}</li>)}</ul>
        </Alert>
      )}

      <div className="flex flex-col gap-1 text-sm">
        <span className="text-ink-muted">
          {t('planning:safeToSpend.nextIncome')}: {s.nextIncomeDueDate ?? t('planning:safeToSpend.noIncome')}
        </span>
      </div>

      {s.upcomingBills.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold text-ink">{t('planning:safeToSpend.upcomingTitle')}</span>
          <ul className="flex flex-col gap-1">
            {s.upcomingBills.slice(0, 3).map((b) => (
              <li key={b.occurrenceId} className="flex items-center justify-between gap-3 text-sm">
                <span className="truncate text-ink">{b.merchant || catName(b.categoryId) || b.dueDate}</span>
                <span className="shrink-0 text-ink-muted">{b.dueDate} · {formatMoney(b.amount, b.currency, i18n.language)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" trailingIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />} onClick={() => setBreakdownOpen(true)}>
          {t('planning:safeToSpend.seeCalculation')}
        </Button>
      </div>

      {/* Contextual real CTAs for missing pieces. */}
      {(noSpendable || s.nextIncomeDueDate === null) && (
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
