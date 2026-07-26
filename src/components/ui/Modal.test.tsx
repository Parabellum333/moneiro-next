import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Modal } from './Modal'
import { ConfirmDialog } from './ConfirmDialog'

/**
 * Micro-etapa 5B.2 — the real Modal, rendered through its real Portal (this
 * is exactly what silently broke focus management before the fix: the
 * dialog's actual DOM mount is a separate commit from the one that renders
 * `<Modal open>`, so any test that swaps the Portal for a pass-through stub
 * would miss the bug entirely).
 */
function ModalOpener({
  footer,
  children,
}: {
  footer?: React.ReactNode
  children?: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <button type="button" data-testid="opener" onClick={() => setOpen(true)}>
        Open
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Test dialog" closeLabel="Close" footer={footer}>
        {children}
      </Modal>
    </div>
  )
}

describe('Modal — accessible structure', () => {
  it('exposes role=dialog, aria-modal and an accessible name via aria-labelledby', () => {
    render(<ModalOpener>Body content</ModalOpener>)
    fireEvent.click(screen.getByTestId('opener'))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    const labelledBy = dialog.getAttribute('aria-labelledby')
    expect(labelledBy).toBeTruthy()
    expect(document.getElementById(labelledBy!)).toHaveTextContent('Test dialog')
  })
})

describe('Modal — initial focus (F-01 / 5B.2)', () => {
  it('moves focus into the dialog on open — the close button, when nothing else claims it', () => {
    render(<ModalOpener>Body content</ModalOpener>)
    fireEvent.click(screen.getByTestId('opener'))
    const dialog = screen.getByRole('dialog')
    expect(dialog.contains(document.activeElement)).toBe(true)
    expect(document.activeElement).toHaveAccessibleName('Close')
  })

  it('respects an explicit autoFocus element inside the content over the close button', () => {
    render(
      <ModalOpener>
        <input data-testid="designated" autoFocus />
      </ModalOpener>,
    )
    fireEvent.click(screen.getByTestId('opener'))
    expect(screen.getByTestId('designated')).toHaveFocus()
  })
})

describe('Modal — circular Tab (F-01 / 5B.2)', () => {
  it('Tab from the last control (a footer button) wraps to the first (the close button)', async () => {
    const user = userEvent.setup()
    render(
      <ModalOpener footer={<button data-testid="save">Save</button>}>
        <input data-testid="field" />
      </ModalOpener>,
    )
    fireEvent.click(screen.getByTestId('opener'))
    screen.getByTestId('save').focus()
    await user.tab()
    expect(document.activeElement).toHaveAccessibleName('Close')
  })

  it('Shift+Tab from the close button wraps to the last control', async () => {
    const user = userEvent.setup()
    render(
      <ModalOpener footer={<button data-testid="save">Save</button>}>
        <input data-testid="field" />
      </ModalOpener>,
    )
    fireEvent.click(screen.getByTestId('opener'))
    expect(document.activeElement).toHaveAccessibleName('Close')
    await user.tab({ shift: true })
    expect(screen.getByTestId('save')).toHaveFocus()
  })
})

describe('Modal — closing restores focus, the same way for every method', () => {
  it('closing via the header close button restores focus to the opener', () => {
    render(<ModalOpener>Body content</ModalOpener>)
    const opener = screen.getByTestId('opener')
    // jsdom's fireEvent.click, unlike a real browser, does not itself move
    // focus to the clicked button — focus it explicitly first so
    // "previously focused" is genuinely the opener, exactly as it would be
    // for a real user click.
    opener.focus()
    fireEvent.click(opener)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })

  it('closing via Escape restores focus to the opener', () => {
    render(<ModalOpener>Body content</ModalOpener>)
    const opener = screen.getByTestId('opener')
    opener.focus()
    fireEvent.click(opener)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })

  it('closing via the overlay click restores focus to the opener', () => {
    const { container } = render(<ModalOpener>Body content</ModalOpener>)
    const opener = screen.getByTestId('opener')
    opener.focus()
    fireEvent.click(opener)
    const overlay = container.ownerDocument.querySelector('[aria-hidden="true"].absolute.inset-0')
    expect(overlay).toBeTruthy()
    fireEvent.click(overlay!)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })
})

describe('Modal — a real ConfirmDialog', () => {
  function ConfirmOpener() {
    const [open, setOpen] = useState(false)
    const [confirmed, setConfirmed] = useState(false)
    return (
      <div>
        <button type="button" data-testid="opener" onClick={() => setOpen(true)}>
          Archive this row
        </button>
        <ConfirmDialog
          open={open}
          onClose={() => setOpen(false)}
          onConfirm={() => {
            setConfirmed(true)
            setOpen(false)
          }}
          title="Archive this?"
          body="It stops counting towards balances."
          confirmLabel="Archive"
          cancelLabel="Cancel"
          closeLabel="Close"
        />
        {confirmed && <p data-testid="confirmed">Archived</p>}
      </div>
    )
  }

  it('moves focus in on open, traps Tab between Cancel/Archive, and restores focus on close', async () => {
    const user = userEvent.setup()
    render(<ConfirmOpener />)
    const opener = screen.getByTestId('opener')
    opener.focus()
    fireEvent.click(opener)

    const dialog = screen.getByRole('dialog')
    expect(dialog.contains(document.activeElement)).toBe(true)

    // Cancel / Archive / (header close) are the whole circuit — Tab from the
    // last wraps to the first.
    const archiveButton = screen.getByRole('button', { name: 'Archive' })
    archiveButton.focus()
    await user.tab()
    expect(document.activeElement).toHaveAccessibleName('Close')

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })
})

describe('Modal — listener cleanup', () => {
  it('a closed Modal no longer intercepts Tab (no stale trap)', async () => {
    const user = userEvent.setup()
    render(
      <ModalOpener footer={<button data-testid="save">Save</button>}>
        <input data-testid="field" />
      </ModalOpener>,
    )
    const openerButton = screen.getByTestId('opener')
    openerButton.focus()
    fireEvent.click(openerButton)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    // Tab now moves through the page normally — nothing left listening.
    const opener = screen.getByTestId('opener')
    expect(opener).toHaveFocus()
    await user.tab()
    expect(opener).not.toHaveFocus()
  })

  it('removes its document-level listeners when the Modal unmounts entirely', () => {
    const removeSpy = vi.spyOn(document, 'removeEventListener')
    const { unmount } = render(<ModalOpener>Body content</ModalOpener>)
    fireEvent.click(screen.getByTestId('opener'))
    unmount()
    expect(removeSpy.mock.calls.some((c) => c[0] === 'focusin')).toBe(true)
    expect(removeSpy.mock.calls.some((c) => c[0] === 'keydown')).toBe(true)
    removeSpy.mockRestore()
  })
})
