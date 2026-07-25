import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Input, Modal, Select } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { FxRateSelector, type FxRateChoice } from '@/features/fx/components/FxRateSelector'
import { useProfile } from '@/features/profile/useProfile'
import { positiveAmountSchema } from '../money'
import { categoryLabel } from '../model'
import type { AccountView, CategoryView } from '../model'
import { useCreateIncomeExpense } from '../useFinance'

const schema = z.object({
  amount: positiveAmountSchema,
  accountId: z.string().min(1, 'money:validation.accountRequired'),
  categoryId: z.string(),
  merchant: z.string().trim().max(120),
  description: z.string().trim().max(500),
  occurredAt: z.string().min(1),
})
type FormValues = z.input<typeof schema>

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

interface Props {
  open: boolean
  onClose: () => void
  accounts: AccountView[]
  categories: CategoryView[]
}

export function TransactionFormModal({ open, onClose, accounts, categories }: Props) {
  const { t } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'money'])
  const createTxn = useCreateIncomeExpense()
  const profile = useProfile()
  const baseCurrency = profile.data?.base_currency ?? null
  const [kind, setKind] = useState<'income' | 'expense'>('expense')
  const [fxChoice, setFxChoice] = useState<FxRateChoice | null>(null)

  const {
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      amount: '',
      accountId: accounts[0]?.id ?? '',
      categoryId: '',
      merchant: '',
      description: '',
      occurredAt: today(),
    },
  })

  const categoryOptions = useMemo(
    () => [
      { value: '', label: t('money:txn.noCategory') },
      ...categories
        .filter((c) => c.kind === kind && !c.is_archived)
        .map((c) => ({ value: c.id, label: categoryLabel(c, (k) => tk(t, k)) })),
    ],
    [categories, kind, t],
  )

  const accountOptions = accounts.map((a) => ({
    value: a.id,
    label: `${a.name} · ${a.currency}`,
  }))

  const selectedAccountId = watch('accountId')
  const occurredAt = watch('occurredAt')
  const selectedAccount = accounts.find((a) => a.id === selectedAccountId)
  // A foreign-currency transaction needs a base-conversion rate to compute the
  // base_amount; same currency (or unknown base) stays 1:1 in the DB trigger.
  const foreignCurrency =
    !!selectedAccount && !!baseCurrency && selectedAccount.currency !== baseCurrency

  const onSubmit = handleSubmit(async (values) => {
    const parsed = schema.parse(values)
    const account = accounts.find((a) => a.id === parsed.accountId)
    if (!account) return

    // Record WHERE the base-conversion rate came from, when the user chose one.
    const isProvider =
      fxChoice?.origin === 'NBM' || fxChoice?.origin === 'ECB' || fxChoice?.origin === 'FRANKFURTER_BLEND'
    const provenance =
      foreignCurrency && fxChoice
        ? {
            fxRateId: isProvider ? (fxChoice.fxRateId ?? null) : null,
            exchangeRate: fxChoice.rate,
            exchangeRateOrigin: fxChoice.origin,
            exchangeRateDate: (isProvider ? fxChoice.effectiveDate : undefined) ?? parsed.occurredAt,
            exchangeRateProvider: isProvider ? (fxChoice.provider ?? null) : null,
          }
        : {}

    await createTxn.mutateAsync({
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
    reset()
    setFxChoice(null)
    onClose()
  })

  const disabled = accounts.length === 0

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={kind === 'income' ? t('money:txn.income') : t('money:txn.expense')}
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
        <Alert tone="info">{t('money:txn.needAccount')}</Alert>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          {createTxn.isError && <Alert tone="danger">{t('common:saveError')}</Alert>}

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

          <Input
            label={t('money:txn.amount')}
            inputMode="decimal"
            autoFocus
            error={errors.amount ? tk(t, errors.amount.message ?? '') : undefined}
            {...register('amount')}
          />
          <Select
            label={t('money:txn.account')}
            options={accountOptions}
            error={errors.accountId ? tk(t, errors.accountId.message ?? '') : undefined}
            {...register('accountId')}
          />
          <Select
            label={t('money:txn.category')}
            options={categoryOptions}
            {...register('categoryId')}
          />
          <Input label={t('money:txn.merchant')} {...register('merchant')} />
          <Input label={t('money:txn.description')} {...register('description')} />
          <Input
            label={t('money:txn.date')}
            type="date"
            {...register('occurredAt')}
          />
          {foreignCurrency && selectedAccount && baseCurrency && (
            <FxRateSelector
              base={selectedAccount.currency}
              quote={baseCurrency}
              date={occurredAt || today()}
              onChange={setFxChoice}
            />
          )}
        </form>
      )}
    </Modal>
  )
}
