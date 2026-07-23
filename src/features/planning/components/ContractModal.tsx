import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { Alert, Button, Input, Modal, Select } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { currencyDecimals, formatMoney, normalizeAmountInput } from '@/features/finance/money'
import type { AccountView } from '@/features/finance/model'
import {
  AMORTIZATION_METHODS,
  INTEREST_CALC_METHODS,
  INTEREST_RATE_TYPES,
  PAYMENT_FREQUENCIES,
  PREPAYMENT_PENALTY_TYPES,
} from '../model'
import type { DebtDetailView } from '../model'
import { useSaveDebtContract } from '../usePlanning'
import { generateSchedule } from '../domain/amortizationEngine'
import type {
  AmortizationMethod,
  CalcMethod,
  DayCountBasis,
  Frequency,
} from '../domain/amortizationEngine'
import { owedFromBalance } from '../domain/contractSchedule'

interface Props {
  open: boolean
  onClose: () => void
  account: AccountView
  debt: DebtDetailView | null
}

const PERIODS_PER_YEAR: Record<string, number> = {
  weekly: 52,
  biweekly: 26,
  monthly: 12,
  quarterly: 4,
  annually: 1,
}

const STEPS = ['basics', 'contract', 'review'] as const

interface Draft {
  creditor: string
  currentApr: string
  rateType: string
  interestCalcMethod: string
  dayCountBasis: string
  originalPrincipal: string
  amortizationMethod: string
  paymentFrequency: string
  termMode: 'years' | 'installments'
  termInstallments: string
  termYears: string
  termMonths: string
  contractStartDate: string
  firstPaymentDate: string
  scheduledMaturityDate: string
  periodicFee: string
  interestOnlyInstallments: string
  balloonAmount: string
  prepaymentPenaltyType: string
  prepaymentPenaltyValue: string
}

function opt(t: TFunction, prefix: string, values: readonly string[]) {
  return values.map((v) => ({ value: v, label: tk(t, `${prefix}.${v}`) }))
}

export function ContractModal({ open, onClose, account, debt }: Props) {
  const { t, i18n } = useTranslation()
  const save = useSaveDebtContract()
  const [step, setStep] = useState(0)
  const [advanced, setAdvanced] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [d, setD] = useState<Draft>(() => ({
    creditor: debt?.creditor ?? '',
    currentApr: debt?.apr ?? '0',
    rateType: debt?.interest_rate_type ?? 'fixed',
    interestCalcMethod: debt?.interest_calculation_method ?? 'nominal_periodic',
    dayCountBasis: debt?.interest_basis ?? 'actual_365',
    originalPrincipal: debt?.initial_principal ?? owedFromBalance(account.balance),
    amortizationMethod: debt?.amortization_method ?? 'annuity',
    paymentFrequency: debt?.payment_frequency ?? 'monthly',
    termMode: 'years' as 'years' | 'installments',
    termInstallments: debt?.original_term_installments?.toString() ?? '',
    termYears: debt?.original_term_installments ? '' : '',
    termMonths: '',
    contractStartDate: debt?.start_date ?? '',
    firstPaymentDate: debt?.first_payment_date ?? debt?.next_payment_date ?? '',
    scheduledMaturityDate: debt?.maturity_date ?? '',
    periodicFee: debt?.periodic_fee ?? '',
    interestOnlyInstallments: debt?.interest_only_installments?.toString() ?? '',
    balloonAmount: debt?.balloon_amount ?? '',
    prepaymentPenaltyType: debt?.prepayment_penalty_type ?? 'none',
    prepaymentPenaltyValue: debt?.prepayment_penalty_value ?? '',
  }))
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => setD((s) => ({ ...s, [k]: v }))

  // Deterministic, visible conversion years+months -> installments.
  const installments = useMemo(() => {
    if (d.termMode === 'installments') {
      return d.termInstallments.trim() === '' ? 0 : Math.trunc(Number(d.termInstallments))
    }
    const totalMonths =
      (d.termYears.trim() === '' ? 0 : Math.trunc(Number(d.termYears))) * 12 +
      (d.termMonths.trim() === '' ? 0 : Math.trunc(Number(d.termMonths)))
    return Math.round((totalMonths * (PERIODS_PER_YEAR[d.paymentFrequency] ?? 12)) / 12)
  }, [d.termMode, d.termInstallments, d.termYears, d.termMonths, d.paymentFrequency])

  const decimals = currencyDecimals(account.currency)
  const money = (v: string) => formatMoney(v, account.currency, i18n.language)

  // Live estimate for the review step.
  const estimate = useMemo(() => {
    if (installments <= 0 || !d.firstPaymentDate || d.originalPrincipal.trim() === '') return null
    return generateSchedule({
      principal: normalizeAmountInput(d.originalPrincipal),
      ratePeriods: [
        {
          effectiveFrom: d.contractStartDate || d.firstPaymentDate,
          annualRate: d.rateType === 'zero_interest' ? '0' : normalizeAmountInput(d.currentApr || '0'),
        },
      ],
      method: d.amortizationMethod as AmortizationMethod,
      frequency: d.paymentFrequency as Frequency,
      installments,
      startDate: d.contractStartDate || d.firstPaymentDate,
      firstPaymentDate: d.firstPaymentDate,
      calcMethod: d.interestCalcMethod as CalcMethod,
      dayCountBasis: d.dayCountBasis as DayCountBasis,
      balloonAmount: d.balloonAmount.trim() ? normalizeAmountInput(d.balloonAmount) : null,
      interestOnlyInstallments: d.interestOnlyInstallments.trim() ? Math.trunc(Number(d.interestOnlyInstallments)) : 0,
      periodicFee: d.periodicFee.trim() ? normalizeAmountInput(d.periodicFee) : null,
      currencyDecimals: decimals,
      manualPayment: debt?.scheduled_payment ?? null,
    })
  }, [d, installments, decimals, debt?.scheduled_payment])

  const submit = async () => {
    if (installments <= 0) {
      setError('planning.contract.err.termRequired')
      return
    }
    if (d.originalPrincipal.trim() === '') {
      setError('planning.contract.err.principalRequired')
      return
    }
    setError(null)
    const complete = Boolean(d.firstPaymentDate && installments > 0 && d.originalPrincipal.trim())
    try {
      await save.mutateAsync({
        accountId: account.id,
        creditor: d.creditor.trim() || null,
        originalPrincipal: normalizeAmountInput(d.originalPrincipal),
        currentApr: d.rateType === 'zero_interest' ? '0' : normalizeAmountInput(d.currentApr || '0'),
        rateType: d.rateType,
        interestCalculationMethod: d.interestCalcMethod,
        dayCountBasis: d.dayCountBasis,
        amortizationMethod: d.amortizationMethod,
        paymentFrequency: d.paymentFrequency,
        originalTermInstallments: installments,
        remainingInstallments: debt?.remaining_installments ?? installments,
        contractStartDate: d.contractStartDate || null,
        firstPaymentDate: d.firstPaymentDate || null,
        scheduledMaturityDate: d.scheduledMaturityDate || null,
        contractualPaymentAmount: estimate ? estimate.contractualPayment : null,
        periodicFee: d.periodicFee.trim() ? normalizeAmountInput(d.periodicFee) : null,
        interestOnlyInstallments: d.interestOnlyInstallments.trim() ? Math.trunc(Number(d.interestOnlyInstallments)) : null,
        balloonAmount: d.balloonAmount.trim() ? normalizeAmountInput(d.balloonAmount) : null,
        prepaymentPenaltyType: d.prepaymentPenaltyType,
        prepaymentPenaltyValue: d.prepaymentPenaltyValue.trim() ? normalizeAmountInput(d.prepaymentPenaltyValue) : null,
        nextPaymentDate: debt?.next_payment_date ?? d.firstPaymentDate ?? null,
        contractStatus: complete ? 'complete' : 'incomplete',
      })
      onClose()
    } catch {
      // Surfaced by save.isError.
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('planning.contract.title')}
      closeLabel={t('common.close')}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <span className="text-sm text-ink-subtle">
            {t('finance.wizard.stepOf', { current: step + 1, total: STEPS.length })}
          </span>
          <div className="flex gap-2">
            {step > 0 && (
              <Button variant="secondary" onClick={() => setStep((s) => s - 1)} disabled={save.isPending}>
                {t('finance.wizard.back')}
              </Button>
            )}
            {step < STEPS.length - 1 ? (
              <Button onClick={() => setStep((s) => s + 1)}>{t('finance.wizard.next')}</Button>
            ) : (
              <Button onClick={() => void submit()} loading={save.isPending}>{t('common.save')}</Button>
            )}
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {(error || save.isError) && (
          <Alert tone="danger">{error ? tk(t, error) : t('settings.saveError')}</Alert>
        )}

        {STEPS[step] === 'basics' && (
          <div className="flex flex-col gap-4">
            <Input label={t('planning.debt.creditor')} value={d.creditor} onChange={(e) => set('creditor', e.target.value)} />
            <Select
              label={t('finance.wizard.interestRateType')}
              options={opt(t, 'planning.contract.rate', INTEREST_RATE_TYPES)}
              value={d.rateType}
              onChange={(e) => set('rateType', e.target.value)}
            />
            {d.rateType !== 'zero_interest' && (
              <Input
                label={t('planning.debt.apr')}
                inputMode="decimal"
                hint={t('finance.wizard.aprHint')}
                value={d.currentApr}
                onChange={(e) => set('currentApr', e.target.value)}
              />
            )}
            <Input
              label={t('finance.wizard.initialPrincipal')}
              inputMode="decimal"
              value={d.originalPrincipal}
              onChange={(e) => set('originalPrincipal', e.target.value)}
            />
          </div>
        )}

        {STEPS[step] === 'contract' && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-ink">{t('planning.contract.terms')}</span>
              <button
                type="button"
                onClick={() => setAdvanced((v) => !v)}
                className="min-h-touch text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                {advanced ? t('finance.wizard.lessDetails') : t('finance.wizard.moreDetails')}
              </button>
            </div>

            <Select
              label={t('finance.wizard.paymentFrequency')}
              options={opt(t, 'planning.frequency', PAYMENT_FREQUENCIES)}
              value={d.paymentFrequency}
              onChange={(e) => set('paymentFrequency', e.target.value)}
            />

            {/* Deterministic, visible term entry: years+months OR installments. */}
            <div className="flex flex-col gap-2">
              <div className="flex gap-2">
                <button type="button" onClick={() => set('termMode', 'years')} aria-pressed={d.termMode === 'years'} className={termTabClass(d.termMode === 'years')}>
                  {t('planning.contract.termYearsMonths')}
                </button>
                <button type="button" onClick={() => set('termMode', 'installments')} aria-pressed={d.termMode === 'installments'} className={termTabClass(d.termMode === 'installments')}>
                  {t('planning.contract.termInstallments')}
                </button>
              </div>
              {d.termMode === 'years' ? (
                <div className="grid grid-cols-2 gap-3">
                  <Input label={t('finance.wizard.termYears')} inputMode="numeric" value={d.termYears} onChange={(e) => set('termYears', e.target.value)} />
                  <Input label={t('finance.wizard.termMonths')} inputMode="numeric" value={d.termMonths} onChange={(e) => set('termMonths', e.target.value)} />
                </div>
              ) : (
                <Input label={t('planning.contract.installments')} inputMode="numeric" value={d.termInstallments} onChange={(e) => set('termInstallments', e.target.value)} />
              )}
              <p className="text-xs text-ink-subtle">{t('planning.contract.derivedInstallments', { count: installments })}</p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Input label={t('finance.wizard.openDate')} type="date" value={d.contractStartDate} onChange={(e) => set('contractStartDate', e.target.value)} />
              <Input label={t('planning.contract.firstPayment')} type="date" value={d.firstPaymentDate} onChange={(e) => set('firstPaymentDate', e.target.value)} />
            </div>

            {advanced && (
              <>
                <Select label={t('planning.contract.amortization')} options={opt(t, 'planning.contract.method', AMORTIZATION_METHODS)} value={d.amortizationMethod} onChange={(e) => set('amortizationMethod', e.target.value)} />
                <Select label={t('planning.contract.calcMethod')} options={opt(t, 'planning.contract.calc', INTEREST_CALC_METHODS)} value={d.interestCalcMethod} onChange={(e) => set('interestCalcMethod', e.target.value)} />
                <Select label={t('planning.contract.dayCount')} options={[{ value: 'actual_365', label: 'actual/365' }, { value: 'actual_360', label: 'actual/360' }]} value={d.dayCountBasis} onChange={(e) => set('dayCountBasis', e.target.value)} />
                <Input label={t('finance.wizard.maturityDate')} type="date" value={d.scheduledMaturityDate} onChange={(e) => set('scheduledMaturityDate', e.target.value)} />
                <Input label={t('planning.contract.periodicFee')} inputMode="decimal" value={d.periodicFee} onChange={(e) => set('periodicFee', e.target.value)} />
                {d.amortizationMethod === 'balloon' && (
                  <Input label={t('planning.contract.balloon')} inputMode="decimal" value={d.balloonAmount} onChange={(e) => set('balloonAmount', e.target.value)} />
                )}
                <Input label={t('planning.contract.interestOnly')} inputMode="numeric" value={d.interestOnlyInstallments} onChange={(e) => set('interestOnlyInstallments', e.target.value)} />
                <Select label={t('planning.contract.penaltyType')} options={opt(t, 'planning.contract.penalty', PREPAYMENT_PENALTY_TYPES)} value={d.prepaymentPenaltyType} onChange={(e) => set('prepaymentPenaltyType', e.target.value)} />
                {d.prepaymentPenaltyType !== 'none' && (
                  <Input label={t('planning.contract.penaltyValue')} inputMode="decimal" value={d.prepaymentPenaltyValue} onChange={(e) => set('prepaymentPenaltyValue', e.target.value)} />
                )}
              </>
            )}
          </div>
        )}

        {STEPS[step] === 'review' && (
          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-ink">{t('finance.wizard.reviewTitle')}</h3>
            {estimate ? (
              <dl className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm">
                <Row label={t('finance.wizard.estimatedPayment')} value={money(estimate.contractualPayment)} />
                <Row label={t('finance.wizard.totalInterest')} value={money(estimate.totalInterest)} />
                <Row label={t('finance.wizard.totalToPay')} value={money(estimate.totalRepaid)} />
                <Row label={t('finance.wizard.payoffDate')} value={estimate.payoffDate ?? '—'} />
                <Row label={t('planning.contract.installments')} value={String(installments)} />
              </dl>
            ) : (
              <Alert tone="warning">{t('planning.contract.needMoreForEstimate')}</Alert>
            )}
            <p className="text-xs text-ink-subtle">{t('planning.contract.assumptionEstimate')}</p>
            <p className="text-xs text-ink-subtle">{t('finance.calc.assumptionNotAdvice')}</p>
          </div>
        )}
      </div>
    </Modal>
  )
}

function termTabClass(active: boolean): string {
  return [
    'min-h-touch flex-1 rounded-md border px-3 text-sm font-medium transition-colors',
    'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
    active ? 'border-primary bg-primary-soft text-primary' : 'border-border text-ink hover:bg-surface-muted',
  ].join(' ')
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="font-medium text-ink">{value}</dd>
    </div>
  )
}
