import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BookmarkPlus, Delete, X } from 'lucide-react'
import {
  Alert,
  Button,
  IconButton,
  Input,
  Modal,
  SegmentedControl,
  Select,
  useToast,
} from '@/components/ui'
import { tk } from '@/i18n/tk'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { currencyDecimals, formatMoney } from '../money'
import { categoryLabel } from '../model'
import { CategoryIcon } from './CategoryIcon'
import type { AccountView, CategoryView } from '../model'
import { useCreateIncomeExpense } from '../useFinance'
import { errorKeyFor } from '../writeErrors'
import {
  amountToKeypad,
  isReadyAmount,
  orderCategories,
  pressKey,
  readRecent,
  recordRecent,
} from '../quickEntry'
import { useCreateTemplate, useDeleteTemplate, useTemplates } from '../useTemplates'
import { useCategoryUsage } from '../useCategoryUsage'
import { useTravelMode } from '../useTravelMode'
import { useSaveTransactionTags } from '../useTransactionTags'
import { orderByUsage } from '../categoryUsage'
import type { TransactionTemplate } from '../templatesService'
import type { PadKey } from '../quickEntry'

const KEYS: PadKey[] = [
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '.',
  '0',
  'back',
]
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
  // Track C, CI-C13 — most-used categories next, after the ones used last.
  const usage = useCategoryUsage()
  // Track C, CI-C7 — while travelling, quick entries carry the trip tag.
  const { travel } = useTravelMode()
  const saveTags = useSaveTransactionTags()
  // Track C, CI-C6 — templates prefill the keypad; saving stays an explicit tap.
  const templates = useTemplates()
  const createTemplate = useCreateTemplate()
  const deleteTemplate = useDeleteTemplate()
  const [naming, setNaming] = useState<string | null>(null)
  const [managing, setManaging] = useState(false)
  const eligibleAccounts = accounts.filter(
    (a) => !a.is_archived && !a.is_liability && a.currency === baseCurrency,
  )
  const recent = readRecent(householdId)
  const [kind, setKind] = useState<'expense' | 'income'>('expense')
  const [amount, setAmount] = useState('')
  const [accountId, setAccountId] = useState<string>(
    () =>
      eligibleAccounts.find((a) => a.id === recent.accountId)?.id ??
      eligibleAccounts[0]?.id ??
      '',
  )
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  const account =
    eligibleAccounts.find((a) => a.id === accountId) ?? eligibleAccounts[0]
  const decimals = currencyDecimals(baseCurrency)
  const chips = orderCategories(
    orderByUsage(
      categories.filter((c) => c.kind === kind && !c.is_archived),
      usage.data,
    ),
    recent.categoryIds,
  ).slice(0, CATEGORY_CHIPS)
  const label = (c: CategoryView) => categoryLabel(c, (k) => tk(t, k))

  const usableTemplates = (templates.data ?? []).filter((tpl) =>
    eligibleAccounts.some((a) => a.id === tpl.account_id),
  )

  const applyTemplate = (tpl: TransactionTemplate) => {
    setKind(tpl.type)
    setAmount(amountToKeypad(tpl.amount, decimals))
    setCategoryId(tpl.category_id)
    setAccountId(tpl.account_id)
  }

  const saveTemplate = async () => {
    if (
      !account ||
      !isReadyAmount(amount) ||
      naming === null ||
      naming.trim() === ''
    )
      return
    try {
      await createTemplate.mutateAsync({
        name: naming.trim(),
        type: kind,
        amount,
        currency: account.currency,
        accountId: account.id,
        categoryId,
      })
      toast({ message: t('money:templates.saved'), tone: 'positive' })
      setNaming(null)
    } catch (e) {
      setFailure(errorKeyFor(e))
    }
  }

  const reset = () => {
    setAmount('')
    setCategoryId(null)
    setFailure(null)
  }

  const save = async () => {
    if (!account || !isReadyAmount(amount)) return
    setFailure(null)
    try {
      const newId = await create.mutateAsync({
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
      if (travel && newId) {
        await saveTags.mutateAsync({
          transactionId: newId,
          before: [],
          after: [travel.tag],
        })
      }
      if (householdId)
        recordRecent(householdId, { accountId: account.id, categoryId })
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
          <p className="text-sm text-ink-muted">
            {t('money:quick.noAccount', { currency: baseCurrency })}
          </p>
          <Button variant="secondary" onClick={onOpenFullForm}>
            {t('money:quick.fullForm')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {usableTemplates.length > 0 && (
            <section
              className="flex flex-col gap-2"
              aria-labelledby="quick-templates-title"
            >
              <div className="flex items-center justify-between gap-2">
                <h3
                  id="quick-templates-title"
                  className="text-sm font-medium text-ink"
                >
                  {t('money:templates.title')}
                </h3>
                <Button variant="ghost" onClick={() => setManaging((v) => !v)}>
                  {managing
                    ? t('money:templates.done')
                    : t('money:templates.manage')}
                </Button>
              </div>
              <ul className="flex flex-wrap gap-2">
                {usableTemplates.map((tpl) => (
                  <li key={tpl.id} className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => applyTemplate(tpl)}
                      disabled={managing}
                      className="min-h-11 rounded-full border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60"
                    >
                      {tpl.name} ·{' '}
                      {formatMoney(tpl.amount, tpl.currency, i18n.language)}
                    </button>
                    {managing && (
                      <IconButton
                        label={t('money:templates.delete', { name: tpl.name })}
                        icon={<X className="h-4 w-4" aria-hidden="true" />}
                        onClick={() => deleteTemplate.mutate(tpl.id)}
                      />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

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
            {amount === ''
              ? formatMoney('0', baseCurrency, i18n.language)
              : `${amount} ${baseCurrency}`}
          </output>

          <div
            className="grid grid-cols-3 gap-2"
            role="group"
            aria-label={t('money:quick.keypad')}
          >
            {KEYS.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setAmount((v) => pressKey(v, key, decimals))}
                aria-label={
                  key === 'back'
                    ? t('money:quick.backspace')
                    : key === '.'
                      ? t('money:quick.decimal')
                      : key
                }
                disabled={key === '.' && decimals === 0}
                className="flex min-h-12 items-center justify-center rounded-lg bg-surface-muted text-xl font-medium text-ink hover:bg-primary-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-40"
              >
                {key === 'back' ? (
                  <Delete className="h-5 w-5" aria-hidden="true" />
                ) : key === '.' ? (
                  ','
                ) : (
                  key
                )}
              </button>
            ))}
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium text-ink">
              {t('money:txn.category')}
            </legend>
            <div className="flex flex-wrap gap-2">
              {chips.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={categoryId === c.id}
                  onClick={() =>
                    setCategoryId((current) => (current === c.id ? null : c.id))
                  }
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
              options={eligibleAccounts.map((a) => ({
                value: a.id,
                label: a.name,
              }))}
              value={account?.id ?? ''}
              onChange={(e) => setAccountId(e.target.value)}
            />
          )}

          {failure && <Alert tone="danger">{tk(t, failure)}</Alert>}

          {naming !== null ? (
            <div className="flex flex-col gap-2">
              <Input
                label={t('money:templates.name')}
                value={naming}
                maxLength={60}
                onChange={(e) => setNaming(e.target.value)}
              />
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  onClick={() => void saveTemplate()}
                  loading={createTemplate.isPending}
                >
                  {t('money:templates.confirm')}
                </Button>
                <Button variant="ghost" onClick={() => setNaming(null)}>
                  {t('common:cancel')}
                </Button>
              </div>
            </div>
          ) : (
            <Button
              variant="ghost"
              leadingIcon={<BookmarkPlus className="h-5 w-5" aria-hidden="true" />}
              disabled={!isReadyAmount(amount)}
              onClick={() => {
                const chosen = categories.find((c) => c.id === categoryId)
                setNaming(
                  chosen
                    ? label(chosen)
                    : t(
                        kind === 'expense'
                          ? 'money:txn.expense'
                          : 'money:txn.income',
                      ),
                )
              }}
            >
              {t('money:templates.saveAs')}
            </Button>
          )}

          <Button
            size="lg"
            fullWidth
            onClick={() => void save()}
            disabled={!isReadyAmount(amount)}
            loading={create.isPending}
          >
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
