import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Input, Modal, Select } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { FxRateSelector, type FxRateChoice } from '@/features/fx/components/FxRateSelector'
import { isPositiveAmount, normalizeAmountInput, positiveAmountSchema } from '../money'
import type { AccountView } from '../model'
import { useCreateTransfer } from '../useFinance'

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

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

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
}

export function TransferFormModal({ open, onClose, accounts, defaultToAccountId, initialValues }: Props) {
  const { t } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'money'])
  const createTransfer = useCreateTransfer()

  const preTo = initialValues?.toAccountId ?? defaultToAccountId ?? accounts[1]?.id ?? ''
  const preFrom = initialValues?.fromAccountId ?? accounts.find((a) => a.id !== preTo)?.id ?? ''

  const {
    register,
    handleSubmit,
    watch,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    values: {
      fromAccountId: preFrom,
      toAccountId: preTo,
      fromAmount: initialValues?.fromAmount ?? '',
      toAmount: '',
      occurredAt: initialValues?.occurredAt ?? today(),
      description: initialValues?.description ?? '',
    },
  })

  const [fxChoice, setFxChoice] = useState<FxRateChoice | null>(null)

  const fromId = watch('fromAccountId')
  const toId = watch('toAccountId')
  const occurredAt = watch('occurredAt')
  const fromAccount = accounts.find((a) => a.id === fromId)
  const toAccount = accounts.find((a) => a.id === toId)
  const crossCurrency =
    fromAccount && toAccount && fromAccount.currency !== toAccount.currency

  const accountOptions = accounts.map((a) => ({
    value: a.id,
    label: `${a.name} · ${a.currency}`,
  }))

  const onSubmit = handleSubmit(async (values) => {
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

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('money:transfer.title')}
      closeLabel={t('common:close')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button onClick={onSubmit} loading={isSubmitting} disabled={disabled}>
            {t('common:save')}
          </Button>
        </>
      }
    >
      {disabled ? (
        <Alert tone="info">{t('money:transfer.needTwo')}</Alert>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          {createTransfer.isError && (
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
            options={accountOptions}
            error={
              errors.toAccountId ? tk(t, errors.toAccountId.message ?? '') : undefined
            }
            {...register('toAccountId')}
          />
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
              date={occurredAt || today()}
              onChange={setFxChoice}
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
