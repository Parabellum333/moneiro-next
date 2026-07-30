import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Banknote,
  CreditCard,
  HandCoins,
  Landmark,
  PiggyBank,
  Shapes,
  Smartphone,
  TrendingUp,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Alert, Button, Input, Modal, Select, Switch } from '@/components/ui'
import { currencyOptions } from '@/features/onboarding/options'
import { tk } from '@/i18n/tk'
import { cn } from '@/lib/cn'
import { PlanLimitDialog } from '@/features/billing/components/PlanLimitDialog'
import { usePlanLimitGate } from '@/features/billing/usePlanLimitGate'
import { ACCOUNT_TYPES } from '../model'
import type { AccountType } from '../model'
import {
  useAccounts,
  useCreateAccount,
  useCreateAccountWithDebt,
  useCreateAccountWithSavings,
} from '../useFinance'
import {
  categoryOf,
  debtCreateCore,
  defaultSpendable,
  emptyDraft,
  savingsCreateCore,
  spendableEligible,
  toDebtTerms,
  toPlainAccountInput,
  toSavingsTerms,
  validateDraft,
} from './accountDraft'
import type { AccountDraft } from './accountDraft'
import {
  CardCalcPreview,
  CardTermsFields,
  CheckingFields,
  InvestmentNote,
  LoanCalcPreview,
  LoanTermsFields,
  SavingsCalcPreview,
  SavingsTermsFields,
} from './productForms'

const TYPE_ICONS: Record<AccountType, LucideIcon> = {
  cash: Banknote,
  checking: Landmark,
  savings: PiggyBank,
  card: CreditCard,
  loan: HandCoins,
  investment: TrendingUp,
  ewallet: Smartphone,
  other: Shapes,
}

const STEPS = ['type', 'situation', 'terms', 'review'] as const

interface Props {
  open: boolean
  onClose: () => void
  defaultCurrency: string
}

export function AccountWizard({ open, onClose, defaultCurrency }: Props) {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const currencies = useMemo(() => currencyOptions(i18n.language), [i18n.language])

  const createPlain = useCreateAccount()
  const createDebt = useCreateAccountWithDebt()
  const createSavings = useCreateAccountWithSavings()
  const accounts = useAccounts()
  const planLimitGate = usePlanLimitGate()

  const [step, setStep] = useState(0)
  const [advanced, setAdvanced] = useState(false)
  const [draft, setDraft] = useState<AccountDraft>(() => emptyDraft(defaultCurrency))
  const [error, setError] = useState<string | null>(null)

  const set = <K extends keyof AccountDraft>(key: K, value: AccountDraft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }))

  const reset = () => {
    setDraft(emptyDraft(defaultCurrency))
    setStep(0)
    setAdvanced(false)
    setError(null)
  }
  const close = () => {
    reset()
    onClose()
  }

  const category = categoryOf(draft.type, draft.otherKind)
  const isLiability = category === 'debt'
  const mutating = createPlain.isPending || createDebt.isPending || createSavings.isPending
  const mutationError = createPlain.isError || createDebt.isError || createSavings.isError

  const chooseType = (type: AccountType) => {
    setDraft((d) => ({
      ...d,
      type,
      availableForSpending: spendableEligible({ ...d, type }) ? defaultSpendable(type) : false,
    }))
  }

  const canLeaveStep = (): boolean => {
    if (step === 0) return draft.type !== ''
    if (step === 1) {
      if (draft.name.trim() === '') {
        setError('money:validation.nameRequired')
        return false
      }
    }
    setError(null)
    return true
  }

  const next = () => {
    if (!canLeaveStep()) return
    setStep((s) => Math.min(s + 1, STEPS.length - 1))
  }
  const back = () => {
    setError(null)
    setStep((s) => Math.max(s - 1, 0))
  }

  const save = async () => {
    const err = validateDraft(draft)
    if (err) {
      setError(err)
      return
    }
    setError(null)
    // Client-side optimization only (6A.3b) — an obviously-impossible create
    // opens PlanLimitDialog before ever reaching the server. The database
    // trigger (6A.3a) remains the real authority regardless; see the catch
    // block below for the server-rejection path (stale cache, another tab,
    // real concurrency).
    const activeCount = (accounts.data ?? []).filter((a) => !a.is_archived).length
    if (!planLimitGate.checkActiveCount('accounts', activeCount)) return
    try {
      if (category === 'debt') {
        await createDebt.mutateAsync({ core: debtCreateCore(draft), terms: toDebtTerms(draft) })
      } else if (category === 'savings') {
        await createSavings.mutateAsync({
          core: savingsCreateCore(draft),
          terms: toSavingsTerms(draft),
        })
      } else {
        await createPlain.mutateAsync(toPlainAccountInput(draft))
      }
      close()
    } catch (e) {
      if (planLimitGate.handleError(e)) return
      // Surfaced by mutationError below; keep the wizard open for a retry.
    }
  }

  const balanceLabel = isLiability
    ? t('money:wizard.amountOwed')
    : t('money:account.initialBalance')

  return (
    <>
    <Modal
      open={open}
      onClose={close}
      title={t('money:wizard.title')}
      closeLabel={t('common:close')}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <span className="text-sm text-ink-subtle">
            {t('money:wizard.stepOf', { current: step + 1, total: STEPS.length })}
          </span>
          <div className="flex gap-2">
            {step > 0 && (
              <Button variant="secondary" onClick={back} disabled={mutating}>
                {t('money:wizard.back')}
              </Button>
            )}
            {step < STEPS.length - 1 ? (
              <Button onClick={next} disabled={step === 0 && draft.type === ''}>
                {t('money:wizard.next')}
              </Button>
            ) : (
              <Button onClick={() => void save()} loading={mutating}>
                {t('common:save')}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {(error || mutationError) && (
          <Alert tone="danger">
            {error ? tk(t, error) : t('common:saveError')}
          </Alert>
        )}

        {/* Step 1 — type */}
        {STEPS[step] === 'type' && (
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-sm font-medium text-ink">
              {t('money:wizard.chooseType')}
            </legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {ACCOUNT_TYPES.map((tp) => {
                const Icon = TYPE_ICONS[tp]
                const active = draft.type === tp
                return (
                  <button
                    key={tp}
                    type="button"
                    onClick={() => chooseType(tp)}
                    aria-pressed={active}
                    className={cn(
                      'flex min-h-touch flex-col items-center gap-2 rounded-lg border p-3 text-sm ' +
                        'transition-colors focus-visible:outline focus-visible:outline-2 ' +
                        'focus-visible:outline-offset-2 focus-visible:outline-focus',
                      active
                        ? 'border-primary bg-primary-soft text-primary'
                        : 'border-border text-ink hover:bg-surface-muted',
                    )}
                  >
                    <Icon className="h-6 w-6" aria-hidden="true" />
                    <span className="text-center">{t(`money:accountType.${tp}`)}</span>
                  </button>
                )
              })}
            </div>
            {draft.type === 'other' && (
              <Select
                label={t('money:wizard.otherKind')}
                options={[
                  { value: 'asset', label: t('money:wizard.otherAsset') },
                  { value: 'liability', label: t('money:wizard.otherLiability') },
                ]}
                value={draft.otherKind}
                onChange={(e) => set('otherKind', e.target.value as 'asset' | 'liability')}
              />
            )}
          </fieldset>
        )}

        {/* Step 2 — situation */}
        {STEPS[step] === 'situation' && (
          <div className="flex flex-col gap-4">
            <Input
              label={t('money:account.name')}
              autoFocus
              value={draft.name}
              onChange={(e) => set('name', e.target.value)}
            />
            <Input
              label={t('money:account.institution')}
              value={draft.institution}
              onChange={(e) => set('institution', e.target.value)}
            />
            <Select
              label={t('money:account.currency')}
              options={currencies}
              value={draft.currency}
              onChange={(e) => set('currency', e.target.value)}
            />
            <div className="flex flex-col gap-1">
              <Input
                label={balanceLabel}
                inputMode="decimal"
                value={draft.currentBalance}
                onChange={(e) => set('currentBalance', e.target.value)}
              />
              <p className="text-xs text-ink-subtle">
                {isLiability
                  ? t('money:wizard.amountOwedHint')
                  : t('money:wizard.balanceHint')}
              </p>
            </div>
            <Switch
              label={t('money:account.includeInNetWorth')}
              checked={draft.includeInNetWorth}
              onChange={(e) => set('includeInNetWorth', e.target.checked)}
            />
            {spendableEligible(draft) && (
              <div className="flex flex-col gap-1">
                <Switch
                  label={t('money:account.availableForSpending')}
                  checked={draft.availableForSpending}
                  onChange={(e) => set('availableForSpending', e.target.checked)}
                />
                <p className="text-xs text-ink-subtle">
                  {t('money:account.availableForSpendingHint')}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Step 3 — terms (adaptive) */}
        {STEPS[step] === 'terms' && (
          <div className="flex flex-col gap-4">
            <TermsHeader
              category={category}
              type={draft.type as AccountType}
              advanced={advanced}
              onToggle={() => setAdvanced((v) => !v)}
            />
            {draft.type === 'card' && (
              <>
                <CardTermsFields draft={draft} set={set} advanced={advanced} />
                <CardCalcPreview draft={draft} currency={draft.currency} language={i18n.language} />
              </>
            )}
            {(draft.type === 'loan' || (draft.type === 'other' && isLiability)) && (
              <>
                <LoanTermsFields draft={draft} set={set} advanced={advanced} />
                <LoanCalcPreview draft={draft} currency={draft.currency} language={i18n.language} />
              </>
            )}
            {draft.type === 'savings' && (
              <>
                <SavingsTermsFields draft={draft} set={set} advanced={advanced} />
                <SavingsCalcPreview draft={draft} currency={draft.currency} language={i18n.language} />
              </>
            )}
            {draft.type === 'checking' && <CheckingFields draft={draft} set={set} />}
            {draft.type === 'investment' && <InvestmentNote />}
            {(draft.type === 'cash' ||
              draft.type === 'ewallet' ||
              (draft.type === 'other' && !isLiability)) && (
              <p className="text-sm text-ink-subtle">{t('money:wizard.noExtraTerms')}</p>
            )}
          </div>
        )}

        {/* Step 4 — review */}
        {STEPS[step] === 'review' && (
          <div className="flex flex-col gap-4">
            <h3 className="text-sm font-semibold text-ink">{t('money:wizard.reviewTitle')}</h3>
            <dl className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm">
              <ReviewRow label={t('money:account.name')} value={draft.name} />
              <ReviewRow
                label={t('money:account.type')}
                value={draft.type ? tk(t, `money:accountType.${draft.type}`) : ''}
              />
              <ReviewRow label={t('money:account.currency')} value={draft.currency} />
              <ReviewRow label={balanceLabel} value={`${draft.currentBalance} ${draft.currency}`} />
              {draft.institution && (
                <ReviewRow label={t('money:account.institution')} value={draft.institution} />
              )}
            </dl>
            {category === 'debt' && draft.type === 'card' && (
              <CardCalcPreview draft={draft} currency={draft.currency} language={i18n.language} />
            )}
            {category === 'debt' && draft.type !== 'card' && (
              <LoanCalcPreview draft={draft} currency={draft.currency} language={i18n.language} />
            )}
            {category === 'savings' && (
              <SavingsCalcPreview draft={draft} currency={draft.currency} language={i18n.language} />
            )}
          </div>
        )}
      </div>
    </Modal>
    {planLimitGate.dialogProps && <PlanLimitDialog {...planLimitGate.dialogProps} />}
    </>
  )
}

function TermsHeader({
  category,
  type,
  advanced,
  onToggle,
}: {
  category: string
  type: AccountType
  advanced: boolean
  onToggle: () => void
}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const hasAdvanced = category === 'debt' || category === 'savings'
  return (
    <div className="flex items-center justify-between gap-3">
      <h3 className="text-sm font-semibold text-ink">
        {t('money:wizard.termsTitle', { type: t(`money:accountType.${type}`) })}
      </h3>
      {hasAdvanced && (
        <button
          type="button"
          onClick={onToggle}
          className="min-h-touch text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {advanced ? t('money:wizard.lessDetails') : t('money:wizard.moreDetails')}
        </button>
      )}
    </div>
  )
}

function ReviewRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="font-medium text-ink">{value}</dd>
    </div>
  )
}
