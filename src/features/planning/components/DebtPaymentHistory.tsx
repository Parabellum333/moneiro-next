import { useTranslation } from 'react-i18next'
import { Undo2 } from 'lucide-react'
import { Badge, IconButton } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatMoney } from '@/features/finance/money'
import type { DebtPaymentView } from '../model'
import { useArchiveDebtPayment } from '../usePlanning'

interface Props {
  payments: DebtPaymentView[]
  currency: string
}

/** Payment history for one debt account: principal / interest / fee / total,
 *  with a reversible archive. */
export function DebtPaymentHistory({ payments, currency }: Props) {
  const { t, i18n } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'debts'])
  const archive = useArchiveDebtPayment()
  const rows = payments.filter((p) => !p.is_archived)
  const money = (v: string, cur = currency) => formatMoney(v, cur, i18n.language)

  if (rows.length === 0) {
    return <p className="text-sm text-ink-subtle">{t('debts:debtPay.noHistory')}</p>
  }

  return (
    <ul className="flex flex-col gap-2">
      {rows.map((p) => (
        <li
          key={p.id}
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm"
        >
          <div className="flex min-w-0 flex-col">
            <span className="font-medium text-ink">
              {money(p.total_source_amount, p.source_currency)}
              <Badge tone="neutral" className="ms-2">
                {tk(t, `debts:debtPay.kind_${p.payment_kind}`)}
              </Badge>
            </span>
            <span className="text-ink-muted">
              {t('debts:debtPay.principal')} {money(p.principal_source_amount, p.source_currency)}
              {' · '}
              {t('debts:debtPay.interest')} {money(p.interest_source_amount, p.source_currency)}
              {' · '}
              {t('debts:debtPay.fee')} {money(p.fee_source_amount, p.source_currency)}
            </span>
            <span className="text-xs text-ink-subtle">{p.payment_date}</span>
          </div>
          <IconButton
            label={t('debts:debtPay.reverse')}
            icon={<Undo2 className="h-5 w-5" />}
            onClick={() => archive.mutate(p.id)}
          />
        </li>
      ))}
    </ul>
  )
}
