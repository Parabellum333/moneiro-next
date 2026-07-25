import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Input, Modal, Select } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { normalizeAmountInput } from '@/features/finance/money'
import { RATE_PERIOD_SOURCES } from '../model'
import type { RatePeriodSource } from '../model'

export interface RateChangeSubmit {
  effectiveFrom: string
  annualRate: string
  source: RatePeriodSource
  note: string | null
}

interface Props {
  open: boolean
  onClose: () => void
  /** Contract start; a change cannot take effect before it. */
  contractStartDate: string | null
  /** Existing effective_from dates, to reject a duplicate before the round-trip. */
  existingEffectiveFroms: string[]
  /** Records the period; the caller wires the atomic service. Never records a payment. */
  onSubmit: (input: RateChangeSubmit) => Promise<void>
}

// Non-negative percent with up to 3 integer and 6 fractional digits (matches the
// numeric(9,6) rate column). Rates are validated as strings, never parsed to float.
const RATE_RE = /^\d{1,3}(\.\d{1,6})?$/

/** A duplicate effective_from surfaces as a Postgres unique violation (23505). */
function isDuplicateError(e: unknown): boolean {
  const err = e as { code?: string; message?: string } | null
  const blob = `${err?.code ?? ''} ${err?.message ?? ''}`.toLowerCase()
  return (
    blob.includes('23505') ||
    blob.includes('debt_rate_periods_uk') ||
    blob.includes('duplicate')
  )
}

/**
 * Records a variable-rate change (a new rate period). Estimate-only: it never
 * touches recorded payments — only future projections use the new rate. Uses the
 * shared, fully-scrollable Modal.
 */
export function RateChangeModal({
  open,
  onClose,
  contractStartDate,
  existingEffectiveFroms,
  onSubmit,
}: Props) {
  const { t } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'money', 'debts'])
  const [effectiveFrom, setEffectiveFrom] = useState('')
  const [apr, setApr] = useState('')
  const [source, setSource] = useState<RatePeriodSource>('lender_notice')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submitting = useRef(false)

  const reset = () => {
    setEffectiveFrom('')
    setApr('')
    setSource('lender_notice')
    setNote('')
    setError(null)
    setBusy(false)
    submitting.current = false
  }
  const close = () => {
    reset()
    onClose()
  }

  const submit = async () => {
    if (submitting.current) return
    const rate = normalizeAmountInput(apr)
    if (!RATE_RE.test(rate)) {
      setError('debts:contract.rateChange.errAprInvalid')
      return
    }
    if (effectiveFrom.trim() === '') {
      setError('debts:contract.rateChange.errDateRequired')
      return
    }
    if (contractStartDate && effectiveFrom < contractStartDate) {
      setError('debts:contract.rateChange.errDateBeforeStart')
      return
    }
    if (existingEffectiveFroms.includes(effectiveFrom)) {
      setError('debts:contract.rateChange.errDuplicate')
      return
    }
    setError(null)
    setBusy(true)
    submitting.current = true
    try {
      await onSubmit({ effectiveFrom, annualRate: rate, source, note: note.trim() || null })
      close()
    } catch (e) {
      submitting.current = false
      setBusy(false)
      setError(isDuplicateError(e) ? 'debts:contract.rateChange.errDuplicate' : 'common:saveError')
    }
  }

  const sourceOptions = RATE_PERIOD_SOURCES.map((s) => ({
    value: s,
    label: tk(t, `debts:contract.source_${s}`),
  }))

  return (
    <Modal
      open={open}
      onClose={close}
      title={t('debts:contract.rateChange.title')}
      closeLabel={t('common:close')}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={busy}>
            {t('common:cancel')}
          </Button>
          <Button onClick={() => void submit()} loading={busy}>
            {t('debts:contract.rateChange.add')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Alert tone="danger">{tk(t, error)}</Alert>}
        <Alert tone="info">{t('debts:contract.rateChange.explanation')}</Alert>
        <Input
          label={t('debts:contract.rateChange.effectiveFrom')}
          type="date"
          value={effectiveFrom}
          onChange={(e) => setEffectiveFrom(e.target.value)}
        />
        <Input
          label={t('debts:contract.rateChange.newApr')}
          inputMode="decimal"
          hint={t('money:wizard.aprHint')}
          value={apr}
          onChange={(e) => setApr(e.target.value)}
        />
        <Select
          label={t('debts:contract.rateChange.source')}
          options={sourceOptions}
          value={source}
          onChange={(e) => setSource(e.target.value as RatePeriodSource)}
        />
        <Input
          label={t('debts:contract.rateChange.note')}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
    </Modal>
  )
}
