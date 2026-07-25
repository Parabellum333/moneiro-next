import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { AlertTriangle } from 'lucide-react'
import { Alert, Input, Select, Switch } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatMoney } from '../money'
import {
  INTEREST_RATE_TYPES,
  LOAN_PRODUCT_KINDS,
  MIN_PAYMENT_MODES,
  PAYMENT_FREQUENCIES,
} from '@/features/planning/model'
import {
  COMPOUNDING_FREQUENCIES,
  CONTRIBUTION_FREQUENCIES,
  SAVINGS_KINDS,
} from '../model'
import {
  cardUtilization,
  estimateMinPayment,
} from '../cardCalculations'
import {
  estimateExtraPaymentEffect,
  estimateInstallment,
  estimateMaturityDate,
} from '../loanCalculations'
import {
  forecastSavings,
  goalProgress,
  requiredContribution,
} from '../savingsCalculations'
import { totalTermMonths } from './accountDraft'
import type { AccountDraft } from './accountDraft'

export interface FieldsProps {
  draft: AccountDraft
  set: <K extends keyof AccountDraft>(key: K, value: AccountDraft[K]) => void
  advanced: boolean
}

export interface PreviewProps {
  draft: AccountDraft
  currency: string
  language: string
}

function opt(t: TFunction, prefix: string, values: readonly string[]) {
  return values.map((v) => ({ value: v, label: tk(t, `${prefix}.${v}`) }))
}

// ---------------------------------------------------------------------------
// Card
// ---------------------------------------------------------------------------
export function CardTermsFields({ draft, set, advanced }: FieldsProps) {
  const { t } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'money', 'debts'])
  return (
    <div className="flex flex-col gap-4">
      <Input
        label={t('money:wizard.creditLimit')}
        inputMode="decimal"
        hint={t('money:wizard.creditLimitHint')}
        value={draft.creditLimit}
        onChange={(e) => set('creditLimit', e.target.value)}
      />
      <Input
        label={t('debts:debt.apr')}
        inputMode="decimal"
        hint={t('money:wizard.aprHint')}
        value={draft.apr}
        onChange={(e) => set('apr', e.target.value)}
      />
      <Input
        label={t('debts:debt.minPayment')}
        inputMode="decimal"
        hint={t('money:wizard.minPaymentHint')}
        value={draft.minPayment}
        onChange={(e) => set('minPayment', e.target.value)}
      />
      <div className="grid grid-cols-2 gap-3">
        <Input
          label={t('debts:debt.statementDay')}
          inputMode="numeric"
          value={draft.statementDay}
          onChange={(e) => set('statementDay', e.target.value)}
        />
        <Input
          label={t('debts:debt.dueDay')}
          inputMode="numeric"
          value={draft.dueDay}
          onChange={(e) => set('dueDay', e.target.value)}
        />
      </div>

      {advanced && (
        <>
          <Select
            label={t('money:wizard.minPaymentMode')}
            placeholder={t('common:selectPlaceholder')}
            options={opt(t, 'money:wizard.minMode', MIN_PAYMENT_MODES)}
            value={draft.minPaymentMode}
            onChange={(e) => set('minPaymentMode', e.target.value)}
          />
          {(draft.minPaymentMode === 'percent' ||
            draft.minPaymentMode === 'percent_or_floor') && (
            <div className="grid grid-cols-2 gap-3">
              <Input
                label={t('money:wizard.minPaymentPercent')}
                inputMode="decimal"
                value={draft.minPaymentPercent}
                onChange={(e) => set('minPaymentPercent', e.target.value)}
              />
              {draft.minPaymentMode === 'percent_or_floor' && (
                <Input
                  label={t('money:wizard.minPaymentFloor')}
                  inputMode="decimal"
                  value={draft.minPaymentFloor}
                  onChange={(e) => set('minPaymentFloor', e.target.value)}
                />
              )}
            </div>
          )}
          <Input
            label={t('money:wizard.annualFee')}
            inputMode="decimal"
            value={draft.annualFee}
            onChange={(e) => set('annualFee', e.target.value)}
          />
          <Input
            label={t('money:wizard.gracePeriodDays')}
            inputMode="numeric"
            value={draft.gracePeriodDays}
            onChange={(e) => set('gracePeriodDays', e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label={t('money:wizard.promoApr')}
              inputMode="decimal"
              value={draft.promoApr}
              onChange={(e) => set('promoApr', e.target.value)}
            />
            <Input
              label={t('money:wizard.promoEndDate')}
              type="date"
              value={draft.promoEndDate}
              onChange={(e) => set('promoEndDate', e.target.value)}
            />
          </div>
          <Input
            label={t('debts:debt.creditor')}
            value={draft.creditor}
            onChange={(e) => set('creditor', e.target.value)}
          />
          <Input
            label={t('money:wizard.openDate')}
            type="date"
            value={draft.startDate}
            onChange={(e) => set('startDate', e.target.value)}
          />
        </>
      )}
    </div>
  )
}

export function CardCalcPreview({ draft, currency, language }: PreviewProps) {
  const { t } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'money', 'debts'])
  const util = useMemo(
    () => cardUtilization({ owed: draft.currentBalance || '0', limit: draft.creditLimit || null }),
    [draft.currentBalance, draft.creditLimit],
  )
  const minEst = useMemo(
    () =>
      estimateMinPayment({
        owed: draft.currentBalance || '0',
        mode: (draft.minPaymentMode || null) as never,
        fixed: draft.minPayment || null,
        percent: draft.minPaymentPercent || null,
        floor: draft.minPaymentFloor || null,
      }),
    [draft.currentBalance, draft.minPaymentMode, draft.minPayment, draft.minPaymentPercent, draft.minPaymentFloor],
  )
  const money = (v: string) => formatMoney(v, currency, language)

  return (
    <div className="flex flex-col gap-1 rounded-lg bg-surface-muted p-3 text-sm">
      <span className="font-semibold text-ink">{t('money:wizard.cardSummary')}</span>
      <Row label={t('money:wizard.creditUsed')} value={money(util.used)} />
      {util.percent !== null && (
        <>
          <Row label={t('money:wizard.creditAvailable')} value={money(util.available)} />
          <Row label={t('money:wizard.utilization')} value={`${util.percent}%`} />
        </>
      )}
      <Row label={t('money:wizard.minPaymentEstimate')} value={money(minEst)} />
      {util.overLimit && (
        <Alert tone="warning" className="mt-1">
          {t('money:wizard.overLimitWarning')}
        </Alert>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Loan
// ---------------------------------------------------------------------------
export function LoanTermsFields({ draft, set, advanced }: FieldsProps) {
  const { t } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'money', 'debts'])
  return (
    <div className="flex flex-col gap-4">
      {draft.type === 'loan' && (
        <Select
          label={t('money:wizard.loanKind')}
          placeholder={t('common:selectPlaceholder')}
          options={opt(t, 'money:wizard.loanProduct', LOAN_PRODUCT_KINDS)}
          value={draft.productKind}
          onChange={(e) => set('productKind', e.target.value)}
        />
      )}
      <Input
        label={t('money:wizard.initialPrincipal')}
        inputMode="decimal"
        hint={t('money:wizard.initialPrincipalHint')}
        value={draft.initialPrincipal}
        onChange={(e) => set('initialPrincipal', e.target.value)}
      />
      <Input
        label={t('debts:debt.apr')}
        inputMode="decimal"
        hint={t('money:wizard.aprHint')}
        value={draft.apr}
        onChange={(e) => set('apr', e.target.value)}
      />
      <div className="grid grid-cols-2 gap-3">
        <Input
          label={t('money:wizard.termYears')}
          inputMode="numeric"
          value={draft.termYears}
          onChange={(e) => set('termYears', e.target.value)}
        />
        <Input
          label={t('money:wizard.termMonths')}
          inputMode="numeric"
          value={draft.termMonthsPart}
          onChange={(e) => set('termMonthsPart', e.target.value)}
        />
      </div>
      <Input
        label={t('money:wizard.openDate')}
        type="date"
        value={draft.startDate}
        onChange={(e) => set('startDate', e.target.value)}
      />
      <Input
        label={t('money:wizard.scheduledPayment')}
        inputMode="decimal"
        hint={t('money:wizard.scheduledPaymentHint')}
        value={draft.scheduledPayment}
        onChange={(e) => set('scheduledPayment', e.target.value)}
      />
      <Input
        label={t('money:wizard.nextPaymentDate')}
        type="date"
        value={draft.nextPaymentDate}
        onChange={(e) => set('nextPaymentDate', e.target.value)}
      />

      {advanced && (
        <>
          <Select
            label={t('money:wizard.interestRateType')}
            placeholder={t('common:selectPlaceholder')}
            options={opt(t, 'money:wizard.rateType', INTEREST_RATE_TYPES)}
            value={draft.interestRateType}
            onChange={(e) => set('interestRateType', e.target.value)}
          />
          <Select
            label={t('money:wizard.paymentFrequency')}
            options={opt(t, 'common:frequency', PAYMENT_FREQUENCIES)}
            value={draft.paymentFrequency}
            onChange={(e) => set('paymentFrequency', e.target.value)}
          />
          <Input
            label={t('money:wizard.maturityDate')}
            type="date"
            value={draft.maturityDate}
            onChange={(e) => set('maturityDate', e.target.value)}
          />
          {draft.interestRateType === 'variable' && (
            <Input
              label={t('money:wizard.rateResetDate')}
              type="date"
              value={draft.rateResetDate}
              onChange={(e) => set('rateResetDate', e.target.value)}
            />
          )}
          <Input
            label={t('debts:debt.creditor')}
            value={draft.creditor}
            onChange={(e) => set('creditor', e.target.value)}
          />
          <Switch
            label={t('money:wizard.allowsExtraPayment')}
            checked={draft.allowsExtraPayment}
            onChange={(e) => set('allowsExtraPayment', e.target.checked)}
          />
        </>
      )}
    </div>
  )
}

export function LoanCalcPreview({ draft, currency, language }: PreviewProps) {
  const { t } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'money', 'debts'])
  const [extra, setExtra] = useState('')
  const principal = draft.initialPrincipal || draft.currentBalance || '0'
  const term = totalTermMonths(draft)

  const est = useMemo(
    () => (term ? estimateInstallment({ principal, apr: draft.apr || '0', termMonths: term }) : null),
    [principal, draft.apr, term],
  )
  const maturity = useMemo(
    () => estimateMaturityDate(draft.startDate || null, term),
    [draft.startDate, term],
  )
  const payment = draft.scheduledPayment || est?.payment || '0'
  const effect = useMemo(
    () =>
      extra.trim() === ''
        ? null
        : estimateExtraPaymentEffect({
            owed: draft.currentBalance || '0',
            apr: draft.apr || '0',
            monthlyPayment: payment,
            extra,
          }),
    [extra, draft.currentBalance, draft.apr, payment],
  )
  const money = (v: string) => formatMoney(v, currency, language)
  const date = (iso: string) =>
    new Intl.DateTimeFormat(language === 'ro' ? 'ro-RO' : 'en-US').format(new Date(iso))

  if (!est) {
    return (
      <p className="rounded-lg bg-surface-muted p-3 text-sm text-ink-subtle">
        {t('money:wizard.loanNeedTerm')}
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg bg-surface-muted p-3 text-sm">
      <span className="font-semibold text-ink">{t('money:wizard.loanSummary')}</span>
      <Row label={t('money:wizard.estimatedPayment')} value={money(est.payment)} />
      <Row label={t('money:wizard.totalToPay')} value={money(est.totalPaid)} />
      <Row label={t('money:wizard.totalInterest')} value={money(est.totalInterest)} />
      <Row label={t('money:wizard.numberOfMonths')} value={String(est.months)} />
      {maturity && <Row label={t('money:wizard.payoffDate')} value={date(maturity)} />}

      <div className="mt-1 border-t border-border pt-2">
        <Input
          label={t('money:wizard.extraMonthly')}
          inputMode="decimal"
          value={extra}
          onChange={(e) => setExtra(e.target.value)}
        />
        {effect?.comparable && (
          <div className="mt-2 flex flex-col gap-1">
            <Row label={t('money:wizard.monthsSaved')} value={String(effect.monthsSaved)} />
            <Row label={t('money:wizard.interestSaved')} value={money(effect.interestSaved ?? '0')} />
          </div>
        )}
      </div>

      {est.assumptions.map((a) => (
        <p key={a} className="text-xs text-ink-subtle">
          {tk(t, a)}
        </p>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Savings
// ---------------------------------------------------------------------------
export function SavingsTermsFields({ draft, set, advanced }: FieldsProps) {
  const { t } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'money', 'debts'])
  return (
    <div className="flex flex-col gap-4">
      <Select
        label={t('money:wizard.savingsKind')}
        options={opt(t, 'money:wizard.savings', SAVINGS_KINDS)}
        value={draft.savingsKind}
        onChange={(e) => set('savingsKind', e.target.value)}
      />
      <Input
        label={t('money:wizard.apy')}
        inputMode="decimal"
        hint={t('money:wizard.apyHint')}
        value={draft.apy}
        onChange={(e) => set('apy', e.target.value)}
      />
      <Select
        label={t('money:wizard.compounding')}
        hint={t('money:wizard.compoundingHint')}
        options={opt(t, 'money:wizard.compound', COMPOUNDING_FREQUENCIES)}
        value={draft.compounding}
        onChange={(e) => set('compounding', e.target.value)}
      />
      <Input
        label={t('money:wizard.openDate')}
        type="date"
        value={draft.startDate}
        onChange={(e) => set('startDate', e.target.value)}
      />
      {draft.savingsKind === 'term_deposit' && (
        <Input
          label={t('money:wizard.maturityDate')}
          type="date"
          value={draft.maturityDate}
          onChange={(e) => set('maturityDate', e.target.value)}
        />
      )}

      {advanced && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label={t('money:wizard.goalAmount')}
              inputMode="decimal"
              value={draft.goalAmount}
              onChange={(e) => set('goalAmount', e.target.value)}
            />
            <Input
              label={t('money:wizard.goalDate')}
              type="date"
              value={draft.goalDate}
              onChange={(e) => set('goalDate', e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label={t('money:wizard.plannedContribution')}
              inputMode="decimal"
              value={draft.plannedContribution}
              onChange={(e) => set('plannedContribution', e.target.value)}
            />
            <Select
              label={t('money:wizard.contributionFrequency')}
              options={opt(t, 'common:frequency', CONTRIBUTION_FREQUENCIES)}
              value={draft.contributionFrequency}
              onChange={(e) => set('contributionFrequency', e.target.value)}
            />
          </div>
          <Input
            label={t('money:wizard.noticePeriodDays')}
            inputMode="numeric"
            hint={t('money:wizard.noticePeriodHint')}
            value={draft.noticePeriodDays}
            onChange={(e) => set('noticePeriodDays', e.target.value)}
          />
        </>
      )}
    </div>
  )
}

export function SavingsCalcPreview({ draft, currency, language }: PreviewProps) {
  const { t } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'money', 'debts'])
  // Horizon: months to maturity/goal, else a 12-month default projection.
  const horizon = useMemo(() => {
    const anchor = draft.maturityDate || draft.goalDate
    if (draft.startDate && anchor) {
      const [ys = 0, ms = 1] = draft.startDate.split('-').map(Number)
      const [ye = 0, me = 1] = anchor.split('-').map(Number)
      const m = ye * 12 + (me - 1) - (ys * 12 + (ms - 1))
      return m > 0 ? m : 12
    }
    return 12
  }, [draft.startDate, draft.maturityDate, draft.goalDate])

  const forecast = useMemo(
    () =>
      forecastSavings({
        principal: draft.currentBalance || '0',
        apy: draft.apy || '0',
        compounding: draft.compounding as never,
        months: horizon,
        contribution: draft.plannedContribution || null,
        contributionFrequency: (draft.contributionFrequency || null) as never,
      }),
    [draft.currentBalance, draft.apy, draft.compounding, horizon, draft.plannedContribution, draft.contributionFrequency],
  )
  const progress = useMemo(
    () => goalProgress(draft.currentBalance || '0', draft.goalAmount || null),
    [draft.currentBalance, draft.goalAmount],
  )
  const needed = useMemo(
    () => requiredContribution(draft.currentBalance || '0', draft.goalAmount || null, horizon),
    [draft.currentBalance, draft.goalAmount, horizon],
  )
  const money = (v: string) => formatMoney(v, currency, language)

  return (
    <div className="flex flex-col gap-2 rounded-lg bg-surface-muted p-3 text-sm">
      <span className="font-semibold text-ink">
        {t('money:wizard.savingsForecast', { months: horizon })}
      </span>
      <Row label={t('money:wizard.estimatedBalance')} value={money(forecast.futureBalance)} />
      <Row label={t('money:wizard.estimatedInterest')} value={money(forecast.interest)} />
      {progress && (
        <>
          <div className="mt-1">
            <div className="mb-1 flex justify-between text-xs text-ink-muted">
              <span>{t('money:wizard.goalProgress')}</span>
              <span>{progress.percent}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-border">
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${Math.min(progress.percent, 100)}%` }}
              />
            </div>
          </div>
          {!progress.reached && (
            <Row label={t('money:wizard.neededContribution')} value={money(needed)} />
          )}
        </>
      )}
      {forecast.assumptions.map((a) => (
        <p key={a} className="text-xs text-ink-subtle">
          {tk(t, a)}
        </p>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Checking / cash / investment
// ---------------------------------------------------------------------------
export function CheckingFields({ draft, set }: Pick<FieldsProps, 'draft' | 'set'>) {
  const { t } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'money', 'debts'])
  return (
    <div className="flex flex-col gap-2">
      <Input
        label={t('money:wizard.overdraftLimit')}
        inputMode="decimal"
        hint={t('money:wizard.overdraftHint')}
        value={draft.overdraftLimit}
        onChange={(e) => set('overdraftLimit', e.target.value)}
      />
      <p className="flex items-start gap-2 text-xs text-ink-subtle">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {t('money:wizard.overdraftNotSpendable')}
      </p>
    </div>
  )
}

export function InvestmentNote() {
  const { t } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'money', 'debts'])
  return <Alert tone="info">{t('money:wizard.investmentNote')}</Alert>
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span className="text-ink-muted">{label}</span>
      <span className="font-medium text-ink">{value}</span>
    </div>
  )
}
