import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Delete } from 'lucide-react'
import { Alert, Button, Modal, SegmentedControl, Select, useToast } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { currencyDecimals, formatMoney } from '../money'
import { categoryLabel } from '../model'
import { CategoryIcon } from './CategoryIcon'
import type { AccountView, CategoryView } from '../model'
import { useCreateIncomeExpense } from '../useFinance'
import { errorKeyFor } from '../writeErrors'
import { isReadyAmount, orderCategories, pressKey, readRecent, recordRecent } from '../quickEntry'
import type { PadKey } from '../quickEntry'

const KEYS: PadKey[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back']
const CATEGORY_CHIPS = 8

export interface QuickEntryModalProps {
  open: boolean
  onClose: () => void
  householdId: string | null | undefined
  baseCurrency: string
  accounts: AccountView[]
  categories: CategoryView[]
  /** Opens the full transaction form (merchant, date, notes, other currencies). */
  onOpenFullForm: () => void
}

/**
 * Track C, CI-C3 — the fastest way to record money: type the amount on the
 * keypad, tap a category, save. It covers base-currency accounts only (a
 * foreign currency needs an exchange rate, which the full form handles),
 * dates the entry today, and remembers the last account and categories.
 */
export function QuickEntryModal({
  open,
  onClose,
  householdId,
  baseCurrency,
  accounts,
  categories,
  onOpenFullForm,
}: QuickEntryModalProps) {
  const { t, i18n } = useTranslation(['common', 'money'])
  const { toast } = useToast()
  const today = useProfileToday()
  const create = useCreateIncomeExpense()
  const eligibleAccounts = accounts.filter((a) => !a.is_archived && !a.is_liability && a.currency === baseCurrency)
  const recent = readRecent(householdId)
  const [kind, setKind] = useState<'expense' | 'income'>('expense')
  const [amount, setAmount] = useState('')
  const [accountId, setAccountId] = useState<string>(
    () => eligibleAccounts.find((a) => a.id === recent.accountId)?.id ?? eligibleAccounts[0]?.id ?? '',
  )
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  const account = eligibleAccounts.find((a) => a.id === accountId) ?? eligibleAccounts[0]
  const decimals = currencyDecimals(baseCurrency)
  const chips = orderCategories(
    categories.filter((c) => c.kind === kind && !c.is_archived),
    recent.categoryIds,
  ).slice(0, CATEGORY_CHIPS)
  const label = (c: CategoryView) => categoryLabel(c, (k) => tk(t, k))

  const reset = () => {
    setAmount('')
    setCategoryId(null)
    setFailure(null)
  }

  const save = async () => {
    if (!account || !isReadyAmount(amount)) return
    setFailure(null)
    try {
      await create.mutateAsync({
        type: kind,
        accountId: account.id,
        currency: account.currency,
        amount,
        categoryId,
        merchant: null,
        description: null,
        occurredAt: today,
        status: 'cleared',
      })
      if (householdId) recordRecent(householdId, { accountId: account.id, categoryId })
      toast({ message: t('money:quick.saved'), tone: 'positive' })
      reset()
      onClose()
    } catch (e) {
      setFailure(errorKeyFor(e))
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        reset()
        onClose()
      }}
      title={t('money:quick.title')}
      closeLabel={t('common:close')}
    >
      {eligibleAccounts.length === 0 ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-ink-muted">{t('money:quick.noAccount', { currency: baseCurrency })}</p>
          <Button variant="secondary" onClick={onOpenFullForm}>
            {t('money:quick.fullForm')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <SegmentedControl
            label={t('money:quick.kind')}
            options={[
              { value: 'expense', label: t('money:txn.expense') },
              { value: 'income', label: t('money:txn.income') },
            ]}
            value={kind}
            onChange={(value) => {
              setKind(value)
              setCategoryId(null)
            }}
          />

          <output
            className="block text-center text-4xl font-semibold tabular-nums text-ink"
            aria-live="polite"
            aria-label={t('money:quick.amount')}
            data-testid="quick-amount"
          >
            {amount === '' ? formatMoney('0', baseCurrency, i18n.language) : `${amount} ${baseCurrency}`}
          </output>

          <div className="grid grid-cols-3 gap-2" role="group" aria-label={t('money:quick.keypad')}>
            {KEYS.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setAmount((v) => pressKey(v, key, decimals))}
                aria-label={key === 'back' ? t('money:quick.backspace') : key === '.' ? t('money:quick.decimal') : key}
                disabled={key === '.' && decimals === 0}
                className="flex min-h-12 items-center justify-center rounded-lg bg-surface-muted text-xl font-medium text-ink hover:bg-primary-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-40"
              >
                {key === 'back' ? <Delete className="h-5 w-5" aria-hidden="true" /> : key === '.' ? ',' : key}
              </button>
            ))}
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium text-ink">{t('money:txn.category')}</legend>
            <div className="flex flex-wrap gap-2">
              {chips.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={categoryId === c.id}
                  onClick={() => setCategoryId((current) => (current === c.id ? null : c.id))}
                  className={[
                    'inline-flex min-h-11 items-center gap-2 rounded-full border ps-1.5 pe-4 text-sm font-medium',
                    'focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
                    categoryId === c.id
                      ? 'border-primary bg-primary text-primary-contrast'
                      : 'border-border bg-surface text-ink hover:bg-surface-muted',
                  ].join(' ')}
                >
                  <CategoryIcon category={c} size="sm" />
                  {label(c)}
                </button>
              ))}
            </div>
          </fieldset>

          {eligibleAccounts.length > 1 && (
            <Select
              label={t('money:txn.account')}
              options={eligibleAccounts.map((a) => ({ value: a.id, label: a.name }))}
              value={account?.id ?? ''}
              onChange={(e) => setAccountId(e.target.value)}
            />
          )}

          {failure && <Alert tone="danger">{tk(t, failure)}</Alert>}

          <Button size="lg" fullWidth onClick={() => void save()} disabled={!isReadyAmount(amount)} loading={create.isPending}>
            {t('money:quick.save')}
          </Button>
          <Button variant="ghost" fullWidth onClick={onOpenFullForm}>
            {t('money:quick.fullForm')}
          </Button>
        </div>
      )}
    </Modal>
  )
}
