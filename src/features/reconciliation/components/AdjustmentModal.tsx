import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Input, Modal } from '@/components/ui'
import { normalizeAmountInput } from '@/features/finance/money'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { useCreateAdjustment } from '../useReconciliation'

interface Props {
  open: boolean
  onClose: () => void
  reconciliationId: string
  /** The current difference, offered as the default adjustment amount. */
  suggestedAmount: string
}

/** Adds an explicit balance adjustment for a reconciliation (reason required). */
export function AdjustmentModal({ open, onClose, reconciliationId, suggestedAmount }: Props) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const create = useCreateAdjustment()
  const today = useProfileToday()
  const [amount, setAmount] = useState(suggestedAmount)
  const [date, setDateState] = useState(today)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  // Premium 1.0 Gate 1d — `dateTouched` tracks user edits within the CURRENT
  // open session only: the reseed-on-reopen effect below clears it every
  // time the modal actually transitions closed→open, same as `amount` and
  // `reason`. While untouched, the second effect keeps `date` following the
  // household day (the loading→loaded self-correction).
  const dateTouched = useRef(false)
  const setDate = (next: string): void => {
    dateTouched.current = true
    setDateState(next)
  }

  // Reseed the form only on an actual closed→open transition, from the CURRENT
  // suggestedAmount. A suggestedAmount change while the modal stays open must not
  // clobber what the user is typing (the `wasOpen` guard skips those re-runs).
  const wasOpen = useRef(open)
  useEffect(() => {
    if (open && !wasOpen.current) {
      setAmount(suggestedAmount)
      setDateState(today)
      dateTouched.current = false
      setReason('')
      setError(null)
    }
    wasOpen.current = open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, suggestedAmount])

  useEffect(() => {
    if (dateTouched.current) return
    setDateState(today)
  }, [today])

  const submit = async () => {
    const value = normalizeAmountInput(amount)
    if (reason.trim() === '') {
      setError(t('reconciliation:adjustment.reasonRequired'))
      return
    }
    setError(null)
    try {
      await create.mutateAsync({ reconciliationId, amount: value, date, reason: reason.trim() })
      onClose()
    } catch {
      setError(t('reconciliation:errors.generic'))
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('reconciliation:adjustment.title')}
      closeLabel={t('common:close')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('common:cancel')}</Button>
          <Button onClick={submit} loading={create.isPending}>{t('reconciliation:adjustment.confirm')}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {error && <Alert tone="danger">{error}</Alert>}
        <Input label={t('reconciliation:adjustment.amount')} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <Input label={t('reconciliation:adjustment.date')} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <Input label={t('reconciliation:adjustment.reason')} value={reason} onChange={(e) => setReason(e.target.value)} error={error ?? undefined} />
        <p className="text-xs text-ink-subtle">{t('reconciliation:adjustment.hint')}</p>
      </div>
    </Modal>
  )
}
