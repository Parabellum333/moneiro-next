import { describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { Wallet } from 'lucide-react'
import { Alert, Button, EmptyState, Input, Modal } from '@/components/ui'
import { expectNoA11yViolations } from './a11y'

/**
 * Premium 1.0 Gate 4b — jsdom/axe-core structural scans for stable
 * surfaces. These complement, not replace, each component's own behavioral
 * tests (focus trap, keyboard, etc. stay exactly where they already are —
 * Modal.test.tsx, e2e/modal-scroll.spec.ts). Synthetic data only. See
 * docs/ui-quality-guardrails.md for the full policy.
 */

describe('a11y — UI primitives', () => {
  it('Button (primary, with an icon)', async () => {
    const { container } = render(
      <Button leadingIcon={<Wallet aria-hidden="true" />}>Save</Button>,
    )
    await expectNoA11yViolations(container, 'primitive:Button')
  })

  it('Input (labeled, with a hint)', async () => {
    const { container } = render(
      <Input label="Display name" hint="Shown across the app" value="" onChange={() => {}} />,
    )
    await expectNoA11yViolations(container, 'primitive:Input')
  })

  it('Input (with a validation error)', async () => {
    const { container } = render(
      <Input label="Amount" error="Enter a positive amount" value="" onChange={() => {}} />,
    )
    await expectNoA11yViolations(container, 'primitive:Input-error')
  })

  it('Alert (danger tone, with a title)', async () => {
    const { container } = render(
      <Alert tone="danger" title="Something went wrong">
        Please try again.
      </Alert>,
    )
    await expectNoA11yViolations(container, 'primitive:Alert')
  })

  it('EmptyState (with an icon and a primary action)', async () => {
    const { container } = render(
      <EmptyState
        icon={Wallet}
        title="No accounts yet"
        description="Add your first account to get started."
        actions={<Button>Add account</Button>}
      />,
    )
    await expectNoA11yViolations(container, 'primitive:EmptyState')
    // Empty-state CTA must have a real accessible name.
    screen.getByRole('button', { name: 'Add account' })
  })

  it('Modal (title, close button, body, footer)', async () => {
    // Portal.tsx renders into document.body, not the RTL container — mount
    // is deferred one tick (its own useEffect), so wait for the dialog.
    render(
      <Modal
        open
        onClose={() => {}}
        title="Delete account"
        closeLabel="Close"
        footer={<Button variant="danger">Delete</Button>}
      >
        <p>This cannot be undone.</p>
      </Modal>,
    )
    const dialog = await waitFor(() => screen.getByRole('dialog'))
    await expectNoA11yViolations(dialog, 'primitive:Modal')
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    screen.getByRole('button', { name: 'Close' })
    // Focus trap / focus restore stay covered exclusively in
    // e2e/modal-scroll.spec.ts (real browser) — not re-simulated here.
  })
})
