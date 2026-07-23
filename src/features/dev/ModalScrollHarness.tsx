import { useState } from 'react'
import { Modal } from '@/components/ui'

/**
 * Dev-only harness for e2e scroll tests of the shared Modal primitive (the same
 * one DebtPaymentModal and every long form use). Not shipped in production
 * builds — it is only routed under import.meta.env.DEV. It renders a very tall
 * form so the body must scroll and the footer buttons stay reachable.
 */
export function ModalScrollHarness() {
  const [open, setOpen] = useState(false)
  const fields = Array.from({ length: 40 }, (_, i) => i)

  return (
    <div className="p-6">
      <h1 className="mb-4 text-xl font-semibold">Modal scroll harness</h1>
      <button
        type="button"
        data-testid="open-modal"
        onClick={() => setOpen(true)}
        className="min-h-touch rounded-md bg-primary px-4 py-2 text-primary-contrast"
      >
        Open modal
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Scroll test"
        closeLabel="Close"
        footer={
          <>
            <button
              type="button"
              data-testid="cancel"
              onClick={() => setOpen(false)}
              className="min-h-touch rounded-md border border-border px-4 py-2"
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid="save"
              className="min-h-touch rounded-md bg-primary px-4 py-2 text-primary-contrast"
            >
              Save
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {fields.map((i) => (
            <label key={i} className="flex flex-col gap-1">
              <span className="text-sm">Field {i}</span>
              <input
                data-testid={`field-${i}`}
                placeholder={`Field ${i}`}
                className="min-h-touch rounded-md border border-border px-3"
              />
            </label>
          ))}
          <label className="flex flex-col gap-1">
            <span className="text-sm">Last field</span>
            <input
              data-testid="last-field"
              placeholder="Last field"
              className="min-h-touch rounded-md border border-border px-3"
            />
          </label>
        </div>
      </Modal>
    </div>
  )
}
