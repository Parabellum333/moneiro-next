import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Card, Input } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { currencyDecimals, formatMoney } from '@/features/finance/money'
import { cardUtilization } from '@/features/finance/cardCalculations'
import type { AccountView } from '@/features/finance/model'
import type { DebtDetailView } from '../model'
import { owedFromBalance } from '../domain/contractSchedule'
import { cardHigherPaymentEffect, simulateCardPayoff } from '../domain/cardSimulator'

interface Props {
  account: AccountView
  debt: DebtDetailView | null
}

/** Card payoff simulator — estimate only; never records interest or changes the
 *  balance (those stay in the 3C.2 engine). A card is not amortized. */
export function CardSimulatorPanel({ account, debt }: Props) {
  const { t, i18n } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'money', 'debts'])
  const owed = owedFromBalance(account.balance)
  const [payment, setPayment] = useState(debt?.min_payment ?? '')
  const [higher, setHigher] = useState('')

  const money = (v: string) => formatMoney(v, account.currency, i18n.language)
  const decimals = currencyDecimals(account.currency)

  const result = useMemo(
    () =>
      payment.trim() === ''
        ? null
        : simulateCardPayoff({
            owed,
            apr: debt?.apr ?? '0',
            monthlyPayment: payment,
            periodicFee: debt?.periodic_fee ?? null,
            currencyDecimals: decimals,
          }),
    [owed, debt?.apr, debt?.periodic_fee, payment, decimals],
  )
  const effect = useMemo(
    () =>
      payment.trim() === '' || higher.trim() === ''
        ? null
        : cardHigherPaymentEffect(
            { owed, apr: debt?.apr ?? '0', monthlyPayment: payment, periodicFee: debt?.periodic_fee ?? null, currencyDecimals: decimals },
            higher,
          ),
    [owed, debt?.apr, debt?.periodic_fee, payment, higher, decimals],
  )
  const util = cardUtilization({ owed, limit: debt?.credit_limit ?? null })

  return (
    <Card elevation="plain" className="flex flex-col gap-4 p-4">
      <h3 className="text-base font-semibold text-ink">{t('debts:contract.cardSimTitle')}</h3>

      {util.percent !== null && (
        <div className="flex items-baseline justify-between text-sm">
          <span className="text-ink-muted">{t('money:wizard.utilization')}</span>
          <span className="font-medium text-ink">{util.percent}%</span>
        </div>
      )}

      <Input
        label={t('debts:contract.monthlyPayment')}
        inputMode="decimal"
        value={payment}
        onChange={(e) => setPayment(e.target.value)}
      />

      {result && result.reason === 'payment_below_cost' && (
        <Alert tone="warning">{t('debts:contract.cardBelowCost')}</Alert>
      )}
      {result && result.reason === 'ok' && (
        <div className="flex flex-col gap-1 rounded-lg bg-surface-muted p-3 text-sm">
          <Row label={t('debts:contract.monthsToClear')} value={String(result.months)} />
          <Row label={t('money:wizard.totalInterest')} value={money(result.totalInterest)} />
          <Row label={t('money:wizard.totalToPay')} value={money(result.totalPaid)} />
        </div>
      )}

      <Input
        label={t('debts:contract.higherPayment')}
        inputMode="decimal"
        value={higher}
        onChange={(e) => setHigher(e.target.value)}
      />
      {effect?.comparable && (
        <div className="flex flex-col gap-1 rounded-lg bg-surface-muted p-3 text-sm">
          <Row label={t('money:wizard.monthsSaved')} value={String(effect.monthsSaved)} />
          <Row label={t('money:wizard.interestSaved')} value={money(effect.interestSaved ?? '0')} />
        </div>
      )}

      <p className="text-xs text-ink-subtle">{tk(t, 'debts:contract.assumptionEstimate')}</p>
    </Card>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span className="text-ink-muted">{label}</span>
      <span className="font-medium text-ink">{value}</span>
    </div>
  )
}
