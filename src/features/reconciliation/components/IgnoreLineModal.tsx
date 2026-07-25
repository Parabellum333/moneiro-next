import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Input, Modal } from '@/components/ui'
import { useIgnoreLine } from '../useReconciliation'

interface Props {
  open: boolean
  onClose: () => void
  lineId: string
}

/** Ignores a statement line — a reason is required and kept for the audit trail. */
export function IgnoreLineModal({ open, onClose, lineId }: Props) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const ignore = useIgnoreLine()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    if (reason.trim() === '') {
      setError(t('reconciliation:ignore.reasonRequired'))
      return
    }
    setError(null)
    try {
      await ignore.mutateAsync({ lineId, reason: reason.trim() })
      setReason('')
      onClose()
    } catch {
      setError(t('reconciliation:errors.generic'))
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('reconciliation:ignore.title')}
      closeLabel={t('common:close')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('common:cancel')}</Button>
          <Button variant="danger" onClick={submit} loading={ignore.isPending}>{t('reconciliation:ignore.confirm')}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {error && <Alert tone="danger">{error}</Alert>}
        <Input
          label={t('reconciliation:ignore.reason')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          error={error ?? undefined}
          autoFocus
        />
        <p className="text-xs text-ink-subtle">{t('reconciliation:ignore.hint')}</p>
      </div>
    </Modal>
  )
}
