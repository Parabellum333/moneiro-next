import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Input, Modal } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatMoney, fromMinorUnits, normalizeAmountInput, toMinorUnits } from '@/features/finance/money'
import type { AccountView } from '@/features/finance/model'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { useRecordSavingsInterest } from '../usePlanning'

interface Props {
  open: boolean
  onClose: () => void
  account: AccountView
}

type Mode = 'simple' | 'advanced'

/**
 * Records real interest the bank paid — never a projection. Simple mode takes the
 * net amount; advanced mode splits gross − withholding − fee with a live net.
 * Retry-safe (the service mints a client_request_id); double submit is blocked.
 */
export function RecordInterestModal({ open, onClose, account }: Props) {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'debts', 'savings'])
  const record = useRecordSavingsInterest()
  // Premium 1.0 Gate 1b — defaults to the household's own reporting day.
  const today = useProfileToday()
  const [mode, setMode] = useState<Mode>('simple')
  const [net, setNet] = useState('')
  const [gross, setGross] = useState('')
  const [withholding, setWithholding] = useState('')
  const [fee, setFee] = useState('')
  const [date, setDate] = useState(today)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const submitting = useRef(false)

  const money = (v: string) => formatMoney(v, account.currency, i18n.language)

  // Live net for advanced mode.
  const liveNet = useMemo(() => {
    const g = toMinorUnits(normalizeAmountInput(gross || '0'))
    const w = toMinorUnits(normalizeAmountInput(withholding || '0'))
    const f = toMinorUnits(normalizeAmountInput(fee || '0'))
    return fromMinorUnits(g - w - f)
  }, [gross, withholding, fee])

  const submit = async () => {
    if (submitting.current) return
    setError(null)
    let g: string, w: string, f: string
    if (mode === 'simple') {
      const n = normalizeAmountInput(net || '0')
      if (toMinorUnits(n) <= 0n) return setError('savings:interest.err.amount')
      g = n
      w = '0'
      f = '0'
    } else {
      g = normalizeAmountInput(gross || '0')
      w = normalizeAmountInput(withholding || '0')
      f = normalizeAmountInput(fee || '0')
      if (toMinorUnits(g) <= 0n) return setError('savings:interest.err.grossPositive')
      if (toMinorUnits(g) - toMinorUnits(w) - toMinorUnits(f) < 0n)
        return setError('savings:interest.err.netNegative')
    }
    submitting.current = true
    try {
      await record.mutateAsync({
        savingsAccountId: account.id,
        grossAmount: g,
        withholdingAmount: w,
        feeAmount: f,
        eventDate: date,
        note: note.trim() || null,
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
      title={t('savings:interest.title')}
      closeLabel={t('common:close')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={record.isPending}>{t('common:cancel')}</Button>
          <Button onClick={() => void submit()} loading={record.isPending}>{t('common:save')}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {(error || record.isError) && <Alert tone="danger">{error ? tk(t, error) : t('common:saveError')}</Alert>}
        <div className="flex gap-2">
          <button type="button" onClick={() => setMode('simple')} aria-pressed={mode === 'simple'} className={tabClass(mode === 'simple')}>{t('savings:interest.simple')}</button>
          <button type="button" onClick={() => setMode('advanced')} aria-pressed={mode === 'advanced'} className={tabClass(mode === 'advanced')}>{t('savings:interest.advanced')}</button>
        </div>

        {mode === 'simple' ? (
          <Input label={t('savings:interest.net')} inputMode="decimal" value={net} onChange={(e) => setNet(e.target.value)} />
        ) : (
          <>
            <Input label={t('savings:interest.gross')} inputMode="decimal" value={gross} onChange={(e) => setGross(e.target.value)} />
            <Input label={t('savings:interest.withholding')} inputMode="decimal" value={withholding} onChange={(e) => setWithholding(e.target.value)} />
            <Input label={t('savings:interest.fee')} inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} />
            <div className="flex items-baseline justify-between gap-4 rounded-lg bg-surface-muted p-3 text-sm">
              <span className="text-ink-muted">{t('savings:interest.netFormula')}</span>
              <span className="font-semibold text-ink" data-testid="live-net">{money(liveNet)}</span>
            </div>
          </>
        )}
        <Input label={t('common:dueDate')} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <Input label={t('debts:contract.rateChange.note')} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Modal>
  )
}

function tabClass(active: boolean): string {
  return [
    'min-h-touch flex-1 rounded-md border px-3 text-sm font-medium transition-colors',
    'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
    active ? 'border-primary bg-primary-soft text-primary' : 'border-border text-ink hover:bg-surface-muted',
  ].join(' ')
}
