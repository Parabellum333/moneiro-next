import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import { expectNoA11yViolations } from '@/test/a11y'
import { detectRecurring, monthlyTotals } from '../recurringDetection'
import type { DetectionTransaction } from '../recurringDetection'
import { readDismissed } from '../useRecurringDetection'
import { SubscriptionSuggestions } from './SubscriptionSuggestions'

/** Track C, CI-A2 — the detected-subscription list in the Recurring tab. */

const tx = (id: string, occurred_at: string, amount: string, merchant: string): DetectionTransaction => ({
  id,
  account_id: 'acc',
  category_id: null,
  merchant,
  description: null,
  amount,
  currency: 'MDL',
  occurred_at,
})

const candidates = detectRecurring({
  today: '2026-10-10',
  existingRules: [],
  dismissedKeys: new Set(),
  transactions: [
    tx('a', '2026-08-05', '189.0000', 'Netflix'),
    tx('b', '2026-09-05', '189.0000', 'Netflix'),
    tx('c', '2026-10-05', '189.0000', 'Netflix'),
    tx('d', '2026-08-01', '4500.0000', 'Chirie'),
    tx('e', '2026-09-01', '4500.0000', 'Chirie'),
    tx('f', '2026-10-01', '4500.0000', 'Chirie'),
  ],
})

function renderList(truncated = false) {
  const onAccept = vi.fn()
  const onDismiss = vi.fn()
  const view = renderWithProviders(
    <SubscriptionSuggestions
      candidates={candidates}
      totals={monthlyTotals(candidates)}
      truncated={truncated}
      language="en"
      onAccept={onAccept}
      onDismiss={onDismiss}
    />,
  )
  return { ...view, onAccept, onDismiss }
}

describe('SubscriptionSuggestions', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('summarises the monthly total per currency and explains each candidate', () => {
    renderList()
    expect(screen.getByRole('heading', { name: 'Possible subscriptions found' })).toBeInTheDocument()
    expect(screen.getByText(/2 repeating payments, about MDL\s?4,689\.00 per month/)).toBeInTheDocument()
    expect(screen.getByText('Netflix')).toBeInTheDocument()
    expect(screen.getAllByText(/Monthly · 3 payments · last on/)).toHaveLength(2)
  })

  it('hands the chosen candidate to the caller on accept or dismiss', () => {
    const { onAccept, onDismiss } = renderList()
    fireEvent.click(screen.getAllByRole('button', { name: 'Add as recurring' })[0]!)
    expect(onAccept).toHaveBeenCalledWith(candidates[0])
    fireEvent.click(screen.getAllByRole('button', { name: 'Not a subscription' })[1]!)
    expect(onDismiss).toHaveBeenCalledWith(candidates[1])
  })

  it('says when only the most recent expenses were read', () => {
    renderList(true)
    expect(screen.getByText(/500 most recent expenses/)).toBeInTheDocument()
  })

  it('renders nothing without candidates', () => {
    const { container } = renderWithProviders(
      <SubscriptionSuggestions
        candidates={[]}
        totals={[]}
        truncated={false}
        language="en"
        onAccept={vi.fn()}
        onDismiss={vi.fn()}
      />,
    )
    expect(container).toBeEmptyDOMElement()
  })

  it('has no blocking accessibility findings', async () => {
    await i18n.changeLanguage('ro')
    const { container } = renderList()
    await expectNoA11yViolations(container, 'plans:subscription-suggestions')
  })
})

describe('dismissed suggestions storage', () => {
  it('reads a stored list per household and survives bad data', () => {
    const data = new Map<string, string>([
      ['moneiro.recurring-dismissed.v1.h1', JSON.stringify(['netflix|MDL', 7])],
      ['moneiro.recurring-dismissed.v1.h2', '{not json'],
    ])
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: vi.fn() }
    expect([...readDismissed('h1', storage)]).toEqual(['netflix|MDL'])
    expect(readDismissed('h2', storage).size).toBe(0)
    expect(readDismissed(null, storage).size).toBe(0)
    expect(readDismissed('h1', null).size).toBe(0)
  })
})
