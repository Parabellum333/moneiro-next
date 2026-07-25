import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Card, Input, Select } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatMoney } from '@/features/finance/money'
import type { AccountView } from '@/features/finance/model'
import type { DebtDetailView, DebtRatePeriodView } from '../model'
import { currentScheduleInput } from '../domain/contractSchedule'
import { simulatePrepayment } from '../domain/prepaymentSimulator'
import type { PenaltyType, PrepaymentMode } from '../domain/prepaymentSimulator'

interface Props {
  account: AccountView
  debt: DebtDetailView
  ratePeriods: DebtRatePeriodView[]
  onUseAmount: (extra: string) => void
}

/** A side-effect-free prepayment simulator. "Use this amount" only opens the
 *  extra-payment modal — it never records a payment. */
export function PrepaymentSimulator({ account, debt, ratePeriods, onUseAmount }: Props) {
  const { t, i18n } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'money', 'debts'])
  const [mode, setMode] = useState<PrepaymentMode>('reduce_term')
  const [extra, setExtra] = useState('')
  const [recurring, setRecurring] = useState('false')

  const money = (v: string) => formatMoney(v, account.currency, i18n.language)
  const baseInput = currentScheduleInput(debt, account, ratePeriods)

  const result = useMemo(() => {
    if (!baseInput.ok || extra.trim() === '') return null
    return simulatePrepayment(baseInput.input, {
      mode,
      extra,
      recurring: recurring === 'true',
      penaltyType: (debt.prepayment_penalty_type ?? 'none') as PenaltyType,
      penaltyValue: debt.prepayment_penalty_value,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extra, mode, recurring, debt.id, account.balance])

  if (!baseInput.ok) {
    return (
      <Alert tone="info">{t('debts:contract.simNeedsData')}</Alert>
    )
  }

  return (
    <Card elevation="plain" className="flex flex-col gap-4 p-4">
      <h3 className="text-base font-semibold text-ink">{t('debts:contract.prepayTitle')}</h3>
      <Select
        label={t('debts:contract.prepayMode')}
        options={[
          { value: 'reduce_term', label: t('debts:contract.reduceTerm') },
          { value: 'reduce_payment', label: t('debts:contract.reducePayment') },
        ]}
        value={mode}
        onChange={(e) => setMode(e.target.value as PrepaymentMode)}
      />
      <Input
        label={t('debts:contract.extraAmount')}
        inputMode="decimal"
        value={extra}
        onChange={(e) => setExtra(e.target.value)}
      />
      {mode === 'reduce_term' && (
        <Select
          label={t('debts:contract.recurring')}
          options={[
            { value: 'false', label: t('debts:contract.oneTime') },
            { value: 'true', label: t('debts:contract.everyInstalment') },
          ]}
          value={recurring}
          onChange={(e) => setRecurring(e.target.value)}
        />
      )}

      {result && (
        <div className="flex flex-col gap-2 rounded-lg bg-surface-muted p-3 text-sm">
          <Compare label={t('debts:contract.term')} a={`${result.baseInstallments}`} b={`${result.newInstallments}`} />
          <Compare label={t('money:wizard.totalInterest')} a={money(result.baseTotalInterest)} b={money(result.newTotalInterest)} />
          {mode === 'reduce_payment' && (
            <Compare label={t('money:wizard.estimatedPayment')} a={money(result.basePayment)} b={money(result.newPayment)} />
          )}
          <Compare label={t('money:wizard.payoffDate')} a={result.basePayoffDate ?? '—'} b={result.newPayoffDate ?? '—'} />
          <Row label={t('debts:contract.installmentsSaved')} value={String(result.installmentsSaved)} />
          <Row label={t('debts:contract.interestSaved')} value={money(result.interestSaved)} />
          {debt.prepayment_penalty_type && debt.prepayment_penalty_type !== 'none' && (
            <Row label={t('debts:contract.penaltyCost')} value={money(result.penalty)} />
          )}
          <Row label={t('debts:contract.netSaving')} value={money(result.netSaving)} strong />
          <div className="pt-1">
            <Button variant="secondary" onClick={() => onUseAmount(extra)}>
              {t('debts:contract.useAmount')}
            </Button>
          </div>
          {result.assumptions.map((a) => (
            <p key={a} className="text-xs text-ink-subtle">{tk(t, a)}</p>
          ))}
        </div>
      )}
    </Card>
  )
}

function Compare({ label, a, b }: { label: string; a: string; b: string }) {
  const { t } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'money', 'debts'])
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span className="text-ink-muted">{label}</span>
      <span className="text-ink">
        <span className="text-ink-subtle line-through">{a}</span>
        <span aria-hidden="true"> → </span>
        <span className="sr-only">{t('debts:contract.newValue')}: </span>
        <span className="font-medium">{b}</span>
      </span>
    </div>
  )
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span className="text-ink-muted">{label}</span>
      <span className={strong ? 'font-semibold text-ink' : 'font-medium text-ink'}>{value}</span>
    </div>
  )
}
