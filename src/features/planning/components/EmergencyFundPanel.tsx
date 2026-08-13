import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Badge, Card, Input } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { currencyDecimals, formatMoney } from '@/features/finance/money'
import { categoryLabel } from '@/features/finance/model'
import { useCategories, useTransactions } from '@/features/finance/useFinance'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { useSetCategoryEssential } from '../usePlanning'
import { computeEmergencyFund } from '../domain/emergencyFund'
import type { SavingsGoalView } from '../model'
import { addDays } from '../safeToSpend'

interface Props {
  goal: SavingsGoalView
  /** Real current amount (dedicated balance or reserved total). */
  current: string
  canWrite: boolean
}

const WINDOW_MONTHS = 3

/**
 * Emergency-fund estimator for an emergency_fund goal. The monthly essential
 * figure is the real average of CLEARED essential expenses (base currency), or a
 * manual value when history is insufficient. Guidance, not financial advice.
 */
export function EmergencyFundPanel({ goal, current, canWrite }: Props) {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'savings'])
  const categories = useCategories()
  const transactions = useTransactions()
  const setEssential = useSetCategoryEssential()
  // Premium 1.0 Gate 1b — the 90-day lookback window starts from the
  // household's own reporting day, not the browser's.
  const today = useProfileToday()
  const [manual, setManual] = useState('')
  const [manageOpen, setManageOpen] = useState(false)

  const decimals = currencyDecimals(goal.currency)
  const money = (v: string) => formatMoney(v, goal.currency, i18n.language)
  const essentialCategories = (categories.data ?? []).filter((c) => c.is_essential && !c.is_archived)

  const result = useMemo(() => {
    const since = addDays(today, -WINDOW_MONTHS * 30)
    const expenses = (transactions.data ?? [])
      .filter((x) => x.type === 'expense' && !x.is_archived && x.occurred_at >= since)
      .map((x) => ({
        category_id: x.category_id,
        base_amount: x.base_amount ?? null,
        status: (x.status === 'pending' ? 'pending' : 'cleared') as 'pending' | 'cleared',
      }))
    return computeEmergencyFund({
      essentialCategoryIds: essentialCategories.map((c) => c.id),
      expenses,
      monthsOfHistory: WINDOW_MONTHS,
      monthsTarget: goal.emergency_months ?? 6,
      currentAmount: current,
      manualMonthlyEssential: manual.trim() ? manual : null,
      currencyDecimals: decimals,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transactions.data, categories.data, goal.emergency_months, current, manual, today])

  return (
    <Card elevation="plain" className="flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between gap-3">
        <h4 className="text-sm font-semibold text-ink">{t('savings:emergency.title')}</h4>
        <Badge tone="neutral">{t('savings:emergency.monthsCover', { count: goal.emergency_months ?? 6 })}</Badge>
      </div>

      {result.insufficientHistory && (
        <Alert tone="warning">{t('savings:emergency.insufficient')}</Alert>
      )}
      {result.usedManual && (
        <p className="text-xs text-ink-subtle">{t('savings:emergency.usingManual')}</p>
      )}
      {result.unconvertedCount > 0 && (
        <Alert tone="info">{t('savings:emergency.unconverted', { count: result.unconvertedCount })}</Alert>
      )}

      <dl className="flex flex-col gap-1 text-sm">
        <Row label={t('savings:emergency.monthly')} value={money(result.monthlyEssential)} />
        <Row label={t('savings:emergency.target')} value={money(result.target)} strong />
        <Row label={t('savings:emergency.current')} value={money(result.current)} />
        <Row label={t('savings:emergency.deficit')} value={money(result.deficit)} />
        <Row label={t('savings:emergency.monthsCovered')} value={result.monthsCovered} />
        {result.pendingExcluded !== '0.0000' && (
          <Row label={t('savings:emergency.pending')} value={money(result.pendingExcluded)} />
        )}
      </dl>

      {canWrite && (
        <Input
          label={t('savings:emergency.manualLabel')}
          inputMode="decimal"
          hint={t('savings:emergency.manualHint')}
          value={manual}
          onChange={(e) => setManual(e.target.value)}
        />
      )}

      {canWrite && (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setManageOpen((v) => !v)}
            className="min-h-touch self-start text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {manageOpen ? t('savings:emergency.hideCategories') : t('savings:emergency.manageCategories')}
          </button>
          {manageOpen && (
            <ul className="flex flex-col gap-1">
              {(categories.data ?? [])
                .filter((c) => c.kind === 'expense' && !c.is_archived)
                .map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 rounded-md border border-border p-2 text-sm">
                    <span className="text-ink">{categoryLabel(c, (k) => tk(t, k))}</span>
                    <button
                      type="button"
                      onClick={() => setEssential.mutate({ categoryId: c.id, essential: !c.is_essential })}
                      aria-pressed={c.is_essential}
                      className={c.is_essential
                        ? 'min-h-touch rounded-md border border-primary bg-primary-soft px-3 text-xs font-medium text-primary'
                        : 'min-h-touch rounded-md border border-border px-3 text-xs font-medium text-ink-muted'}
                    >
                      {c.is_essential ? t('savings:emergency.essential') : t('savings:emergency.markEssential')}
                    </button>
                  </li>
                ))}
            </ul>
          )}
        </div>
      )}

      <p className="text-xs text-ink-subtle">{t('savings:emergency.notAdvice')}</p>
    </Card>
  )
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-ink-muted">{label}</dt>
      <dd className={strong ? 'font-semibold text-ink' : 'font-medium text-ink'}>{value}</dd>
    </div>
  )
}
