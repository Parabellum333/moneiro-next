import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Input, Modal, Select, useToast } from '@/components/ui'
import { tk } from '@/i18n/tk'
import {
  FxRateSelector,
  type FxRateChoice,
} from '@/features/fx/components/FxRateSelector'
import { useProfile } from '@/features/profile/useProfile'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { positiveAmountSchema, signedNonZeroAmountSchema } from '../money'
import { categoryLabel } from '../model'
import type { AccountView, CategoryView, TransactionView } from '../model'
import {
  useCreateIncomeExpense,
  useUpdateAdjustment,
  useUpdateIncomeExpense,
} from '../useFinance'
import { errorKeyFor } from '../writeErrors'
import { matchRule } from '../categorizationRules'
import { useCategorizationRules } from '../useCategorizationRules'
import { useCategoryUsage } from '../useCategoryUsage'
import { orderByUsage } from '../categoryUsage'
import { categoryPathLabel, groupByParent } from '../tags'
import { useSaveTransactionTags, useTransactionTags } from '../useTransactionTags'
import { TagInput } from './TagInput'
import { useTravelMode } from '../useTravelMode'

const schema = z.object({
  amount: positiveAmountSchema,
  accountId: z.string().min(1, 'money:validation.accountRequired'),
  categoryId: z.string(),
  merchant: z.string().trim().max(120),
  description: z.string().trim().max(500),
  occurredAt: z.string().min(1),
})
// An adjustment has no income/expense shape: the amount may be negative (it
// corrects a balance up or down), and there is no account/category to pick —
// those two fields stay in the shape only so the same form state/schema can
// be reused; they are never rendered or sent for an adjustment (F-01).
const adjustmentSchema = schema.extend({ amount: signedNonZeroAmountSchema })
type FormValues = z.input<typeof schema>

interface Props {
  open: boolean
  onClose: () => void
  accounts: AccountView[]
  categories: CategoryView[]
  /** Present ⇒ the modal edits that transaction instead of creating one (F-01). */
  txn?: TransactionView | null
}

/**
 * Records a new income/expense, or edits an existing one when `txn` is given.
 *
 * Editing deliberately keeps the CURRENCY fixed: `(account_id, currency)` is a
 * composite foreign key to `accounts`, and a recorded base-conversion rate
 * belongs to one specific currency. The account list is therefore narrowed to
 * accounts in the transaction's own currency, and every derived value
 * (base amount, effective rate) is recomputed by the database.
 */
export function TransactionFormModal({
  open,
  onClose,
  accounts,
  categories,
  txn = null,
}: Props) {
  const { t } = useTranslation([
    'common',
    'navigation',
    'errors',
    'accessibility',
    'money',
  ])
  const { toast } = useToast()
  const createTxn = useCreateIncomeExpense()
  const updateTxn = useUpdateIncomeExpense()
  const updateAdjustmentTxn = useUpdateAdjustment()
  const profile = useProfile()
  const baseCurrency = profile.data?.base_currency ?? null
  const editing = txn != null
  // An adjustment is never created here (only via the reconciliation "add
  // adjustment" flow) — this only ever applies while editing one (F-01).
  const isAdjustment = editing && txn.type === 'adjustment'
  const [kind, setKind] = useState<'income' | 'expense'>(
    txn?.type === 'income' ? 'income' : 'expense',
  )
  const [fxChoice, setFxChoice] = useState<FxRateChoice | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  // Premium 1.0 Gate 1d — the household's own reporting day. Captured once
  // (`initialToday`) for the `values:` object below rather than read live
  // there, because react-hook-form's `values` mode resets the WHOLE form
  // whenever that object's content changes — feeding a live, async-resolving
  // value straight into it would risk wiping out anything else the user had
  // already started typing the moment the profile finishes loading. The
  // effect further down self-corrects just the one field instead, via
  // `setValue`, only while untouched and only when creating.
  const today = useProfileToday()
  const [initialToday] = useState(today)
  // Track C, CI-C7 — travel mode prefills the trip account and tag (create only).
  const { travel } = useTravelMode()
  const travelAccountId =
    !txn && travel?.accountId && accounts.some((a) => a.id === travel.accountId)
      ? travel.accountId
      : null

  const activeSchema = isAdjustment ? adjustmentSchema : schema
  const {
    register,
    handleSubmit,
    watch,
    reset,
    setValue,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm<FormValues>({
    resolver: zodResolver(activeSchema),
    // `values` (not `defaultValues`) so opening the modal on another row
    // re-seeds every field from the real transaction.
    values: {
      amount: txn?.amount ?? '',
      accountId: txn?.account_id ?? travelAccountId ?? accounts[0]?.id ?? '',
      categoryId: txn?.category_id ?? '',
      merchant: txn?.merchant ?? '',
      description: txn?.description ?? '',
      occurredAt: txn?.occurred_at ?? initialToday,
    },
  })

  useEffect(() => {
    if (editing) return
    if (dirtyFields.occurredAt) return
    setValue('occurredAt', today, { shouldDirty: false })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today, editing])

  // Track C, CI-C13 — the household's most-used categories are listed first.
  const usage = useCategoryUsage()
  const categoryOptions = useMemo(
    () => [
      { value: '', label: t('money:txn.noCategory') },
      ...groupByParent(orderByUsage(categories, usage.data))
        // An archived category stays on the transactions that already use it,
        // but is never offered again.
        .filter(
          (c) => c.kind === kind && (!c.is_archived || c.id === txn?.category_id),
        )
        .map((c) => ({
          value: c.id,
          label: categoryPathLabel(c, categories, (x) =>
            categoryLabel(x, (k) => tk(t, k)),
          ),
        })),
    ],
    [categories, usage.data, kind, t, txn?.category_id],
  )

  // In edit mode only same-currency accounts are offered (see the note above).
  const selectableAccounts = editing
    ? accounts.filter((a) => a.currency === txn.currency)
    : accounts
  const accountOptions = selectableAccounts.map((a) => ({
    value: a.id,
    label: `${a.name} · ${a.currency}`,
  }))

  // Track C, CI-C1 — a matching categorization rule prefills the category of a
  // NEW transaction while the user has not picked one. It is a visible
  // suggestion: any manual choice wins and stops further suggestions.
  const rules = useCategorizationRules()
  const merchantValue = watch('merchant')
  const descriptionValue = watch('description')
  const categoryValue = watch('categoryId')
  // The category the last suggestion set; any other non-empty value is the
  // user's own choice and is never overwritten.
  const [suggestion, setSuggestion] = useState<{
    categoryId: string
    pattern: string
  } | null>(null)
  const userChoseCategory =
    categoryValue !== '' && categoryValue !== suggestion?.categoryId
  useEffect(() => {
    if (editing || isAdjustment || userChoseCategory) return
    const eligible = (rules.data ?? []).filter((r) =>
      categories.some(
        (c) => c.id === r.category_id && c.kind === kind && !c.is_archived,
      ),
    )
    const hit = matchRule(eligible, {
      merchant: merchantValue,
      description: descriptionValue,
    })
    if (hit) {
      if (categoryValue !== hit.category_id) setValue('categoryId', hit.category_id)
      setSuggestion({ categoryId: hit.category_id, pattern: hit.pattern })
    } else if (suggestion !== null) {
      if (categoryValue === suggestion.categoryId) setValue('categoryId', '')
      setSuggestion(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    merchantValue,
    descriptionValue,
    kind,
    rules.data,
    editing,
    userChoseCategory,
  ])
  const suggestedBy =
    suggestion !== null && categoryValue === suggestion.categoryId
      ? suggestion.pattern
      : null
  // Track C, CI-C2 — tags. An edit starts from the stored tags; saving
  // writes only the difference, after the transaction itself succeeded.
  const storedTags = useTransactionTags(editing ? [txn.id] : [])
  const saveTags = useSaveTransactionTags()
  const initialTags = editing
    ? (storedTags.data?.get(txn.id) ?? [])
    : travel
      ? [travel.tag]
      : []
  const [tags, setTags] = useState<string[] | null>(null)
  const currentTags = tags ?? initialTags

  const selectedAccountId = watch('accountId')
  const occurredAt = watch('occurredAt')
  const selectedAccount = accounts.find((a) => a.id === selectedAccountId)
  // A foreign-currency transaction needs a base-conversion rate to compute the
  // base_amount; same currency (or unknown base) stays 1:1 in the DB trigger.
  // On edit the stored provenance is kept untouched, so no selector is shown.
  const foreignCurrency =
    !editing &&
    !!selectedAccount &&
    !!baseCurrency &&
    selectedAccount.currency !== baseCurrency

  const onSubmit = handleSubmit(async (values) => {
    setFailure(null)
    const parsed = activeSchema.parse(values)

    try {
      if (isAdjustment) {
        // Amount, date and reason only — type, category, account and currency
        // are never sent, so they cannot move (F-01).
        await updateAdjustmentTxn.mutateAsync({
          id: txn.id,
          input: {
            amount: parsed.amount,
            occurredAt: parsed.occurredAt,
            description: parsed.description || null,
          },
        })
      } else {
        const account = accounts.find((a) => a.id === parsed.accountId)
        if (!account) return

        if (editing) {
          await updateTxn.mutateAsync({
            id: txn.id,
            input: {
              type: kind,
              accountId: account.id,
              amount: parsed.amount,
              categoryId: parsed.categoryId || null,
              merchant: parsed.merchant || null,
              description: parsed.description || null,
              occurredAt: parsed.occurredAt,
            },
          })
          if (tags !== null) {
            await saveTags.mutateAsync({
              transactionId: txn.id,
              before: initialTags,
              after: tags,
            })
          }
        } else {
          // Record WHERE the base-conversion rate came from, when the user chose one.
          const isProvider =
            fxChoice?.origin === 'NBM' ||
            fxChoice?.origin === 'ECB' ||
            fxChoice?.origin === 'FRANKFURTER_BLEND'
          const provenance =
            foreignCurrency && fxChoice
              ? {
                  fxRateId: isProvider ? (fxChoice.fxRateId ?? null) : null,
                  exchangeRate: fxChoice.rate,
                  exchangeRateOrigin: fxChoice.origin,
                  exchangeRateDate:
                    (isProvider ? fxChoice.effectiveDate : undefined) ??
                    parsed.occurredAt,
                  exchangeRateProvider: isProvider
                    ? (fxChoice.provider ?? null)
                    : null,
                }
              : {}

          const newId = await createTxn.mutateAsync({
            type: kind,
            accountId: account.id,
            currency: account.currency,
            amount: parsed.amount,
            categoryId: parsed.categoryId || null,
            merchant: parsed.merchant || null,
            description: parsed.description || null,
            occurredAt: parsed.occurredAt,
            status: 'cleared',
            ...provenance,
          })
          if (newId && currentTags.length > 0) {
            await saveTags.mutateAsync({
              transactionId: newId,
              before: [],
              after: currentTags,
            })
          }
        }
      }
    } catch (e) {
      // The database explains refusals (reconciled, owned by a receipt…).
      setFailure(errorKeyFor(e))
      return
    }
    // Feedback after a successful edit only — a create closes silently, as
    // before (F-05). Fired exactly once, only on this success path.
    if (editing) {
      toast({ message: t('money:txn.saved'), tone: 'positive' })
    }
    reset()
    setFxChoice(null)
    setTags(null)
    onClose()
  })

  const disabled = accounts.length === 0
  const pending =
    isSubmitting ||
    createTxn.isPending ||
    updateTxn.isPending ||
    updateAdjustmentTxn.isPending
  const adjustmentAccount = isAdjustment
    ? accounts.find((a) => a.id === txn.account_id)
    : undefined

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        isAdjustment
          ? t('money:txn.editAdjustment')
          : editing
            ? t('money:txn.editTitle')
            : kind === 'income'
              ? t('money:txn.income')
              : t('money:txn.expense')
      }
      closeLabel={t('common:close')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            {t('common:cancel')}
          </Button>
          <Button
            onClick={onSubmit}
            loading={pending}
            disabled={disabled || pending}
          >
            {t('common:save')}
          </Button>
        </>
      }
    >
      {disabled ? (
        <Alert tone="info">{t('money:txn.needAccount')}</Alert>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          {failure && <Alert tone="danger">{tk(t, failure)}</Alert>}
          {!failure &&
            (createTxn.isError ||
              updateTxn.isError ||
              updateAdjustmentTxn.isError) && (
              <Alert tone="danger">{t('common:saveError')}</Alert>
            )}

          {!isAdjustment && (
            <div
              role="tablist"
              aria-label={t('money:txn.status')}
              className="inline-flex gap-1 rounded-lg bg-surface-muted p-1"
            >
              {(['expense', 'income'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={kind === k}
                  onClick={() => setKind(k)}
                  className={
                    'min-h-touch flex-1 rounded-md px-4 text-sm font-medium transition-colors ' +
                    (kind === k
                      ? 'bg-surface text-ink shadow-card'
                      : 'text-ink-muted hover:text-ink')
                  }
                >
                  {t(`money:txn.${k}`)}
                </button>
              ))}
            </div>
          )}

          <Input
            label={t('money:txn.amount')}
            inputMode="decimal"
            autoFocus
            error={errors.amount ? tk(t, errors.amount.message ?? '') : undefined}
            {...register('amount')}
          />
          {isAdjustment ? (
            // The account (and its currency) never move on an adjustment edit —
            // shown for context only, not as an editable control (F-01).
            <div>
              <p className="text-sm font-medium text-ink">
                {t('money:txn.adjustmentAccountLabel')}
              </p>
              <p className="text-sm text-ink-muted">
                {adjustmentAccount
                  ? `${adjustmentAccount.name} · ${adjustmentAccount.currency}`
                  : txn.currency}
              </p>
            </div>
          ) : (
            <>
              <Select
                label={t('money:txn.account')}
                options={accountOptions}
                error={
                  errors.accountId
                    ? tk(t, errors.accountId.message ?? '')
                    : undefined
                }
                {...register('accountId')}
              />
              {editing && (
                <p className="text-xs text-ink-subtle">
                  {t('money:txn.sameCurrencyOnly', { currency: txn.currency })}
                </p>
              )}
              <Select
                label={t('money:txn.category')}
                options={categoryOptions}
                hint={
                  suggestedBy !== null
                    ? t('money:rules.suggested', { pattern: suggestedBy })
                    : undefined
                }
                {...register('categoryId')}
              />
              <Input label={t('money:txn.merchant')} {...register('merchant')} />
            </>
          )}
          <Input label={t('money:txn.description')} {...register('description')} />
          {!isAdjustment && <TagInput tags={currentTags} onChange={setTags} />}
          <Input
            label={t('money:txn.date')}
            type="date"
            {...register('occurredAt')}
          />
          {foreignCurrency && selectedAccount && baseCurrency && (
            <FxRateSelector
              base={selectedAccount.currency}
              quote={baseCurrency}
              date={occurredAt || today}
              onChange={setFxChoice}
            />
          )}
        </form>
      )}
    </Modal>
  )
}
