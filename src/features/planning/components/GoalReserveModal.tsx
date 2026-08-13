import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Input, Modal, Select } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { normalizeAmountInput, toMinorUnits } from '@/features/finance/money'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { useReleaseFunds, useReserveFunds } from '../usePlanning'
import type { SavingsGoalView } from '../model'

export type ReserveMode = 'reserve' | 'release'

interface AccountOption {
  value: string
  label: string
  /** For release: the amount currently reserved for this goal on the account. */
  reserved?: string
}

interface Props {
  open: boolean
  onClose: () => void
  goal: SavingsGoalView
  mode: ReserveMode
  accountOptions: AccountOption[]
}

/**
 * Reserves or releases money for a virtual goal. Side-effect free until submit;
 * the atomic RPC enforces the real limits (over-reserve / over-release), and this
 * form pre-checks the release against the known reserved amount. Never moves real
 * money — a reservation is a claim on money that stays in the account.
 */
export function GoalReserveModal({ open, onClose, goal, mode, accountOptions }: Props) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'savings'])
  const reserve = useReserveFunds()
  const release = useReleaseFunds()
  // Premium 1.0 Gate 1b — the reserve/release event is stamped with the
  // household's own reporting day, not the browser's.
  const today = useProfileToday()
  const [accountId, setAccountId] = useState(accountOptions[0]?.value ?? '')
  const [amount, setAmount] = useState('')
  const [error, setError] = useState<string | null>(null)
  const submitting = useRef(false)

  const chosen = accountOptions.find((o) => o.value === accountId) ?? null

  const submit = async () => {
    if (submitting.current) return
    setError(null)
    const amt = normalizeAmountInput(amount)
    if (!accountId) return setError('savings:goal.err.accountRequired')
    if (toMinorUnits(amt || '0') <= 0n) return setError('savings:goal.err.amountRequired')
    if (mode === 'release' && chosen?.reserved && toMinorUnits(amt) > toMinorUnits(chosen.reserved)) {
      return setError('savings:goal.err.releaseTooMuch')
    }
    submitting.current = true
    try {
      const input = { goalId: goal.id, accountId, amount: amt, occurredAt: today, note: null }
      if (mode === 'reserve') await reserve.mutateAsync(input)
      else await release.mutateAsync(input)
      onClose()
    } catch (e) {
      submitting.current = false
      const msg = String((e as { message?: string })?.message ?? '')
      setError(
        msg.includes('exceeds the available balance')
          ? 'savings:goal.err.reserveTooMuch'
          : msg.includes('exceeds the reserved')
            ? 'savings:goal.err.releaseTooMuch'
            : 'common:saveError',
      )
    }
  }

  const pending = reserve.isPending || release.isPending

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mode === 'reserve' ? t('savings:goal.reserveTitle') : t('savings:goal.releaseTitle')}
      closeLabel={t('common:close')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>{t('common:cancel')}</Button>
          <Button onClick={() => void submit()} loading={pending}>
            {mode === 'reserve' ? t('savings:goal.reserveNow') : t('savings:goal.release')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Alert tone="danger">{tk(t, error)}</Alert>}
        <Alert tone="info">{t('savings:goal.reserveExplain')}</Alert>
        {accountOptions.length === 0 ? (
          <Alert tone="warning">{t('savings:goal.noReservableAccount')}</Alert>
        ) : (
          <>
            <Select
              label={t('savings:goal.account')}
              options={accountOptions.map((o) => ({ value: o.value, label: o.label }))}
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
            />
            <Input label={t('savings:goal.amount')} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </>
        )}
      </div>
    </Modal>
  )
}
