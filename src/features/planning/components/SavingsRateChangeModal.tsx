import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Input, Modal, Select } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { normalizeAmountInput } from '@/features/finance/money'
import { useAddSavingsRatePeriod } from '../usePlanning'

interface Props {
  open: boolean
  onClose: () => void
  householdId: string
  savingsDetailId: string
  startDate: string | null
  existingEffectiveFroms: string[]
}

const RATE_RE = /^\d{1,3}(\.\d{1,6})?$/
const SOURCES = ['bank_notice', 'contract', 'manual'] as const

function isDuplicate(e: unknown): boolean {
  const blob = `${(e as { code?: string; message?: string })?.code ?? ''} ${(e as { message?: string })?.message ?? ''}`.toLowerCase()
  return blob.includes('23505') || blob.includes('savings_rate_periods_uk') || blob.includes('duplicate')
}

/** Records a savings variable-rate change. Only future estimates are recomputed;
 *  recorded interest is never changed. Shown only for a variable-rate product. */
export function SavingsRateChangeModal({ open, onClose, householdId, savingsDetailId, startDate, existingEffectiveFroms }: Props) {
  const { t } = useTranslation()
  const add = useAddSavingsRatePeriod()
  const [effectiveFrom, setEffectiveFrom] = useState('')
  const [rate, setRate] = useState('')
  const [source, setSource] = useState<string>('bank_notice')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const submitting = useRef(false)

  const submit = async () => {
    if (submitting.current) return
    setError(null)
    const r = normalizeAmountInput(rate)
    if (!RATE_RE.test(r)) return setError('planning.contract.rateChange.errAprInvalid')
    if (effectiveFrom.trim() === '') return setError('planning.contract.rateChange.errDateRequired')
    if (startDate && effectiveFrom < startDate) return setError('planning.contract.rateChange.errDateBeforeStart')
    if (existingEffectiveFroms.includes(effectiveFrom)) return setError('planning.contract.rateChange.errDuplicate')
    submitting.current = true
    try {
      await add.mutateAsync({
        householdId,
        savingsDetailId,
        effectiveFrom,
        annualRate: r,
        source,
        note: note.trim() || null,
      })
      onClose()
    } catch (e) {
      submitting.current = false
      setError(isDuplicate(e) ? 'planning.contract.rateChange.errDuplicate' : 'settings.saveError')
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('planning.contract.rateChange.title')}
      closeLabel={t('common.close')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={add.isPending}>{t('common.cancel')}</Button>
          <Button onClick={() => void submit()} loading={add.isPending}>{t('planning.contract.rateChange.add')}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Alert tone="danger">{tk(t, error)}</Alert>}
        <Alert tone="info">{t('planning.contract.rateChange.explanation')}</Alert>
        <Input label={t('planning.contract.rateChange.effectiveFrom')} type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} />
        <Input label={t('planning.contract.rateChange.newApr')} inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
        <Select
          label={t('planning.contract.rateChange.source')}
          options={SOURCES.map((s) => ({ value: s, label: tk(t, `planning.savings.source_${s}`) }))}
          value={source}
          onChange={(e) => setSource(e.target.value)}
        />
        <Input label={t('planning.contract.rateChange.note')} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Modal>
  )
}
