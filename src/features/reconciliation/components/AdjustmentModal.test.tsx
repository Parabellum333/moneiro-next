import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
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

const mockUseProfile = vi.fn<() => { data: { timezone: string } | undefined; isLoading: boolean }>(() => ({ data: { timezone: 'UTC' }, isLoading: false }))
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => mockUseProfile(),
}))

const noop = () => {}
const dateField = () => screen.getByLabelText('Date')

describe('AdjustmentModal (F4)', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('en')
  })

  beforeEach(() => {
    mockUseProfile.mockReset().mockReturnValue({ data: { timezone: 'UTC' }, isLoading: false })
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

describe('AdjustmentModal — Premium 1.0 Gate 1d (adjustment date defaults from profile timezone)', () => {
  beforeEach(() => {
    mockUseProfile.mockReset().mockReturnValue({ data: { timezone: 'UTC' }, isLoading: false })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-06-15T11:00:00.000Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('defaults the date to the household reporting day from profiles.timezone on open, not a fixed/browser value', () => {
    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    const { rerender } = render(
      <AdjustmentModal open={false} onClose={noop} reconciliationId="r1" suggestedAmount="10.00" />,
    )
    rerender(<AdjustmentModal open onClose={noop} reconciliationId="r1" suggestedAmount="10.00" />)

    // 11:00 UTC on 2026-06-15 is already 2026-06-16 in Pacific/Kiritimati (UTC+14).
    expect(dateField()).toHaveValue('2026-06-16')
  })

  it('the default date remains fully editable', () => {
    render(<AdjustmentModal open onClose={noop} reconciliationId="r1" suggestedAmount="10.00" />)
    fireEvent.change(dateField(), { target: { value: '2020-03-15' } })
    expect(dateField()).toHaveValue('2020-03-15')
  })

  it('self-corrects the untouched date once the profile finishes loading, while the modal stays open', async () => {
    mockUseProfile.mockReturnValue({ data: undefined, isLoading: true })
    const { rerender } = render(
      <AdjustmentModal open onClose={noop} reconciliationId="r1" suggestedAmount="10.00" />,
    )
    expect(dateField()).toHaveValue('2026-06-15')

    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    rerender(<AdjustmentModal open onClose={noop} reconciliationId="r1" suggestedAmount="10.00" />)
    await waitFor(() => expect(dateField()).toHaveValue('2026-06-16'))
  })

  it('never overwrites the date once the user has edited it, even if the profile resolves afterwards', () => {
    const { rerender } = render(
      <AdjustmentModal open onClose={noop} reconciliationId="r1" suggestedAmount="10.00" />,
    )
    fireEvent.change(dateField(), { target: { value: '2020-01-01' } })

    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    rerender(<AdjustmentModal open onClose={noop} reconciliationId="r1" suggestedAmount="10.00" />)
    expect(dateField()).toHaveValue('2020-01-01')
  })

  it('reopening the modal resets the touched flag — the date defaults again from the (possibly new) profile day', () => {
    const { rerender } = render(
      <AdjustmentModal open onClose={noop} reconciliationId="r1" suggestedAmount="10.00" />,
    )
    fireEvent.change(dateField(), { target: { value: '2020-01-01' } })
    expect(dateField()).toHaveValue('2020-01-01')

    rerender(<AdjustmentModal open={false} onClose={noop} reconciliationId="r1" suggestedAmount="10.00" />)
    rerender(<AdjustmentModal open onClose={noop} reconciliationId="r1" suggestedAmount="10.00" />)
    expect(dateField()).toHaveValue('2026-06-15')
  })
})
