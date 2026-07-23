import { beforeAll, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { AdjustmentModal } from './AdjustmentModal'

/**
 * F4: the adjustment amount must be reseeded from the CURRENT suggestedAmount on
 * every closed→open transition, but never overwritten while the user edits an
 * already-open modal.
 */

vi.mock('../useReconciliation', () => ({
  useCreateAdjustment: () => ({ mutateAsync: vi.fn().mockResolvedValue('tx1'), isPending: false }),
}))

const noop = () => {}

describe('AdjustmentModal (F4)', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('en')
  })

  it('reseeds the amount from the current suggestedAmount on each reopen', () => {
    const { rerender } = render(
      <AdjustmentModal open={false} onClose={noop} reconciliationId="r1" suggestedAmount="10.00" />,
    )

    // Open → seeded from the current suggestion.
    rerender(<AdjustmentModal open onClose={noop} reconciliationId="r1" suggestedAmount="10.00" />)
    expect(screen.getByLabelText('Amount (signed)')).toHaveValue('10.00')

    // Close, the suggestion changes, then reopen → the NEW value is shown.
    rerender(<AdjustmentModal open={false} onClose={noop} reconciliationId="r1" suggestedAmount="10.00" />)
    rerender(<AdjustmentModal open onClose={noop} reconciliationId="r1" suggestedAmount="25.50" />)
    expect(screen.getByLabelText('Amount (signed)')).toHaveValue('25.50')
  })

  it('does not clobber the amount being edited when suggestedAmount changes while open', async () => {
    const { rerender } = render(
      <AdjustmentModal open onClose={noop} reconciliationId="r1" suggestedAmount="10.00" />,
    )
    const input = screen.getByLabelText('Amount (signed)')
    await userEvent.clear(input)
    await userEvent.type(input, '999')

    // A fresh suggestion arrives while the modal stays open — must be ignored.
    rerender(<AdjustmentModal open onClose={noop} reconciliationId="r1" suggestedAmount="50.00" />)
    expect(screen.getByLabelText('Amount (signed)')).toHaveValue('999')
  })
})
