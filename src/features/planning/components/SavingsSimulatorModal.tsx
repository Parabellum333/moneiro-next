import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Input, Modal, Select } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { currencyDecimals, formatMoney, normalizeAmountInput } from '@/features/finance/money'
import type { AccountView, SavingsDetailView } from '@/features/finance/model'
import {
  earlyWithdrawalEstimate,
  projectSavings,
} from '../domain/savingsProjectionEngine'
import type { Compounding, InterestMethod, RateKind } from '../domain/savingsProjectionEngine'

interface Props {
  open: boolean
  onClose: () => void
  account: AccountView
  detail: SavingsDetailView | null
}

type Tool = 'simulate' | 'early'
const COMPOUNDINGS: Compounding[] = ['monthly', 'quarterly', 'annually', 'daily']

/** Savings projection + early-withdrawal estimate. Estimate only: never records a
 *  transaction and never changes safe-to-spend. */
export function SavingsSimulatorModal({ open, onClose, account, detail }: Props) {
  const { t, i18n } = useTranslation()
  const [tool, setTool] = useState<Tool>('simulate')
  const decimals = currencyDecimals(account.currency)
  const money = (v: string) => formatMoney(v, account.currency, i18n.language)
  const owed = account.balance

  const [principal, setPrincipal] = useState(owed)
  const [rate, setRate] = useState(detail?.apy ?? '0')
  const [rateKind, setRateKind] = useState<RateKind>(detail?.rate_kind ?? 'APY')
  const [method, setMethod] = useState<InterestMethod>(detail?.interest_method ?? 'compound')
  const [compounding, setCompounding] = useState<Compounding>(
    (COMPOUNDINGS.includes(detail?.compounding as Compounding) ? detail!.compounding : 'monthly') as Compounding,
  )
  const [periods, setPeriods] = useState('12')
  const [contribution, setContribution] = useState('')
  const [timing, setTiming] = useState<'begin' | 'end'>('end')

  const [withdrawAmount, setWithdrawAmount] = useState(owed)

  const projection = useMemo(() => {
    const n = Math.max(0, Math.trunc(Number(periods) || 0))
    if (n <= 0) return null
    const common = {
      principal: normalizeAmountInput(principal || '0'),
      rateKind,
      method,
      compounding,
      periods: n,
      contributionPerPeriod: contribution.trim() ? normalizeAmountInput(contribution) : null,
      contributionTiming: timing,
      currencyDecimals: decimals,
    }
    const withInterest = projectSavings({ ...common, annualRate: normalizeAmountInput(rate || '0') })
    const withoutInterest = projectSavings({ ...common, annualRate: '0' })
    return { withInterest, withoutInterest }
  }, [principal, rate, rateKind, method, compounding, periods, contribution, timing, decimals])

  const withdrawal = useMemo(
    () =>
      earlyWithdrawalEstimate(
        normalizeAmountInput(withdrawAmount || account.balance),
        detail?.early_withdrawal_penalty_type ?? 'none',
        detail?.early_withdrawal_penalty_value ?? null,
        decimals,
      ),
    [withdrawAmount, detail, decimals, account.balance],
  )

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('planning.savings.toolsTitle')}
      closeLabel={t('common.close')}
      footer={<Button variant="secondary" onClick={onClose}>{t('common.close')}</Button>}
    >
      <div className="flex flex-col gap-4">
        <div className="flex gap-2">
          <button type="button" onClick={() => setTool('simulate')} aria-pressed={tool === 'simulate'} className={tabClass(tool === 'simulate')}>{t('planning.savings.simulator')}</button>
          <button type="button" onClick={() => setTool('early')} aria-pressed={tool === 'early'} className={tabClass(tool === 'early')}>{t('planning.savings.earlyWithdrawal')}</button>
        </div>

        {tool === 'simulate' ? (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <Input label={t('planning.savings.initial')} inputMode="decimal" value={principal} onChange={(e) => setPrincipal(e.target.value)} />
              <Input label={t('planning.debt.apr')} inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Select label={t('planning.savings.rateKind')} options={[{ value: 'APY', label: 'APY' }, { value: 'APR', label: 'APR' }]} value={rateKind} onChange={(e) => setRateKind(e.target.value as RateKind)} />
              <Select label={t('planning.savings.method')} options={[{ value: 'compound', label: t('planning.savings.compound') }, { value: 'simple', label: t('planning.savings.simple') }]} value={method} onChange={(e) => setMethod(e.target.value as InterestMethod)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Select label={t('planning.savings.compounding')} options={COMPOUNDINGS.map((c) => ({ value: c, label: tk(t, `planning.savings.compounding_${c}`) }))} value={compounding} onChange={(e) => setCompounding(e.target.value as Compounding)} />
              <Input label={t('planning.savings.periods')} inputMode="numeric" value={periods} onChange={(e) => setPeriods(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Input label={t('planning.savings.contribution')} inputMode="decimal" value={contribution} onChange={(e) => setContribution(e.target.value)} />
              <Select label={t('planning.savings.timing')} options={[{ value: 'end', label: t('planning.savings.timingEnd') }, { value: 'begin', label: t('planning.savings.timingBegin') }]} value={timing} onChange={(e) => setTiming(e.target.value as 'begin' | 'end')} />
            </div>

            {projection && (
              <div className="flex flex-col gap-1 rounded-lg bg-surface-muted p-3 text-sm">
                <Row label={t('planning.savings.finalValue')} value={money(projection.withInterest.futureValue)} strong />
                <Row label={t('planning.savings.totalContributions')} value={money(projection.withInterest.totalContributions)} />
                <Row label={t('planning.savings.estimatedInterest')} value={money(projection.withInterest.totalInterest)} />
                <Row label={t('planning.savings.withoutInterest')} value={money(projection.withoutInterest.futureValue)} />
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <Input label={t('planning.savings.withdrawAmount')} inputMode="decimal" value={withdrawAmount} onChange={(e) => setWithdrawAmount(e.target.value)} />
            <div className="flex flex-col gap-1 rounded-lg bg-surface-muted p-3 text-sm">
              <Row label={t('planning.savings.penalty')} value={money(withdrawal.penalty)} />
              <Row label={t('planning.savings.estimatedNet')} value={money(withdrawal.estimatedValue)} strong />
            </div>
          </div>
        )}

        <p className="text-xs text-ink-subtle">{t('planning.contract.assumptionEstimate')}</p>
        <p className="text-xs text-ink-subtle">{t('finance.calc.assumptionNotAdvice')}</p>
      </div>
    </Modal>
  )
}

function tabClass(active: boolean): string {
  return [
    'min-h-touch flex-1 rounded-md border px-3 text-sm font-medium transition-colors',
    'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
    active ? 'border-primary bg-primary-soft text-primary' : 'border-border text-ink hover:bg-surface-muted',
  ].join(' ')
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span className="text-ink-muted">{label}</span>
      <span className={strong ? 'font-semibold text-ink' : 'font-medium text-ink'}>{value}</span>
    </div>
  )
}
