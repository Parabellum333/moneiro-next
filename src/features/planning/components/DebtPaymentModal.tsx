import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Sparkles } from 'lucide-react'
import { Alert, Button, Input, Modal, Select, Switch } from '@/components/ui'
import { tk } from '@/i18n/tk'
import {
  formatMoney,
  fromMinorUnits,
  normalizeAmountInput,
  sumAmounts,
  toMinorUnits,
} from '@/features/finance/money'
import { daysBetween, estimateInterest } from '@/features/finance/interestEstimate'
import type { AccountView } from '@/features/finance/model'
import type { DebtDetailView } from '../model'
import { useRecordDebtPayment } from '../usePlanning'

export type PaymentIntent = 'scheduled' | 'extra' | 'card'

interface Props {
  open: boolean
  onClose: () => void
  account: AccountView
  debt: DebtDetailView | null
  accounts: AccountView[]
  intent: PaymentIntent
  /** Pre-fills the total (e.g. from the prepayment simulator). */
  prefillTotal?: string
}

/** Owed magnitude (positive) from a signed liability balance. */
function owed(balance: string): string {
  const b = toMinorUnits(balance)
  return b < 0n ? fromMinorUnits(-b) : '0.0000'
}
function sub(a: string, b: string): string {
  return fromMinorUnits(toMinorUnits(a) - toMinorUnits(b))
}
function gt(a: string, b: string): boolean {
  return toMinorUnits(a) > toMinorUnits(b)
}
function isCard(account: AccountView): boolean {
  return account.type === 'card'
}

export function DebtPaymentModal({ open, onClose, account, debt, accounts, intent, prefillTotal }: Props) {
  const { t, i18n } = useTranslation()
  const record = useRecordDebtPayment()
  const cardMode = isCard(account) || intent === 'card'

  const sources = useMemo(
    () =>
      accounts.filter((a) => !a.is_liability && !a.is_archived && a.id !== account.id),
    [accounts, account.id],
  )

  const outstanding = owed(account.balance)
  const [requestId] = useState(() => crypto.randomUUID())
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? '')
  const [total, setTotal] = useState(
    prefillTotal ?? (cardMode ? '' : (debt?.scheduled_payment ?? '')),
  )
  const [principal, setPrincipal] = useState('')
  const [interest, setInterest] = useState('')
  const [fee, setFee] = useState('')
  const [principalDebt, setPrincipalDebt] = useState('')
  const [rate, setRate] = useState('')
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [fulfills, setFulfills] = useState(intent === 'scheduled')
  const [notes, setNotes] = useState('')
  const [advanced, setAdvanced] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const source = sources.find((a) => a.id === sourceId) ?? null
  const crossCurrency = Boolean(source && source.currency !== account.currency)

  // In card mode the whole payment is principal; otherwise principal fills the
  // remainder of the total after interest and fee.
  const effectivePrincipal = cardMode
    ? total || principal
    : advanced
      ? principal
      : sub(sub(total || '0', interest || '0'), fee || '0')
  const components = cardMode
    ? [effectivePrincipal || '0']
    : [effectivePrincipal || '0', interest || '0', fee || '0']
  const componentSum = sumAmounts(components)
  const effectiveTotal = cardMode ? effectivePrincipal || '0' : total || componentSum
  const remaining = sub(effectiveTotal, componentSum)
  const principalDebtValue = crossCurrency ? principalDebt : effectivePrincipal
  const afterDebt = sub(outstanding, principalDebtValue || '0')

  const money = (v: string, cur = account.currency) => formatMoney(v, cur, i18n.language)
  const srcMoney = (v: string) => formatMoney(v, source?.currency ?? account.currency, i18n.language)

  const suggestInterest = () => {
    const from = debt?.last_payment_date ?? debt?.start_date ?? paymentDate
    const est = estimateInterest({
      principal: outstanding,
      apr: debt?.apr ?? '0',
      days: Math.max(0, daysBetween(from, paymentDate)),
      basis: (debt?.interest_basis ?? 'actual_365') as 'actual_365' | 'actual_360',
    })
    setInterest(est.interest)
    setAdvanced(true)
  }

  const insufficientFunds = source ? gt(effectiveTotal || '0', source.balance) : false
  const remainingOpen = !cardMode && toMinorUnits(remaining) !== 0n
  const principalPositive = toMinorUnits(effectivePrincipal || '0') > 0n

  const submit = async () => {
    if (!source) {
      setError('finance.validation.accountRequired')
      return
    }
    if (!principalPositive) {
      setError('planning.debtPay.err.principalRequired')
      return
    }
    if (remainingOpen) {
      setError('planning.debtPay.err.doesNotBalance')
      return
    }
    if (crossCurrency && (rate.trim() === '' || principalDebt.trim() === '')) {
      setError('planning.debtPay.err.rateRequired')
      return
    }
    setError(null)
    const kind = cardMode ? 'card_payment' : fulfills ? 'scheduled' : 'extra'
    try {
      await record.mutateAsync({
        clientRequestId: requestId,
        debtAccountId: account.id,
        sourceAccountId: source.id,
        paymentKind: kind,
        paymentDate,
        totalSourceAmount: normalizeAmountInput(effectiveTotal || '0'),
        principalSourceAmount: normalizeAmountInput(effectivePrincipal || '0'),
        interestSourceAmount: cardMode ? '0' : normalizeAmountInput(interest || '0'),
        feeSourceAmount: cardMode ? '0' : normalizeAmountInput(fee || '0'),
        principalDebtAmount: normalizeAmountInput(principalDebtValue || '0'),
        transferExchangeRate: crossCurrency ? normalizeAmountInput(rate) : null,
        fulfillsScheduledPayment: kind === 'scheduled' ? fulfills : false,
        notes: notes.trim() || null,
      })
      onClose()
    } catch {
      // Surfaced by record.isError.
    }
  }

  const title = cardMode
    ? t('planning.debtPay.payCardTitle')
    : intent === 'scheduled'
      ? t('planning.debtPay.payScheduledTitle')
      : t('planning.debtPay.payExtraTitle')

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      closeLabel={t('common.close')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={record.isPending}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void submit()} loading={record.isPending} disabled={!source}>
            {t('planning.debtPay.confirm')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {(error || record.isError) && (
          <Alert tone="danger">{error ? tk(t, error) : t('settings.saveError')}</Alert>
        )}
        {sources.length === 0 && (
          <Alert tone="warning">{t('planning.debtPay.noSource')}</Alert>
        )}

        <div className="flex items-baseline justify-between rounded-lg bg-surface-muted p-3 text-sm">
          <span className="text-ink-muted">{t('planning.debtPay.debtBefore')}</span>
          <span className="font-semibold text-ink">{money(outstanding)}</span>
        </div>

        <Select
          label={t('planning.debtPay.source')}
          options={sources.map((a) => ({
            value: a.id,
            label: `${a.name} · ${money(a.balance, a.currency)}`,
          }))}
          value={sourceId}
          onChange={(e) => setSourceId(e.target.value)}
          placeholder={t('onboarding.region.selectPlaceholder')}
        />

        {cardMode ? (
          <Input
            label={t('planning.debtPay.total')}
            inputMode="decimal"
            hint={t('planning.debtPay.cardPrincipalHint')}
            value={total}
            onChange={(e) => setTotal(e.target.value)}
          />
        ) : (
          <>
            <Input
              label={t('planning.debtPay.total')}
              inputMode="decimal"
              value={total}
              onChange={(e) => setTotal(e.target.value)}
            />
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-ink">{t('planning.debtPay.split')}</span>
              <button
                type="button"
                onClick={() => setAdvanced((v) => !v)}
                className="min-h-touch text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                {advanced ? t('finance.wizard.lessDetails') : t('finance.wizard.moreDetails')}
              </button>
            </div>

            {advanced ? (
              <Input
                label={t('planning.debtPay.principal')}
                inputMode="decimal"
                value={principal}
                onChange={(e) => setPrincipal(e.target.value)}
              />
            ) : (
              <div className="flex items-baseline justify-between px-1 text-sm">
                <span className="text-ink-muted">{t('planning.debtPay.principal')}</span>
                <span className="font-medium text-ink">{money(effectivePrincipal || '0')}</span>
              </div>
            )}

            <div className="flex flex-col gap-1">
              <div className="flex items-end gap-2">
                <Input
                  label={t('planning.debtPay.interest')}
                  inputMode="decimal"
                  value={interest}
                  onChange={(e) => setInterest(e.target.value)}
                  className="flex-1"
                />
                <Button
                  variant="secondary"
                  leadingIcon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
                  onClick={suggestInterest}
                >
                  {t('planning.debtPay.suggest')}
                </Button>
              </div>
              <p className="text-xs text-ink-subtle">{t('planning.debtPay.interestEstimateNote')}</p>
            </div>

            <Input
              label={t('planning.debtPay.fee')}
              inputMode="decimal"
              value={fee}
              onChange={(e) => setFee(e.target.value)}
            />

            <div className="rounded-lg bg-surface-muted p-3 text-sm">
              <div className="flex items-baseline justify-between">
                <span className="text-ink-muted">{t('planning.debtPay.formula')}</span>
                <span className="text-ink">
                  {money(effectivePrincipal || '0')} + {money(interest || '0')} + {money(fee || '0')}
                </span>
              </div>
              {remainingOpen && (
                <p className="mt-1 text-danger">
                  {t('planning.debtPay.remaining')}: {money(remaining)}
                </p>
              )}
            </div>
          </>
        )}

        {crossCurrency && (
          <div className="flex flex-col gap-3 rounded-lg border border-border p-3">
            <p className="text-sm text-ink-muted">
              {t('planning.debtPay.crossCurrency', {
                from: source?.currency,
                to: account.currency,
              })}
            </p>
            <Input
              label={t('planning.debtPay.exchangeRate')}
              inputMode="decimal"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
            />
            <Input
              label={t('planning.debtPay.principalInDebtCurrency', { currency: account.currency })}
              inputMode="decimal"
              value={principalDebt}
              onChange={(e) => setPrincipalDebt(e.target.value)}
            />
          </div>
        )}

        <Input
          label={t('planning.common.dueDate')}
          type="date"
          value={paymentDate}
          onChange={(e) => setPaymentDate(e.target.value)}
        />

        {!cardMode && debt?.next_payment_date && (
          <Switch
            label={t('planning.debtPay.fulfillsScheduled')}
            checked={fulfills}
            onChange={(e) => setFulfills(e.target.checked)}
          />
        )}

        {advanced && (
          <Input
            label={t('planning.common.description')}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        )}

        <div className="flex items-baseline justify-between rounded-lg bg-surface-muted p-3 text-sm">
          <span className="text-ink-muted">{t('planning.debtPay.debtAfter')}</span>
          <span className="font-semibold text-ink">{money(afterDebt)}</span>
        </div>

        {insufficientFunds && (
          <Alert tone="warning">
            {t('planning.debtPay.insufficientFunds', {
              balance: srcMoney(source?.balance ?? '0'),
            })}
          </Alert>
        )}
      </div>
    </Modal>
  )
}
