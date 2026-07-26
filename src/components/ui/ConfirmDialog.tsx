import type { ReactNode } from 'react'
import { Alert } from './Alert'
import { Button } from './Button'
import { Modal } from './Modal'

/**
 * A confirmation before a consequential, but reversible-by-record, action —
 * archiving a transaction, a category, a debt or a savings product.
 *
 * It formalises the pattern the planning modules already used inline (see the
 * interest-event archive in SavingsTab), so every archive control in the app
 * asks the same way: a warning explaining the consequence, an explicit cancel,
 * and a single destructive button that shows its pending state and cannot be
 * pressed twice. Modal supplies the dialog role, focus trap, focus restore,
 * Escape handling and the mobile bottom-sheet presentation.
 */
interface ConfirmDialogProps {
  open: boolean
  onClose: () => void
  onConfirm: () => void
  title: string
  /** What will happen, in plain language. */
  body: ReactNode
  confirmLabel: string
  cancelLabel: string
  closeLabel: string
  /** Disables confirmation and shows the spinner while the mutation runs. */
  pending?: boolean
  /** A refusal from the database, already translated. */
  error?: string | null
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  body,
  confirmLabel,
  cancelLabel,
  closeLabel,
  pending = false,
  error = null,
}: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      closeLabel={closeLabel}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            {cancelLabel}
          </Button>
          <Button variant="danger" onClick={onConfirm} loading={pending} disabled={pending}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {error && <Alert tone="danger">{error}</Alert>}
        <Alert tone="warning">{body}</Alert>
      </div>
    </Modal>
  )
}
