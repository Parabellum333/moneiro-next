import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Input, Modal, Select } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { normalizeAmountInput, toMinorUnits } from '@/features/finance/money'
import { useAccounts } from '@/features/finance/useFinance'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { useCreateRule } from '../usePlanning'
import type { SavingsGoalView } from '../model'

interface Props {
  open: boolean
  onClose: () => void
  goal: SavingsGoalView
}

const FREQUENCIES = ['weekly', 'biweekly', 'monthly'] as const

/**
 * Creates a recurring contribution plan for a DEDICATED goal: a transfer from a
 * spendable account to the goal's linked account. Payments are never automatic —
 * this only schedules planned occurrences the user confirms through the recurring
 * flow. Optionally counted in safe-to-spend as a future obligation.
 */
export function ContributionPlanModal({ open, onClose, goal }: Props) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'savings'])
  const accounts = useAccounts()
  const create = useCreateRule()
  // Premium 1.0 Gate 1b — defaults to the household's own reporting day, not
  // the browser's; this seeds a real recurring rule whose occurrences feed
  // Safe-to-Spend's plannedContributions.
  const today = useProfileToday()
  const [sourceId, setSourceId] = useState('')
  const [amount, setAmount] = useState('')
  const [frequency, setFrequency] = useState<string>('monthly')
  const [startDate, setStartDate] = useState(today)
  const [includeInSts, setIncludeInSts] = useState('true')
  const [error, setError] = useState<string | null>(null)
  const submitting = useRef(false)

  // A contribution transfers into the linked account, from another spendable,
  // same-currency asset account.
  const sources = (accounts.data ?? []).filter(
    (a) => !a.is_archived && !a.is_liability && a.currency === goal.currency && a.id !== goal.linked_account_id,
  )

  const submit = async () => {
    if (submitting.current) return
    setError(null)
    const amt = normalizeAmountInput(amount)
    if (!sourceId) return setError('savings:goal.err.accountRequired')
    if (toMinorUnits(amt || '0') <= 0n) return setError('savings:goal.err.amountRequired')
    if (!goal.linked_account_id) return setError('savings:contrib.err.notDedicated')
    submitting.current = true
    try {
      await create.mutateAsync({
        kind: 'transfer',
        accountId: sourceId,
        categoryId: null,
        amount: amt,
        currency: goal.currency,
        toAccountId: goal.linked_account_id,
        toAmount: amt,
        toCurrency: goal.currency,
        merchant: null,
        description: goal.title,
        frequency: frequency as 'weekly' | 'biweekly' | 'monthly',
        startDate,
        endDate: null,
        goalId: goal.id,
        includeInSafeToSpend: includeInSts === 'true',
      })
      onClose()
    } catch {
      submitting.current = false
      setError('common:saveError')
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('savings:contrib.title')}
      closeLabel={t('common:close')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={create.isPending}>{t('common:cancel')}</Button>
          <Button onClick={() => void submit()} loading={create.isPending}>{t('common:save')}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Alert tone="danger">{tk(t, error)}</Alert>}
        <Alert tone="info">{t('savings:contrib.explain')}</Alert>
        {sources.length === 0 ? (
          <Alert tone="warning">{t('savings:contrib.noSource')}</Alert>
        ) : (
          <>
            <Select
              label={t('savings:contrib.source')}
              options={[{ value: '', label: t('savings:goal.chooseAccount') }, ...sources.map((a) => ({ value: a.id, label: a.name }))]}
              value={sourceId}
              onChange={(e) => setSourceId(e.target.value)}
            />
            <Input label={t('savings:goal.amount')} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <div className="grid grid-cols-2 gap-3">
              <Select label={t('savings:contrib.frequency')} options={FREQUENCIES.map((f) => ({ value: f, label: tk(t, `common:frequency.${f}`) }))} value={frequency} onChange={(e) => setFrequency(e.target.value)} />
              <Input label={t('savings:contrib.startDate')} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <Select
              label={t('savings:contrib.includeSts')}
              options={[{ value: 'true', label: t('common:yes') }, { value: 'false', label: t('common:no') }]}
              value={includeInSts}
              onChange={(e) => setIncludeInSts(e.target.value)}
            />
          </>
        )}
      </div>
    </Modal>
  )
}
