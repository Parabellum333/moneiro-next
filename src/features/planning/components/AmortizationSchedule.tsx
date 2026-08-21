import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge, Button } from '@/components/ui'
import { formatIsoDate } from '@/i18n/format'
import { formatMoney } from '@/features/finance/money'
import type { BadgeTone } from '@/components/ui'
import type { ScheduleRow } from '../domain/amortizationEngine'
import { AMORTIZATION_VISIBLE_ROWS } from '../debtPagination'

interface Props {
  rows: ScheduleRow[]
  currency: string
}

const STATUS_TONE: Record<ScheduleRow['status'], BadgeTone> = {
  paid: 'positive',
  due: 'warning',
  projected: 'neutral',
}

/**
 * Accessible amortization schedule: a scrollable table on wider screens, an
 * expandable card list on phones. No table ever exceeds the viewport width.
 *
 * Premium 1.0 Gate 10-b — rendered in increments of
 * `AMORTIZATION_VISIBLE_ROWS` (24, two years of monthly instalments) instead
 * of the previous 12-then-everything toggle.
 *
 * Two years is the horizon a person actually reasons about, and the increment
 * matters at the other end: a thirty-year mortgage is 360 rows, and the old
 * "Show all" mounted every one of them — plus 360 `<details>` elements on a
 * phone — in a single commit.
 *
 * This bounds RENDERING ONLY. `rows` is always the COMPLETE schedule, and
 * every figure derived from it — total interest, payoff date, the prepayment
 * simulation — is computed over all of it, never over what is on screen. The
 * count line below says which it is, so "24 of 360" is never read as "360".
 */
export function AmortizationSchedule({ rows, currency }: Props) {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'debts'])
  const [visibleCount, setVisibleCount] = useState(AMORTIZATION_VISIBLE_ROWS)

  // A different schedule is a different list. Without this, switching contract
  // or simulating a prepayment would keep however far the reader had expanded
  // the previous one — and on a shorter schedule that reads as "already all of
  // it" when it is not.
  useEffect(() => {
    setVisibleCount(AMORTIZATION_VISIBLE_ROWS)
  }, [rows])

  const money = (v: string) => formatMoney(v, currency, i18n.language)
  const day = (v: string) => formatIsoDate(v, i18n.language)
  const visible = rows.slice(0, visibleCount)
  const remaining = rows.length - visible.length
  const statusLabel = (s: ScheduleRow['status']) => t(`debts:contract.status_${s}`)

  if (rows.length === 0) {
    return <p className="text-sm text-ink-subtle">{t('debts:contract.noSchedule')}</p>
  }

  return (
    <div className="flex flex-col gap-3" data-amortization-rows={visible.length} data-amortization-total={rows.length}>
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
                {/* The stored value is `YYYY-MM-DD`, a machine value. */}
                <td className="py-2 pe-3 text-ink">{day(r.date)}</td>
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
                  #{r.number} · {day(r.date)}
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

      {remaining > 0 && (
        <Button
          variant="secondary"
          onClick={() => setVisibleCount((n) => n + AMORTIZATION_VISIBLE_ROWS)}
          className="min-h-11 self-start"
          data-amortization-action="show-more"
        >
          {/* The label names how many MORE arrive, not how many exist: on a
              360-row schedule the next press adds 24, and a button reading
              "Show all (360)" promised something else entirely. */}
          {t('debts:contract.showMoreRows', {
            count: Math.min(remaining, AMORTIZATION_VISIBLE_ROWS),
          })}
        </Button>
      )}

      {/* Which rows are on screen, out of how many the schedule really has.
          Announced politely so a screen reader learns the table grew without
          the focus moving. */}
      <p className="text-xs text-ink-subtle" role="status" aria-live="polite">
        {remaining > 0
          ? t('debts:contract.scheduleShowing', { shown: visible.length, total: rows.length })
          : t('debts:contract.scheduleComplete', { count: rows.length })}
      </p>
    </div>
  )
}
