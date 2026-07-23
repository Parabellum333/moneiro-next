import { useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Input, Modal, Select, Switch } from '@/components/ui'
import { currencyOptions } from '@/features/onboarding/options'
import { tk } from '@/i18n/tk'
import {
  ACCOUNT_TYPES,
  LIABILITY_TYPES,
  ASSET_TYPES,
  SPENDABLE_TYPES,
  SPENDABLE_DEFAULT_ON,
} from '../model'
import type { AccountType, AccountView } from '../model'
import { normalizeAmountInput } from '../money'
import { useCreateAccount, useUpdateAccount } from '../useFinance'

const schema = z.object({
  name: z.string().trim().min(1, 'finance.validation.nameRequired').max(80),
  type: z.enum(ACCOUNT_TYPES),
  currency: z.string().regex(/^[A-Z]{3}$/),
  initialBalance: z
    .string()
    .transform(normalizeAmountInput)
    .refine(
      (v) => /^-?\d{1,15}(\.\d{1,4})?$/.test(v),
      'finance.validation.amountInvalid',
    ),
  institution: z.string().trim().max(120),
  includeInNetWorth: z.boolean(),
  isLiability: z.boolean(),
  availableForSpending: z.boolean(),
})
type FormValues = z.input<typeof schema>

/** Fixed types dictate liability; "other" uses the chosen value. */
function deriveLiability(type: AccountType, chosen: boolean): boolean {
  if (LIABILITY_TYPES.includes(type)) return true
  if (ASSET_TYPES.includes(type)) return false
  return chosen
}

/** Only eligible asset types may be spendable; the DB also enforces this. */
function deriveSpendable(
  type: AccountType,
  isLiability: boolean,
  chosen: boolean,
): boolean {
  if (isLiability || !SPENDABLE_TYPES.includes(type)) return false
  return chosen
}

interface Props {
  open: boolean
  onClose: () => void
  account?: AccountView | null
  defaultCurrency: string
}

export function AccountFormModal({ open, onClose, account, defaultCurrency }: Props) {
  const { t, i18n } = useTranslation()
  const createAccount = useCreateAccount()
  const updateAccount = useUpdateAccount()
  const currencies = useMemo(() => currencyOptions(i18n.language), [i18n.language])
  const isEdit = Boolean(account)

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    values: {
      name: account?.name ?? '',
      type: (account?.type ?? 'cash') as AccountType,
      currency: account?.currency ?? defaultCurrency,
      initialBalance: account?.initial_balance ?? '0',
      institution: account?.institution ?? '',
      includeInNetWorth: account?.include_in_net_worth ?? true,
      isLiability: account?.is_liability ?? false,
      availableForSpending:
        account?.available_for_spending ??
        SPENDABLE_DEFAULT_ON.includes((account?.type ?? 'cash') as AccountType),
    },
  })

  const currentType = watch('type')
  const spendableEligible = SPENDABLE_TYPES.includes(currentType)

  const typeOptions = ACCOUNT_TYPES.map((tp) => ({
    value: tp,
    label: t(`finance.accountType.${tp}`),
  }))

  const onSubmit = handleSubmit(async (values) => {
    const parsed = schema.parse(values)
    const input = {
      name: parsed.name,
      type: parsed.type,
      currency: parsed.currency,
      initial_balance: parsed.initialBalance,
      institution: parsed.institution ? parsed.institution : null,
      include_in_net_worth: parsed.includeInNetWorth,
      is_liability: deriveLiability(parsed.type, parsed.isLiability),
      available_for_spending: deriveSpendable(
        parsed.type,
        deriveLiability(parsed.type, parsed.isLiability),
        parsed.availableForSpending,
      ),
    }
    if (account) await updateAccount.mutateAsync({ id: account.id, input })
    else await createAccount.mutateAsync(input)
    reset()
    onClose()
  })

  const mutationError = createAccount.isError || updateAccount.isError

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? t('finance.account.editTitle') : t('finance.account.newTitle')}
      closeLabel={t('common.close')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={onSubmit} loading={isSubmitting}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        {mutationError && <Alert tone="danger">{t('settings.saveError')}</Alert>}
        <Input
          label={t('finance.account.name')}
          autoFocus
          error={errors.name ? tk(t, errors.name.message ?? '') : undefined}
          {...register('name')}
        />
        <Select
          label={t('finance.account.type')}
          options={typeOptions}
          {...register('type')}
        />
        <Select
          label={t('finance.account.currency')}
          options={currencies}
          disabled={isEdit}
          hint={isEdit ? t('finance.account.currencyLocked') : undefined}
          {...register('currency')}
        />
        <Input
          label={t('finance.account.initialBalance')}
          inputMode="decimal"
          error={
            errors.initialBalance
              ? tk(t, errors.initialBalance.message ?? '')
              : undefined
          }
          {...register('initialBalance')}
        />
        <Input
          label={t('finance.account.institution')}
          {...register('institution')}
        />
        <Switch
          label={t('finance.account.includeInNetWorth')}
          {...register('includeInNetWorth')}
        />
        {currentType === 'other' && (
          <Switch
            label={t('finance.account.isLiability')}
            {...register('isLiability')}
          />
        )}
        {spendableEligible && (
          <div className="flex flex-col gap-1">
            <Switch
              label={t('finance.account.availableForSpending')}
              {...register('availableForSpending')}
            />
            <p className="text-sm text-ink-subtle">
              {t('finance.account.availableForSpendingHint')}
            </p>
          </div>
        )}
      </form>
    </Modal>
  )
}
