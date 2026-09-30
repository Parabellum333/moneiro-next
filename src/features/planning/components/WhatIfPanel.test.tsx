import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import { expectNoA11yViolations } from '@/test/a11y'
import { WhatIfPanel } from './WhatIfPanel'
import type { WhatIfPanelProps } from './WhatIfPanel'

/** Track C, CI-A8 — the what-if scenario builder. */

function renderPanel(over: Partial<WhatIfPanelProps> = {}) {
  const props: WhatIfPanelProps = {
    today: '2026-10-10',
    currencies: ['MDL', 'EUR'],
    rules: [
      { id: 'netflix', label: 'Netflix · MDL 189.00' },
      { id: 'salary', label: 'Salariu · MDL 20,000.00' },
    ],
    changes: [],
    comparisons: [],
    language: 'en',
    onAdd: vi.fn(),
    onRemove: vi.fn(),
    onReset: vi.fn(),
    ...over,
  }
  return { ...renderWithProviders(<WhatIfPanel {...props} />), props }
}

describe('WhatIfPanel', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('adds a one-off expense with a normalized amount', () => {
    const { props } = renderPanel()
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '12 000,50' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add to scenario' }))
    expect(props.onAdd).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'oneOff', kind: 'expense', currency: 'MDL', date: '2026-10-10' }),
    )
  })

  it('refuses an empty amount with a message instead of a change', () => {
    const { props } = renderPanel()
    fireEvent.click(screen.getByRole('button', { name: 'Add to scenario' }))
    expect(props.onAdd).not.toHaveBeenCalled()
    expect(screen.getByText('Enter a positive amount, a currency and a date.')).toBeInTheDocument()
  })

  it('skips or shifts a recurring payment', () => {
    const { props } = renderPanel()
    fireEvent.change(screen.getByLabelText('Scenario'), { target: { value: 'skip' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add to scenario' }))
    expect(props.onAdd).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'skipRule', ruleId: 'netflix' }))

    fireEvent.change(screen.getByLabelText('Scenario'), { target: { value: 'shift' } })
    fireEvent.change(screen.getByLabelText('Recurring payment'), { target: { value: 'salary' } })
    fireEvent.change(screen.getByLabelText('By how many days'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add to scenario' }))
    expect(props.onAdd).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: 'shiftRule', ruleId: 'salary', days: 5 }),
    )

    fireEvent.change(screen.getByLabelText('By how many days'), { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add to scenario' }))
    expect(screen.getByText(/whole number of days/)).toBeInTheDocument()
  })

  it('lists changes, shows the comparison and flags a new shortfall', () => {
    const { props } = renderPanel({
      changes: [
        { id: 'a', type: 'oneOff', kind: 'expense', amount: '12000.0000', currency: 'MDL', date: '2026-10-18' },
        { id: 'b', type: 'skipRule', ruleId: 'netflix' },
      ],
      comparisons: [
        {
          currency: 'MDL',
          baseEnd: '5000.0000',
          scenarioEnd: '-6811.0000',
          endDelta: '-11811.0000',
          scenarioLowest: { date: '2026-10-18', balance: '-8000.0000' },
          baseFirstNegative: null,
          scenarioFirstNegative: '2026-10-18',
        },
      ],
    })
    expect(screen.getByText(/One-off expense of MDL\s?12,000\.00 on Oct 18, 2026/)).toBeInTheDocument()
    expect(screen.getByText(/Without Netflix/)).toBeInTheDocument()
    expect(screen.getByText(/would go negative on Oct 18, 2026/)).toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove from scenario' })[0]!)
    expect(props.onRemove).toHaveBeenCalledWith('a')
    fireEvent.click(screen.getByRole('button', { name: 'Clear scenario' }))
    expect(props.onReset).toHaveBeenCalled()
  })

  it('offers only one-off changes when there is no recurring payment', () => {
    renderPanel({ rules: [] })
    const options = Array.from((screen.getByLabelText('Scenario') as HTMLSelectElement).options).map((o) => o.value)
    expect(options).toEqual(['expense', 'income'])
  })

  it('has no blocking accessibility findings', async () => {
    await i18n.changeLanguage('ro')
    const { container } = renderPanel({ language: 'ro' })
    await expectNoA11yViolations(container, 'plans:what-if')
  })
})
