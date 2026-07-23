import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// t returns its key so assertions are language-independent.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

import { RateChangeModal } from './RateChangeModal'

function setup(over: Partial<React.ComponentProps<typeof RateChangeModal>> = {}) {
  const onSubmit = vi.fn().mockResolvedValue(undefined)
  const onClose = vi.fn()
  render(
    <RateChangeModal
      open
      onClose={onClose}
      contractStartDate="2026-01-15"
      existingEffectiveFroms={['2026-03-01']}
      onSubmit={onSubmit}
      {...over}
    />,
  )
  return { onSubmit, onClose }
}

const dateField = () => screen.getByLabelText('planning.contract.rateChange.effectiveFrom')
const aprField = () => screen.getByLabelText('planning.contract.rateChange.newApr')
const addButton = () =>
  screen.getByRole('button', { name: 'planning.contract.rateChange.add' })

describe('RateChangeModal', () => {
  it('renders the effective date, APR, source and note fields', () => {
    setup()
    expect(dateField()).toBeInTheDocument()
    expect(aprField()).toBeInTheDocument()
    expect(screen.getByLabelText('planning.contract.rateChange.source')).toBeInTheDocument()
    expect(screen.getByLabelText('planning.contract.rateChange.note')).toBeInTheDocument()
    // The "future estimates only" explanation is always visible.
    expect(screen.getByText('planning.contract.rateChange.explanation')).toBeInTheDocument()
  })

  it('rejects an invalid/empty APR without submitting', async () => {
    const { onSubmit } = setup()
    await userEvent.click(addButton())
    expect(screen.getByText('planning.contract.rateChange.errAprInvalid')).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('requires an effective date', async () => {
    const { onSubmit } = setup()
    fireEvent.change(aprField(), { target: { value: '10' } })
    await userEvent.click(addButton())
    expect(screen.getByText('planning.contract.rateChange.errDateRequired')).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('rejects a date before the contract start', async () => {
    const { onSubmit } = setup()
    fireEvent.change(aprField(), { target: { value: '10' } })
    fireEvent.change(dateField(), { target: { value: '2026-01-01' } })
    await userEvent.click(addButton())
    expect(screen.getByText('planning.contract.rateChange.errDateBeforeStart')).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('rejects a duplicate effective date before any round-trip', async () => {
    const { onSubmit } = setup()
    fireEvent.change(aprField(), { target: { value: '10' } })
    fireEvent.change(dateField(), { target: { value: '2026-03-01' } }) // already exists
    await userEvent.click(addButton())
    expect(screen.getByText('planning.contract.rateChange.errDuplicate')).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('submits a normalized payload and closes on success', async () => {
    const { onSubmit, onClose } = setup()
    fireEvent.change(aprField(), { target: { value: '11,5' } }) // comma decimal
    fireEvent.change(dateField(), { target: { value: '2026-06-01' } })
    fireEvent.change(screen.getByLabelText('planning.contract.rateChange.source'), {
      target: { value: 'manual' },
    })
    fireEvent.change(screen.getByLabelText('planning.contract.rateChange.note'), {
      target: { value: 'lender letter' },
    })
    await userEvent.click(addButton())
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit).toHaveBeenCalledWith({
      effectiveFrom: '2026-06-01',
      annualRate: '11.5',
      source: 'manual',
      note: 'lender letter',
    })
  })

  it('surfaces a duplicate DB error (23505) as a clear message and stays open', async () => {
    const onSubmit = vi.fn().mockRejectedValue({ code: '23505', message: 'duplicate key' })
    const onClose = vi.fn()
    render(
      <RateChangeModal
        open
        onClose={onClose}
        contractStartDate="2026-01-15"
        existingEffectiveFroms={[]}
        onSubmit={onSubmit}
      />,
    )
    fireEvent.change(aprField(), { target: { value: '10' } })
    fireEvent.change(dateField(), { target: { value: '2026-06-01' } })
    await userEvent.click(addButton())
    expect(await screen.findByText('planning.contract.rateChange.errDuplicate')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('prevents a double submit while a save is in flight', async () => {
    let resolve!: () => void
    const onSubmit = vi.fn().mockReturnValue(new Promise<void>((r) => (resolve = r)))
    render(
      <RateChangeModal
        open
        onClose={vi.fn()}
        contractStartDate="2026-01-15"
        existingEffectiveFroms={[]}
        onSubmit={onSubmit}
      />,
    )
    fireEvent.change(aprField(), { target: { value: '10' } })
    fireEvent.change(dateField(), { target: { value: '2026-06-01' } })
    const btn = addButton()
    await userEvent.click(btn)
    expect(btn).toBeDisabled() // loading — a second click can't fire
    await userEvent.click(btn)
    expect(onSubmit).toHaveBeenCalledTimes(1)
    // Settle the in-flight promise inside act so no state update leaks.
    await act(async () => {
      resolve()
    })
  })
})
