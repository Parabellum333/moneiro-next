import { describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Wallet } from 'lucide-react'
import { Alert, BackLink, Button, EmptyState, ErrorState, Input, LinkButton, LoadingState, Modal, PageHeader } from '@/components/ui'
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

  it('EmptyState (with an icon and a primary action, default headingLevel=3)', async () => {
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
    expect(screen.getByRole('heading', { level: 3 })).toBeInTheDocument()
  })

  it('EmptyState (headingLevel=2, directly after a page h1 — Gate 5 MoneyPage fix)', async () => {
    const { container } = render(
      <div>
        <h1>Accounts</h1>
        <EmptyState title="No accounts yet" headingLevel={2} />
      </div>,
    )
    await expectNoA11yViolations(container, 'primitive:EmptyState-h2')
    expect(screen.getByRole('heading', { level: 2, name: 'No accounts yet' })).toBeInTheDocument()
  })

  it('PageHeader (title, description, actions)', async () => {
    const { container } = render(
      <PageHeader
        title="Accounts"
        description="Manage your accounts and balances."
        actions={<Button>Add account</Button>}
      />,
    )
    await expectNoA11yViolations(container, 'primitive:PageHeader')
    expect(screen.getByRole('heading', { level: 1, name: 'Accounts' })).toBeInTheDocument()
  })

  it('BackLink (real navigation, decorative icon)', async () => {
    const { container } = render(
      <MemoryRouter>
        <BackLink to="/app/money">Back to accounts</BackLink>
      </MemoryRouter>,
    )
    await expectNoA11yViolations(container, 'primitive:BackLink')
  })

  it('LinkButton (real navigation, button-styled)', async () => {
    const { container } = render(
      <MemoryRouter>
        <LinkButton to="/app/settings">Open settings</LinkButton>
      </MemoryRouter>,
    )
    await expectNoA11yViolations(container, 'primitive:LinkButton')
  })

  it('ErrorState (retry button + link action)', async () => {
    const { container } = render(
      <MemoryRouter>
        <ErrorState title="Failed to load" onRetry={() => {}} retryLabel="Try again" linkTo="/app/today" linkLabel="Go home">
          Please try again.
        </ErrorState>
      </MemoryRouter>,
    )
    await expectNoA11yViolations(container, 'primitive:ErrorState')
    screen.getByRole('button', { name: 'Try again' })
    screen.getByRole('link', { name: 'Go home' })
  })

  it('LoadingState (status region with a real label)', async () => {
    const { container } = render(<LoadingState label="Loading your accounts" />)
    await expectNoA11yViolations(container, 'primitive:LoadingState')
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
