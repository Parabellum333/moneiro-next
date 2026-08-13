import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Input, Modal, Select } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { currencyDecimals, formatMoney, normalizeAmountInput } from '@/features/finance/money'
import { addMonthsISO } from '@/features/finance/loanCalculations'
import type { AccountView, SavingsDetailView } from '@/features/finance/model'
import {
  earlyWithdrawalEstimate,
  projectSavingsByDate,
} from '../domain/savingsProjectionEngine'
import type { Compounding, ContributionFrequency, RateKind } from '../domain/savingsProjectionEngine'
import { useProfileToday } from '@/features/profile/useProfileToday'

interface Props {
  open: boolean
  onClose: () => void
  account: AccountView
  detail: SavingsDetailView | null
  /** "Use this contribution" opens the prefilled transfer for the given amount. */
  onUseContribution?: (amount: string) => void
}

type Tool = 'simulate' | 'early'
const COMPOUNDINGS: Compounding[] = ['daily', 'monthly', 'quarterly', 'annually']
const CONTRIB_FREQS: ContributionFrequency[] = ['weekly', 'biweekly', 'monthly']

/** Savings projection (contributions at their own frequency, interest compounded
 *  separately) + early-withdrawal estimate. Estimate only: never records a
 *  transaction and never changes safe-to-spend. */
export function SavingsSimulatorModal({ open, onClose, account, detail, onUseContribution }: Props) {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money', 'debts', 'savings'])
  // Premium 1.0 Gate 1b — the simulation's default start date is the
  // household's own reporting day.
  const today = useProfileToday()
  const [tool, setTool] = useState<Tool>('simulate')
  const decimals = currencyDecimals(account.currency)
  const money = (v: string) => formatMoney(v, account.currency, i18n.language)

  const [principal, setPrincipal] = useState(account.balance)
  const [rate, setRate] = useState(detail?.apy ?? '0')
  const [rateKind, setRateKind] = useState<RateKind>(detail?.rate_kind ?? 'APY')
  const [compounding, setCompounding] = useState<Compounding>(
    (COMPOUNDINGS.includes(detail?.compounding as Compounding) ? detail!.compounding : 'monthly') as Compounding,
  )
  const [contribFreq, setContribFreq] = useState<ContributionFrequency>('monthly')
  const [contribution, setContribution] = useState('')
  const [timing, setTiming] = useState<'begin' | 'end'>('end')
  const [startDate, setStartDate] = useState(today)
  const [months, setMonths] = useState('12')

  const [withdrawAmount, setWithdrawAmount] = useState(account.balance)

  const projection = useMemo(() => {
    const m = Math.max(0, Math.trunc(Number(months) || 0))
    if (m <= 0) return null
    const endDate = addMonthsISO(startDate, m)
    const common = {
      principal: normalizeAmountInput(principal || '0'),
      rateKind,
      compounding,
      contributionPerPeriod: contribution.trim() ? normalizeAmountInput(contribution) : null,
      contributionFrequency: contribFreq,
      contributionTiming: timing,
      startDate,
      endDate,
      currencyDecimals: decimals,
    }
    return {
      withInterest: projectSavingsByDate({ ...common, annualRate: normalizeAmountInput(rate || '0') }),
      withoutInterest: projectSavingsByDate({ ...common, annualRate: '0' }),
    }
  }, [principal, rate, rateKind, compounding, contribFreq, contribution, timing, startDate, months, decimals])

  const withdrawal = useMemo(
    () => earlyWithdrawalEstimate(
      normalizeAmountInput(withdrawAmount || account.balance),
      detail?.early_withdrawal_penalty_type ?? 'none',
      detail?.early_withdrawal_penalty_value ?? null,
      decimals,
    ),
    [withdrawAmount, detail, decimals, account.balance],
  )

  return (
    <Modal open={open} onClose={onClose} title={t('savings:savings.toolsTitle')} closeLabel={t('common:close')}
      footer={<Button variant="secondary" onClick={onClose}>{t('common:close')}</Button>}>
      <div className="flex flex-col gap-4">
        <div className="flex gap-2">
          <button type="button" onClick={() => setTool('simulate')} aria-pressed={tool === 'simulate'} className={tabClass(tool === 'simulate')}>{t('savings:savings.simulator')}</button>
          <button type="button" onClick={() => setTool('early')} aria-pressed={tool === 'early'} className={tabClass(tool === 'early')}>{t('savings:savings.earlyWithdrawal')}</button>
        </div>

        {tool === 'simulate' ? (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <Input label={t('savings:savings.initial')} inputMode="decimal" value={principal} onChange={(e) => setPrincipal(e.target.value)} />
              <Input label={t('debts:debt.apr')} inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Select label={t('savings:savings.rateKind')} options={[{ value: 'APY', label: 'APY' }, { value: 'APR', label: 'APR' }]} value={rateKind} onChange={(e) => setRateKind(e.target.value as RateKind)} />
              <Select label={t('savings:savings.compounding')} options={COMPOUNDINGS.map((c) => ({ value: c, label: tk(t, `savings:savings.compounding_${c}`) }))} value={compounding} onChange={(e) => setCompounding(e.target.value as Compounding)} />
            </div>
            <p className="text-xs text-ink-subtle">{t('savings:savings.freqExplain')}</p>
            <div className="grid grid-cols-2 gap-3">
              <Input label={t('savings:savings.contribution')} inputMode="decimal" value={contribution} onChange={(e) => setContribution(e.target.value)} />
              <Select label={t('savings:savings.contribFrequency')} options={CONTRIB_FREQS.map((f) => ({ value: f, label: tk(t, `common:frequency.${f}`) }))} value={contribFreq} onChange={(e) => setContribFreq(e.target.value as ContributionFrequency)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Select label={t('savings:savings.timing')} options={[{ value: 'end', label: t('savings:savings.timingEnd') }, { value: 'begin', label: t('savings:savings.timingBegin') }]} value={timing} onChange={(e) => setTiming(e.target.value as 'begin' | 'end')} />
              <Input label={t('savings:savings.horizonMonths')} inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} />
            </div>
            <Input label={t('savings:savings.startDate')} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />

            {projection && (
              <div className="flex flex-col gap-1 rounded-lg bg-surface-muted p-3 text-sm">
                <Row label={t('savings:savings.finalValue')} value={money(projection.withInterest.futureValue)} strong />
                <Row label={t('savings:savings.totalContributions')} value={money(projection.withInterest.totalContributions)} />
                <Row label={t('savings:savings.estimatedInterest')} value={money(projection.withInterest.totalInterest)} />
                <Row label={t('savings:savings.withoutInterest')} value={money(projection.withoutInterest.futureValue)} />
              </div>
            )}
            {onUseContribution && contribution.trim() !== '' && (
              <Button variant="secondary" onClick={() => onUseContribution(normalizeAmountInput(contribution))}>{t('savings:savings.useContribution')}</Button>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <Input label={t('savings:savings.withdrawAmount')} inputMode="decimal" value={withdrawAmount} onChange={(e) => setWithdrawAmount(e.target.value)} />
            <div className="flex flex-col gap-1 rounded-lg bg-surface-muted p-3 text-sm">
              <Row label={t('savings:savings.penalty')} value={money(withdrawal.penalty)} />
              <Row label={t('savings:savings.estimatedNet')} value={money(withdrawal.estimatedValue)} strong />
            </div>
          </div>
        )}

        <p className="text-xs text-ink-subtle">{t('debts:contract.assumptionEstimate')}</p>
        <p className="text-xs text-ink-subtle">{t('money:calc.assumptionNotAdvice')}</p>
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
