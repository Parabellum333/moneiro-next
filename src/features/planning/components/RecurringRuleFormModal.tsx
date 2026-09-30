import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Input, Modal, Select } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { isPositiveAmount, normalizeAmountInput, positiveAmountSchema } from '@/features/finance/money'
import { categoryLabel } from '@/features/finance/model'
import type { AccountView, CategoryView } from '@/features/finance/model'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { FREQUENCIES } from '../model'
import type { Frequency, RecurringKind, RecurringRuleView } from '../model'
import { useCreateRule, useRecurringRules, useUpdateRule } from '../usePlanning'
import { PlanLimitDialog } from '@/features/billing/components/PlanLimitDialog'
import { usePlanLimitGate } from '@/features/billing/usePlanLimitGate'

const schema = z.object({
  amount: positiveAmountSchema,
  accountId: z.string().min(1, 'money:validation.accountRequired'),
  categoryId: z.string(),
  toAccountId: z.string(),
  toAmount: z.string(),
  merchant: z.string().trim().max(120),
  description: z.string().trim().max(500),
  frequency: z.enum(FREQUENCIES),
  startDate: z.string().min(1),
  endDate: z.string(),
})
type FormValues = z.input<typeof schema>

interface Props {
  open: boolean
  onClose: () => void
  accounts: AccountView[]
  categories: CategoryView[]
  rule?: RecurringRuleView | null
  /**
   * Track C, CI-A2 — prefill for a NEW rule (a detected subscription). Ignored
   * when `rule` is set; the user still reviews and saves through this form.
   */
  draft?: RecurringRuleDraft | null
}

export interface RecurringRuleDraft {
  amount: string
  accountId: string
  categoryId: string | null
  merchant: string
  frequency: Frequency
  startDate: string
}

export function RecurringRuleFormModal({ open, onClose, accounts, categories, rule, draft }: Props) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money', 'planning'])
  const createRule = useCreateRule()
  const updateRule = useUpdateRule()
  const rules = useRecurringRules()
  const planLimitGate = usePlanLimitGate()
  const [kind, setKind] = useState<RecurringKind>(rule?.kind ?? 'expense')

  // Premium 1.0 Gate 1d — same rationale as TransactionFormModal: a stable
  // snapshot feeds `values:` (react-hook-form resets the whole form when
  // that object's content changes), and the effect below self-corrects just
  // `startDate`, only for a NEW rule and only while untouched. An existing
  // rule always keeps its own `rule.start_date` — never overwritten.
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
      amount: rule?.amount ?? draft?.amount ?? '',
      accountId: rule?.account_id ?? draft?.accountId ?? accounts[0]?.id ?? '',
      categoryId: rule?.category_id ?? draft?.categoryId ?? '',
      toAccountId: rule?.to_account_id ?? '',
      toAmount: rule?.to_amount ?? '',
      merchant: rule?.merchant ?? draft?.merchant ?? '',
      description: rule?.description ?? '',
      frequency: rule?.frequency ?? draft?.frequency ?? 'monthly',
      startDate: rule?.start_date ?? draft?.startDate ?? initialToday,
      endDate: rule?.end_date ?? '',
    },
  })

  useEffect(() => {
    if (rule || draft) return
    if (dirtyFields.startDate) return
    setValue('startDate', today, { shouldDirty: false })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today, rule, draft])

  const accountOptions = accounts.map((a) => ({ value: a.id, label: `${a.name} · ${a.currency}` }))
  const categoryOptions = useMemo(
    () => [
      { value: '', label: t('money:txn.noCategory') },
      ...categories
        .filter((c) => c.kind === kind && !c.is_archived)
        .map((c) => ({ value: c.id, label: categoryLabel(c, (k) => tk(t, k)) })),
    ],
    [categories, kind, t],
  )

  const fromId = watch('accountId')
  const toId = watch('toAccountId')
  const fromAccount = accounts.find((a) => a.id === fromId)
  const toAccount = accounts.find((a) => a.id === toId)
  const crossCurrency = kind === 'transfer' && fromAccount && toAccount && fromAccount.currency !== toAccount.currency

  const disabled = accounts.length === 0 || (kind === 'transfer' && accounts.length < 2)

  const onSubmit = handleSubmit(async (values) => {
    const parsed = schema.parse(values)
    const from = accounts.find((a) => a.id === parsed.accountId)
    if (!from) return
    const to = kind === 'transfer' ? accounts.find((a) => a.id === parsed.toAccountId) : undefined
    if (kind === 'transfer') {
      if (!to || to.id === from.id) {
        setError('toAccountId', { message: 'money:validation.sameAccount' })
        return
      }
    }
    const same = to && from.currency === to.currency
    const toAmount = kind === 'transfer' ? (same ? parsed.amount : normalizeAmountInput(parsed.toAmount)) : null
    if (kind === 'transfer' && !same && !isPositiveAmount(toAmount ?? '')) {
      setError('toAmount', { message: 'money:validation.amountInvalid' })
      return
    }

    const input = {
      kind,
      accountId: from.id,
      categoryId: kind === 'transfer' ? null : parsed.categoryId || null,
      amount: parsed.amount,
      currency: from.currency,
      toAccountId: kind === 'transfer' ? to!.id : null,
      toAmount: kind === 'transfer' ? toAmount : null,
      toCurrency: kind === 'transfer' ? to!.currency : null,
      merchant: parsed.merchant || null,
      description: parsed.description || null,
      frequency: parsed.frequency,
      startDate: parsed.startDate,
      endDate: parsed.endDate || null,
    }
    try {
      if (rule) {
        await updateRule.mutateAsync({ id: rule.id, input })
      } else {
        // Client-side optimization only (6A.3b) — reactivation is gated the
        // same way in RecurringTab; the database trigger (6A.3a) remains the
        // real authority, see the catch block for the server-rejection path.
        const activeCount = (rules.data ?? []).filter((r) => r.status === 'active').length
        if (!planLimitGate.checkActiveCount('recurring_rules', activeCount)) return
        await createRule.mutateAsync(input)
      }
    } catch (e) {
      if (planLimitGate.handleError(e)) return
      // Surfaced by createRule.isError/updateRule.isError below; keep the modal open for a retry.
      return
    }
    reset()
    onClose()
  })

  return (
    <>
    <Modal
      open={open}
      onClose={onClose}
      title={rule ? t('planning:recurring.editRule') : t('planning:recurring.newRule')}
      closeLabel={t('common:close')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('common:cancel')}</Button>
          <Button onClick={onSubmit} loading={isSubmitting} disabled={disabled}>{t('common:save')}</Button>
        </>
      }
    >
      {disabled ? (
        <Alert tone="info">{kind === 'transfer' ? t('money:transfer.needTwo') : t('money:txn.needAccount')}</Alert>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          {(createRule.isError || updateRule.isError) && <Alert tone="danger">{t('common:saveError')}</Alert>}

          <div role="tablist" aria-label={t('planning:recurring.kind')} className="inline-flex gap-1 rounded-lg bg-surface-muted p-1">
            {(['expense', 'income', 'transfer'] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={kind === k}
                onClick={() => setKind(k)}
                className={'min-h-touch flex-1 rounded-md px-3 text-sm font-medium transition-colors ' + (kind === k ? 'bg-surface text-ink shadow-card' : 'text-ink-muted hover:text-ink')}
              >
                {tk(t, `planning:recurring.kind${k[0]!.toUpperCase()}${k.slice(1)}`)}
              </button>
            ))}
          </div>

          <Input label={t('common:amount')} inputMode="decimal" autoFocus
            error={errors.amount ? tk(t, errors.amount.message ?? '') : undefined} {...register('amount')} />
          <Select label={kind === 'transfer' ? t('planning:recurring.fromAccount') : t('common:account')}
            options={accountOptions} error={errors.accountId ? tk(t, errors.accountId.message ?? '') : undefined} {...register('accountId')} />

          {kind === 'transfer' ? (
            <>
              <Select label={t('planning:recurring.toAccount')} options={accountOptions}
                error={errors.toAccountId ? tk(t, errors.toAccountId.message ?? '') : undefined} {...register('toAccountId')} />
              {crossCurrency && (
                <Input label={t('planning:recurring.toAmount')} inputMode="decimal"
                  error={errors.toAmount ? tk(t, errors.toAmount.message ?? '') : undefined} {...register('toAmount')} />
              )}
            </>
          ) : (
            <Select label={t('common:category')} options={categoryOptions} {...register('categoryId')} />
          )}

          <Select label={t('common:frequency.label')}
            options={FREQUENCIES.map((f) => ({ value: f, label: t(`common:frequency.${f}`) }))} {...register('frequency')} />
          <Input label={t('common:startDate')} type="date" {...register('startDate')} />
          <Input label={t('common:endDate')} type="date" {...register('endDate')} />
          {kind !== 'transfer' && <Input label={t('common:merchant')} {...register('merchant')} />}
          <Input label={t('common:description')} {...register('description')} />
        </form>
      )}
    </Modal>
    {planLimitGate.dialogProps && <PlanLimitDialog {...planLimitGate.dialogProps} />}
    </>
  )
}
