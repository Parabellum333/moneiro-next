import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Input, Modal, Select, useToast } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { FxRateSelector, type FxRateChoice } from '@/features/fx/components/FxRateSelector'
import { useDisplayMode } from '@/features/displayMode/useDisplayMode'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { isPositiveAmount, normalizeAmountInput, positiveAmountSchema } from '../money'
import type { AccountView, TransactionView } from '../model'
import { useCreateTransfer, useUpdateTransfer } from '../useFinance'
import { errorKeyFor } from '../writeErrors'

const schema = z
  .object({
    fromAccountId: z.string().min(1, 'money:validation.accountRequired'),
    toAccountId: z.string().min(1, 'money:validation.accountRequired'),
    fromAmount: positiveAmountSchema,
    toAmount: z.string(),
    occurredAt: z.string().min(1),
    description: z.string().trim().max(500),
  })
  .refine((v) => v.fromAccountId !== v.toAccountId, {
    path: ['toAccountId'],
    message: 'money:validation.sameAccount',
  })
type FormValues = z.input<typeof schema>

/** Prefill for the transfer form — used by goal "Add money", savings transfer and
 *  the simulator "use this contribution". Never executes automatically; the user
 *  still confirms. */
export interface TransferInitialValues {
  fromAccountId?: string
  toAccountId?: string
  fromAmount?: string
  occurredAt?: string
  description?: string
}

interface Props {
  open: boolean
  onClose: () => void
  accounts: AccountView[]
  /** Preselect the destination account (e.g. paying a debt). */
  defaultToAccountId?: string
  /** Fuller prefill (source, destination, amount, date). */
  initialValues?: TransferInitialValues
  /** Present ⇒ the modal edits that transfer instead of creating one (F-01). */
  txn?: TransactionView | null
}

/**
 * Records a transfer, or edits one when `txn` is given.
 *
 * A transfer is a SINGLE row holding both legs, so an edit saves both sides in
 * one statement — they can never drift apart. As with income/expense, the two
 * currencies are fixed on edit (the composite FKs tie each account to its
 * currency), so each side is chosen among accounts in its own currency.
 */
export function TransferFormModal({ open, onClose, accounts, defaultToAccountId, initialValues, txn = null }: Props) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const { toast } = useToast()
  // Gate 35 — this modal is the flow container for transfers, so it reads the
  // mode once here instead of threading a boolean through its four callers
  // (TransactionList, AddFlow, GoalDetailPage, SavingsTab). Only the rate
  // SOURCE choice is mode-gated (§ 6 `fx.rateSourceChoice`); the transfer
  // itself, its amounts and its accounts are identical in both modes.
  const displayMode = useDisplayMode()
  const createTransfer = useCreateTransfer()
  const updateTransferMutation = useUpdateTransfer()
  const editing = txn != null
  // A caller-supplied prefill date (e.g. "use this contribution" from the
  // savings simulator) is as deliberate as an existing entity's own date —
  // never silently overridden by the profile-day self-correction below.
  const hasFixedDate = editing || initialValues?.occurredAt != null
  const [failure, setFailure] = useState<string | null>(null)

  const preTo = txn?.to_account_id ?? initialValues?.toAccountId ?? defaultToAccountId ?? accounts[1]?.id ?? ''
  const preFrom = txn?.account_id ?? initialValues?.fromAccountId ?? accounts.find((a) => a.id !== preTo)?.id ?? ''

  // Premium 1.0 Gate 1d — see TransactionFormModal's identical comment: a
  // stable snapshot feeds `values:` (react-hook-form resets the whole form
  // when that object's content changes), and the effect below self-corrects
  // just the one field via `setValue`, only while untouched and only when
  // there is no fixed date to respect.
  const today = useProfileToday()
  const [initialToday] = useState(today)

  const {
    register,
    handleSubmit,
    watch,
    reset,
    setError,
    setValue,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    values: {
      fromAccountId: preFrom,
      toAccountId: preTo,
      fromAmount: txn?.amount ?? initialValues?.fromAmount ?? '',
      toAmount: txn?.to_amount ?? '',
      occurredAt: txn?.occurred_at ?? initialValues?.occurredAt ?? initialToday,
      description: txn?.description ?? initialValues?.description ?? '',
    },
  })

  useEffect(() => {
    if (hasFixedDate) return
    if (dirtyFields.occurredAt) return
    setValue('occurredAt', today, { shouldDirty: false })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today, hasFixedDate])

  const [fxChoice, setFxChoice] = useState<FxRateChoice | null>(null)

  const fromId = watch('fromAccountId')
  const toId = watch('toAccountId')
  const occurredAt = watch('occurredAt')
  const fromAccount = accounts.find((a) => a.id === fromId)
  const toAccount = accounts.find((a) => a.id === toId)
  const crossCurrency =
    fromAccount && toAccount && fromAccount.currency !== toAccount.currency

  const optionsFor = (currency: string | null | undefined) =>
    (currency ? accounts.filter((a) => a.currency === currency) : accounts).map((a) => ({
      value: a.id,
      label: `${a.name} · ${a.currency}`,
    }))
  // On edit each leg keeps its own currency (composite FK account_id+currency).
  const accountOptions = optionsFor(editing ? txn.currency : null)
  const toAccountOptions = optionsFor(editing ? txn.to_currency : null)

  const onSubmit = handleSubmit(async (values) => {
    setFailure(null)
    const parsed = schema.parse(values)
    const from = accounts.find((a) => a.id === parsed.fromAccountId)
    const to = accounts.find((a) => a.id === parsed.toAccountId)
    if (!from || !to) return

    const same = from.currency === to.currency
    const toAmount = same ? parsed.fromAmount : normalizeAmountInput(parsed.toAmount)
    if (!same && !isPositiveAmount(toAmount)) {
      setError('toAmount', { message: 'money:validation.amountInvalid' })
      return
    }

    if (editing) {
      try {
        // One statement, both legs — the destination can never be saved alone.
        await updateTransferMutation.mutateAsync({
          id: txn.id,
          input: {
            fromAccountId: from.id,
            toAccountId: to.id,
            fromAmount: parsed.fromAmount,
            toAmount,
            description: parsed.description || null,
            occurredAt: parsed.occurredAt,
          },
        })
      } catch (e) {
        setFailure(errorKeyFor(e))
        return
      }
      // Feedback after a successful edit only (F-05); fired exactly once, only
      // on this success path — never on failure, never twice.
      toast({ message: t('money:txn.saved'), tone: 'positive' })
      reset()
      onClose()
      return
    }

    // Cross-currency: record WHERE the recorded rate came from (reference snapshot,
    // real bank rate, or manual). A provider origin links the fx_rate snapshot; the
    // actual effective rate (to_amount/from_amount) is still what the user entered.
    const isProvider =
      fxChoice?.origin === 'NBM' || fxChoice?.origin === 'ECB' || fxChoice?.origin === 'FRANKFURTER_BLEND'
    const provenance =
      !same && fxChoice
        ? {
            transferFxRateId: isProvider ? (fxChoice.fxRateId ?? null) : null,
            transferExchangeRateOrigin: fxChoice.origin,
            transferExchangeRateDate:
              (isProvider ? fxChoice.effectiveDate : undefined) ?? parsed.occurredAt,
            transferExchangeRateProvider: isProvider ? (fxChoice.provider ?? null) : null,
          }
        : {}

    await createTransfer.mutateAsync({
      fromAccountId: from.id,
      toAccountId: to.id,
      fromCurrency: from.currency,
      toCurrency: to.currency,
      fromAmount: parsed.fromAmount,
      toAmount,
      description: parsed.description || null,
      occurredAt: parsed.occurredAt,
      status: 'cleared',
      ...provenance,
    })
    reset()
    setFxChoice(null)
    onClose()
  })

  const disabled = accounts.length < 2
  const pending = isSubmitting || createTransfer.isPending || updateTransferMutation.isPending

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? t('money:txn.editTransfer') : t('money:transfer.title')}
      closeLabel={t('common:close')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            {t('common:cancel')}
          </Button>
          <Button onClick={onSubmit} loading={pending} disabled={disabled || pending}>
            {t('common:save')}
          </Button>
        </>
      }
    >
      {disabled ? (
        <Alert tone="info">{t('money:transfer.needTwo')}</Alert>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          {failure && <Alert tone="danger">{tk(t, failure)}</Alert>}
          {!failure && (createTransfer.isError || updateTransferMutation.isError) && (
            <Alert tone="danger">{t('common:saveError')}</Alert>
          )}
          <Select
            label={t('money:transfer.from')}
            options={accountOptions}
            error={
              errors.fromAccountId ? tk(t, errors.fromAccountId.message ?? '') : undefined
            }
            {...register('fromAccountId')}
          />
          <Select
            label={t('money:transfer.to')}
            options={toAccountOptions}
            error={
              errors.toAccountId ? tk(t, errors.toAccountId.message ?? '') : undefined
            }
            {...register('toAccountId')}
          />
          {editing && (
            <p className="text-xs text-ink-subtle">
              {t('money:txn.sameCurrencyOnly', { currency: `${txn.currency} → ${txn.to_currency ?? txn.currency}` })}
            </p>
          )}
          <Input
            label={crossCurrency ? t('money:transfer.fromAmount') : t('money:transfer.amount')}
            inputMode="decimal"
            autoFocus
            error={errors.fromAmount ? tk(t, errors.fromAmount.message ?? '') : undefined}
            {...register('fromAmount')}
          />
          {crossCurrency && (
            <Input
              label={t('money:transfer.toAmount')}
              inputMode="decimal"
              error={errors.toAmount ? tk(t, errors.toAmount.message ?? '') : undefined}
              {...register('toAmount')}
            />
          )}
          {crossCurrency && fromAccount && toAccount && (
            <FxRateSelector
              base={fromAccount.currency}
              quote={toAccount.currency}
              date={occurredAt || today}
              onChange={setFxChoice}
              lockReference={!displayMode.isVisible('fx.rateSourceChoice')}
            />
          )}
          <Input
            label={t('money:txn.date')}
            type="date"
            {...register('occurredAt')}
          />
          <Input
            label={t('money:txn.description')}
            {...register('description')}
          />
        </form>
      )}
    </Modal>
  )
}
