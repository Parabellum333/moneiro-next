import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui'
import { formatMoney } from '@/features/finance/money'
import type { BadgeTone } from '@/components/ui'
import type { ScheduleRow } from '../domain/amortizationEngine'

interface Props {
  rows: ScheduleRow[]
  currency: string
}

const STATUS_TONE: Record<ScheduleRow['status'], BadgeTone> = {
  paid: 'positive',
  due: 'warning',
  projected: 'neutral',
}

/** Accessible amortization schedule: a scrollable table on wider screens, an
 *  expandable card list on phones. No table ever exceeds the viewport width. */
export function AmortizationSchedule({ rows, currency }: Props) {
  const { t, i18n } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'debts'])
  const [showAll, setShowAll] = useState(false)
  const money = (v: string) => formatMoney(v, currency, i18n.language)
  const visible = showAll ? rows : rows.slice(0, 12)
  const statusLabel = (s: ScheduleRow['status']) => t(`debts:contract.status_${s}`)

  if (rows.length === 0) {
    return <p className="text-sm text-ink-subtle">{t('debts:contract.noSchedule')}</p>
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Desktop / tablet: a real table inside a horizontal scroll container. */}
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full min-w-[40rem] border-collapse text-sm">
          <caption className="sr-only">{t('debts:contract.scheduleCaption')}</caption>
          <thead>
            <tr className="border-b border-border text-start text-ink-muted">
              <th scope="col" className="py-2 pe-3 text-start font-medium">#</th>
              <th scope="col" className="py-2 pe-3 text-start font-medium">{t('common:dueDate')}</th>
              <th scope="col" className="py-2 pe-3 text-end font-medium">{t('debts:debtPay.principal')}</th>
              <th scope="col" className="py-2 pe-3 text-end font-medium">{t('debts:debtPay.interest')}</th>
              <th scope="col" className="py-2 pe-3 text-end font-medium">{t('debts:debtPay.total')}</th>
              <th scope="col" className="py-2 pe-3 text-end font-medium">{t('debts:contract.balance')}</th>
              <th scope="col" className="py-2 text-start font-medium">{t('debts:contract.statusCol')}</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.number} className="border-b border-border/60">
                <td className="py-2 pe-3 text-ink-muted">{r.number}</td>
                <td className="py-2 pe-3 text-ink">{r.date}</td>
                <td className="py-2 pe-3 text-end text-ink">{money(r.principal)}</td>
                <td className="py-2 pe-3 text-end text-ink">{money(r.interest)}</td>
                <td className="py-2 pe-3 text-end font-medium text-ink">{money(r.totalPayment)}</td>
                <td className="py-2 pe-3 text-end text-ink-muted">{money(r.closingBalance)}</td>
                <td className="py-2"><Badge tone={STATUS_TONE[r.status]}>{statusLabel(r.status)}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile: expandable cards. */}
      <ul className="flex flex-col gap-2 sm:hidden">
        {visible.map((r) => (
          <li key={r.number}>
            <details className="rounded-lg border border-border p-3 text-sm">
              <summary className="flex cursor-pointer items-center justify-between gap-3">
                <span className="font-medium text-ink">
                  #{r.number} · {r.date}
                </span>
                <span className="flex items-center gap-2">
                  <span className="font-medium text-ink">{money(r.totalPayment)}</span>
                  <Badge tone={STATUS_TONE[r.status]}>{statusLabel(r.status)}</Badge>
                </span>
              </summary>
              <dl className="mt-2 flex flex-col gap-1 text-ink-muted">
                <div className="flex justify-between"><dt>{t('debts:debtPay.principal')}</dt><dd className="text-ink">{money(r.principal)}</dd></div>
                <div className="flex justify-between"><dt>{t('debts:debtPay.interest')}</dt><dd className="text-ink">{money(r.interest)}</dd></div>
                {r.fee !== '0.0000' && <div className="flex justify-between"><dt>{t('debts:debtPay.fee')}</dt><dd className="text-ink">{money(r.fee)}</dd></div>}
                <div className="flex justify-between"><dt>{t('debts:contract.balance')}</dt><dd className="text-ink">{money(r.closingBalance)}</dd></div>
              </dl>
            </details>
          </li>
        ))}
      </ul>

      {rows.length > 12 && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="min-h-touch self-start text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {showAll
            ? t('debts:contract.showFewer')
            : t('debts:contract.showAll', { count: rows.length })}
        </button>
      )}
    </div>
  )
}
