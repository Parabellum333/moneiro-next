import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Input, Modal, Select } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { normalizeAmountInput } from '@/features/finance/money'
import type { AccountView } from '@/features/finance/model'
import { useProfileTodayField } from '@/features/profile/useProfileToday'
import type { ChargeKind } from '../model'
import { useRecordCardCharge } from '../usePlanning'

interface Props {
  open: boolean
  onClose: () => void
  account: AccountView
}

/** Records interest or a fee already applied by the card issuer as an expense on
 *  the card (increases the debt). The value is entered by the user — never
 *  invented. */
export function CardChargeModal({ open, onClose, account }: Props) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money', 'debts'])
  const charge = useRecordCardCharge()
  const [requestId] = useState(() => crypto.randomUUID())
  const [kind, setKind] = useState<ChargeKind>('interest')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useProfileTodayField()
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    const amt = normalizeAmountInput(amount)
    if (!/^\d{1,15}(\.\d{1,4})?$/.test(amt) || !/[1-9]/.test(amt)) {
      setError('money:validation.amountInvalid')
      return
    }
    setError(null)
    try {
      await charge.mutateAsync({
        clientRequestId: requestId,
        cardAccountId: account.id,
        chargeKind: kind,
        amount: amt,
        chargeDate: date,
        notes: notes.trim() || null,
      })
      onClose()
    } catch {
      // Surfaced by charge.isError.
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('debts:debtPay.chargeTitle')}
      closeLabel={t('common:close')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={charge.isPending}>
            {t('common:cancel')}
          </Button>
          <Button onClick={() => void submit()} loading={charge.isPending}>
            {t('debts:debtPay.recordCharge')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {(error || charge.isError) && (
          <Alert tone="danger">{error ? tk(t, error) : t('common:saveError')}</Alert>
        )}
        <Alert tone="info">{t('debts:debtPay.chargeNote')}</Alert>
        <Select
          label={t('debts:debtPay.chargeKind')}
          options={[
            { value: 'interest', label: t('debts:debtPay.kindInterest') },
            { value: 'fee', label: t('debts:debtPay.kindFee') },
          ]}
          value={kind}
          onChange={(e) => setKind(e.target.value as ChargeKind)}
        />
        <Input
          label={t('debts:debtPay.amount')}
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <Input
          label={t('common:dueDate')}
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <Input
          label={t('common:description')}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </div>
    </Modal>
  )
}
