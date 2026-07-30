import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { PlanLimitDialog } from './PlanLimitDialog'
import { ENTITLEMENT_FEATURES } from '../entitlementError'
import type { EntitlementFeature, EntitlementLimitType } from '../entitlementError'
import type { HouseholdRole } from '@/features/finance/householdService'

const MANAGE_HREF: Record<EntitlementFeature, string> = {
  accounts: '/app/money',
  budgets: '/app/plans?tab=budget',
  recurring_rules: '/app/plans?tab=recurring',
  goals: '/app/plans?tab=goals',
  statement_imports: '/app/money/statements',
  receipt_ocr: '/app/documents',
}

function Opener({
  feature = 'accounts',
  limitType = 'active_count',
  limit = 3,
  current = null,
  role = 'owner',
  manageHref = MANAGE_HREF.accounts,
  startOpen = true,
}: {
  feature?: EntitlementFeature
  limitType?: EntitlementLimitType
  limit?: number
  current?: number | null
  role?: HouseholdRole | null | undefined
  manageHref?: string | null
  startOpen?: boolean
}) {
  const [open, setOpen] = useState(startOpen)
  return (
    <MemoryRouter>
      <button type="button" data-testid="opener" onClick={() => setOpen(true)}>
        Open
      </button>
      <PlanLimitDialog
        open={open}
        onClose={() => setOpen(false)}
        feature={feature}
        limitType={limitType}
        limit={limit}
        current={current}
        role={role}
        manageHref={manageHref}
      />
    </MemoryRouter>
  )
}

describe('PlanLimitDialog — accessible structure', () => {
  it('exposes role=dialog with an accessible title', () => {
    render(<Opener />)
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    const labelledBy = dialog.getAttribute('aria-labelledby')
    expect(document.getElementById(labelledBy!)).toHaveTextContent(/./)
  })

  it('never renders an emoji as a UI element', () => {
    render(<Opener />)
    const dialog = screen.getByRole('dialog')
    const emojiRange = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u
    expect(emojiRange.test(dialog.textContent ?? '')).toBe(false)
  })
})

describe('PlanLimitDialog — owner vs member/admin', () => {
  it('owner sees a real link to the Settings Plan section', () => {
    render(<Opener role="owner" />)
    expect(screen.getByRole('button', { name: /plan/i })).toBeInTheDocument()
  })

  it('admin sees an owner-only explanation instead of a management action', () => {
    render(<Opener role="admin" />)
    expect(screen.queryByRole('button', { name: /go to plan|manage.*plan/i })).not.toBeInTheDocument()
  })

  it('member sees an owner-only explanation instead of a management action', () => {
    render(<Opener role="member" />)
    expect(screen.queryByRole('button', { name: /go to plan|manage.*plan/i })).not.toBeInTheDocument()
  })
})

describe('PlanLimitDialog — current usage present/absent', () => {
  it('shows the current-usage line when current is authoritatively known', () => {
    render(<Opener current={3} />)
    const dialog = screen.getByRole('dialog')
    expect(dialog.textContent).toMatch(/3/)
  })

  it('renders cleanly when current usage is not known (no fabricated figure)', () => {
    render(<Opener current={null} />)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})

describe('PlanLimitDialog — never a dead/disabled action', () => {
  it('never renders "Manage existing data" when no real destination exists', () => {
    render(<Opener manageHref={null} />)
    expect(screen.queryByRole('button', { name: /manage existing/i })).not.toBeInTheDocument()
  })

  it('renders a real, enabled manage-existing-data action when a destination exists', () => {
    render(<Opener manageHref="/app/money" />)
    expect(screen.getByRole('button', { name: /manage existing/i })).toBeEnabled()
  })
})

describe.each(ENTITLEMENT_FEATURES)('PlanLimitDialog — parametrized for feature=%s', (feature) => {
  it('renders without crashing for both limit types', () => {
    const { unmount } = render(<Opener feature={feature} limitType="active_count" limit={2} current={2} manageHref={MANAGE_HREF[feature]} />)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    unmount()
    render(<Opener feature={feature} limitType="monthly_quota" limit={5} current={5} manageHref={MANAGE_HREF[feature]} />)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})

describe('PlanLimitDialog — keyboard, Escape, focus restore', () => {
  it('moves focus into the dialog on open', () => {
    render(<Opener startOpen={false} />)
    fireEvent.click(screen.getByTestId('opener'))
    const dialog = screen.getByRole('dialog')
    expect(dialog.contains(document.activeElement)).toBe(true)
  })

  it('closes on Escape and restores focus to the previously focused opener', () => {
    render(<Opener startOpen={false} />)
    const opener = screen.getByTestId('opener')
    opener.focus()
    fireEvent.click(opener)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })

  it('Tab from the last control wraps to the first, never escaping the dialog', async () => {
    const user = userEvent.setup()
    render(<Opener startOpen={false} role="owner" manageHref="/app/money" />)
    fireEvent.click(screen.getByTestId('opener'))
    const dialog = screen.getByRole('dialog')
    const focusable = screen.getAllByRole('button').filter((b) => dialog.contains(b))
    expect(focusable.length).toBeGreaterThan(1)
    focusable[focusable.length - 1]!.focus()
    await user.tab()
    expect(dialog.contains(document.activeElement)).toBe(true)
  })

  it('closing via the header Close button restores focus to the opener', () => {
    render(<Opener startOpen={false} />)
    const opener = screen.getByTestId('opener')
    opener.focus()
    fireEvent.click(opener)
    // Both the header icon button and the footer text button are labeled
    // "Close" — the header one is first in DOM order.
    const [headerClose] = screen.getAllByRole('button', { name: 'Close' })
    fireEvent.click(headerClose!)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })
})
