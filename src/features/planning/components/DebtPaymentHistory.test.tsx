import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { DebtPaymentView } from '../model'

/**
 * Premium 1.0 Gate 10-b — every state of the payment history, as a pure view.
 *
 * The component holds no query and no mutation, which is what makes all of
 * this reachable without a database: loading, a failed first page, an empty
 * history, a truncated page, a failed NEXT page, and the end of the history.
 *
 * The state that matters most is the one that did not exist before: the list
 * is now a PAGE, and it has to say so. A component that renders twenty rows
 * out of two hundred while implying it has shown everything is worse than the
 * unbounded query it replaced, because it is confidently wrong instead of
 * merely slow.
 */
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    // Interpolation is part of what is under test here: the confirmation has
    // to name the amount and the day, so the mock must pass options through.
    t: (k: string, o?: Record<string, unknown>) => (o ? `${k}:${JSON.stringify(o)}` : k),
    i18n: { language: 'en' },
  }),
}))

import type { DebtPaymentHistoryProps } from './DebtPaymentHistory'

const { DebtPaymentHistory } = await import('./DebtPaymentHistory')

const payment = (over: Partial<DebtPaymentView> = {}): DebtPaymentView => ({
  id: '11111111-1111-4111-8111-111111111111',
  debt_account_id: '88888888-8888-4888-8888-888888888888',
  source_account_id: '22222222-2222-4222-8222-222222222222',
  payment_kind: 'scheduled',
  payment_date: '2026-08-01',
  source_currency: 'RON',
  total_source_amount: '540.0000',
  principal_source_amount: '500.0000',
  interest_source_amount: '30.0000',
  fee_source_amount: '10.0000',
  debt_currency: 'RON',
  principal_debt_amount: '500.0000',
  transfer_exchange_rate: '1.00000000',
  fulfills_scheduled_payment: true,
  notes: null,
  is_archived: false,
  created_at: '2026-08-01T09:00:00.000Z',
  ...over,
})

const base = {
  currency: 'RON',
  isLoading: false,
  isError: false,
  hasNextPage: false,
  isFetchingNextPage: false,
  isNextPageError: false,
  onLoadMore: vi.fn(),
  onRetry: vi.fn(),
  onReverse: vi.fn(),
  onRestore: vi.fn(),
  canWrite: true,
  includeArchived: false,
  onIncludeArchivedChange: vi.fn(),
}

function renderHistory(over: Partial<DebtPaymentHistoryProps> = {}) {
  const props: DebtPaymentHistoryProps = { payments: [payment()], ...base, ...over }
  return { props, ...render(<DebtPaymentHistory {...props} />) }
}

describe('DebtPaymentHistory — loading', () => {
  it('shows a skeleton, not an empty history', () => {
    renderHistory({ isLoading: true, payments: [] })
    expect(document.querySelector('[data-debt-history="loading"]')).not.toBeNull()
    expect(screen.queryByText('debts:debtPay.noHistory')).toBeNull()
  })
})

describe('DebtPaymentHistory — a failed first page', () => {
  it('says the history could not be loaded, never "no payments recorded"', () => {
    renderHistory({ isError: true, payments: [] })
    expect(screen.getByText('debts:debtPay.historyError')).toBeInTheDocument()
    expect(screen.queryByText('debts:debtPay.noHistory')).toBeNull()
  })

  it('offers a retry that refetches the FIRST page, not the next one', async () => {
    const onRetry = vi.fn()
    const onLoadMore = vi.fn()
    renderHistory({ isError: true, payments: [], onRetry, onLoadMore })
    await userEvent.click(screen.getByRole('button', { name: 'debts:debtPay.historyRetry' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(onLoadMore).not.toHaveBeenCalled()
  })
})

describe('DebtPaymentHistory — an empty history', () => {
  it('says so plainly', () => {
    renderHistory({ payments: [] })
    expect(screen.getByText('debts:debtPay.noHistory')).toBeInTheDocument()
  })

  it('still mentions reversed payments, which are not in the rows at all', () => {
    renderHistory({ payments: [], reversedCount: 2 })
    expect(screen.getByText(/debts:debtPay\.reversedCount/)).toBeInTheDocument()
  })

  it('says nothing about reversals when there are none', () => {
    renderHistory({ payments: [] })
    expect(screen.queryByText(/debts:debtPay\.reversedCount/)).toBeNull()
  })

  it('distinguishes "never paid" from "everything was reversed"', () => {
    // Both render zero rows. Only one of them means the debt was never paid.
    renderHistory({ payments: [], reversedCount: 0 })
    expect(screen.getByText('debts:debtPay.noHistory')).toBeInTheDocument()
    renderHistory({ payments: [], reversedCount: 3 })
    expect(screen.getByText('debts:debtPay.noActiveHistory')).toBeInTheDocument()
  })
})

describe('DebtPaymentHistory — the rows', () => {
  it('renders the stored calendar day through the locale formatter, never raw', () => {
    renderHistory({ payments: [payment({ payment_date: '2026-08-01' })] })
    // The raw ISO string is a machine value; it must not reach the reader.
    expect(screen.queryByText('2026-08-01')).toBeNull()
    expect(screen.getByText(/Aug 1, 2026/)).toBeInTheDocument()
  })

  it('formats every amount in the PAYMENT source currency, not the debt currency', () => {
    renderHistory({
      currency: 'RON',
      payments: [payment({ source_currency: 'EUR', total_source_amount: '100.0000' })],
    })
    // Both the total and the split line carry it — the point is that neither
    // is labelled with the debt's RON.
    expect(screen.getAllByText(/€/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/RON|lei/)).toBeNull()
  })

  it('asks before reversing, and reverses the payment it asked about', async () => {
    const onReverse = vi.fn()
    renderHistory({
      payments: [payment({ id: '44444444-4444-4444-8444-444444444444' })],
      onReverse,
    })
    // The control opens a question; it does not fire the mutation (F-11-2).
    await userEvent.click(
      screen.getByRole('button', { name: 'debts:debtPay.reverse' }),
    )
    expect(onReverse).not.toHaveBeenCalled()
    expect(screen.getByText('debts:debtPay.reverseConfirmTitle')).toBeInTheDocument()

    const confirm = screen
      .getAllByRole('button', { name: 'debts:debtPay.reverse' })
      .at(-1) as HTMLElement
    await userEvent.click(confirm)
    expect(onReverse).toHaveBeenCalledWith('44444444-4444-4444-8444-444444444444')
  })

  it('reverses nothing when the question is cancelled', async () => {
    const onReverse = vi.fn()
    renderHistory({ payments: [payment()], onReverse })
    await userEvent.click(screen.getByRole('button', { name: 'debts:debtPay.reverse' }))
    await userEvent.click(screen.getByRole('button', { name: 'common:cancel' }))
    expect(onReverse).not.toHaveBeenCalled()
  })

  it('names the amount and the day in the question, not just "this payment"', async () => {
    renderHistory({
      payments: [payment({ total_source_amount: '540.0000', payment_date: '2026-08-01' })],
    })
    await userEvent.click(screen.getByRole('button', { name: 'debts:debtPay.reverse' }))
    const body = screen.getByText(/reverseConfirmBody/)
    expect(body.textContent).toMatch(/540/)
    expect(body.textContent).toMatch(/Aug 1, 2026/)
  })

  it('disables only the button of the payment being reversed', () => {
    renderHistory({
      payments: [
        payment({ id: '44444444-4444-4444-8444-444444444444' }),
        payment({ id: '55555555-5555-4555-8555-555555555555' }),
      ],
      reversingId: '44444444-4444-4444-8444-444444444444',
    })
    const buttons = screen.getAllByRole('button', { name: 'debts:debtPay.reverse' })
    expect(buttons[0]).toBeDisabled()
    expect(buttons[1]).not.toBeDisabled()
  })
})

describe('DebtPaymentHistory — reversed payments (Gate 11-b)', () => {
  const reversed = () => payment({ id: 'p-rev', is_archived: true })

  it('renders a reversed row dashed, struck through and badged', () => {
    renderHistory({ payments: [reversed()], includeArchived: true })
    const row = document.querySelector('[data-debt-payment="p-rev"]')
    expect(row?.getAttribute('data-debt-payment-reversed')).toBe('')
    expect(row?.className).toContain('border-dashed')
    expect(row?.querySelector('.line-through')).not.toBeNull()
    expect(screen.getByText('debts:debtPay.reversedBadge')).toBeInTheDocument()
  })

  it('carries the reversal in more than one channel, and never in opacity', () => {
    // axe flagged five elements at once when this row was faded: compositing
    // 0.6 against the page took `text-ink-muted` from passing to 2.77:1. The
    // state has to survive at full strength, and be readable without colour.
    renderHistory({ payments: [reversed()], includeArchived: true })
    const row = document.querySelector('[data-debt-payment="p-rev"]')
    expect(row?.className).not.toContain('opacity-')
    // Shape, typography and a worded badge — three independent signals.
    expect(row?.className).toContain('border-dashed')
    expect(row?.querySelector('.line-through')).not.toBeNull()
    expect(screen.getByText('debts:debtPay.reversedBadge')).toBeInTheDocument()
  })

  it('offers Restore on a reversed row and Reverse on an active one', () => {
    renderHistory({
      payments: [reversed(), payment({ id: 'p-live' })],
      includeArchived: true,
    })
    expect(
      document.querySelector('[data-debt-payment="p-rev"] [data-debt-payment-action="restore"]'),
    ).not.toBeNull()
    expect(
      document.querySelector('[data-debt-payment="p-live"] [data-debt-payment-action="reverse"]'),
    ).not.toBeNull()
  })

  it('restores without asking — restoring puts things back, it does not undo them', async () => {
    const onRestore = vi.fn()
    renderHistory({ payments: [reversed()], includeArchived: true, onRestore })
    await userEvent.click(screen.getByRole('button', { name: 'debts:debtPay.restore' }))
    expect(onRestore).toHaveBeenCalledWith('p-rev')
  })

  it('disables only the row being restored', () => {
    renderHistory({
      payments: [reversed(), payment({ id: 'p2', is_archived: true })],
      includeArchived: true,
      restoringId: 'p-rev',
    })
    const buttons = screen.getAllByRole('button', { name: 'debts:debtPay.restore' })
    expect(buttons[0]).toBeDisabled()
    expect(buttons[1]).not.toBeDisabled()
  })

  it('offers the toggle once a reversal exists, and not before', () => {
    renderHistory({ payments: [payment()], reversedCount: 0 })
    expect(document.querySelector('[data-debt-history-toggle]')).toBeNull()
    renderHistory({ payments: [payment()], reversedCount: 1 })
    expect(document.querySelector('[data-debt-history-toggle]')).not.toBeNull()
  })

  it('reports the toggle change rather than filtering the rows itself', async () => {
    const onIncludeArchivedChange = vi.fn()
    renderHistory({ payments: [payment()], reversedCount: 1, onIncludeArchivedChange })
    await userEvent.click(screen.getByRole('switch', { name: 'debts:debtPay.showReversed' }))
    expect(onIncludeArchivedChange).toHaveBeenCalledWith(true)
  })

  it('shows a refusal from the database rather than swallowing it (F-11-2)', () => {
    renderHistory({ payments: [payment()], mutationError: 'Reverse the later ones first.' })
    expect(document.querySelector('[data-debt-history-error]')).not.toBeNull()
    expect(screen.getByText('Reverse the later ones first.')).toBeInTheDocument()
  })

  it('shows a success notice, which the reverse control never had', () => {
    renderHistory({ payments: [payment()], mutationNotice: 'Payment restored.' })
    expect(document.querySelector('[data-debt-history-notice]')).not.toBeNull()
  })
})

describe('DebtPaymentHistory — a viewer (F-11-7)', () => {
  it('sees neither Reverse nor Restore', () => {
    renderHistory({
      payments: [payment(), payment({ id: 'p-rev', is_archived: true })],
      includeArchived: true,
      canWrite: false,
    })
    expect(screen.queryByRole('button', { name: 'debts:debtPay.reverse' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'debts:debtPay.restore' })).toBeNull()
  })

  it('still sees the payments themselves', () => {
    renderHistory({ payments: [payment()], canWrite: false })
    expect(document.querySelectorAll('[data-debt-payment]').length).toBe(1)
  })
})

describe('DebtPaymentHistory — the page is a page, and says so', () => {
  it('says "the most recent N" while more history remains', () => {
    renderHistory({ payments: [payment()], hasNextPage: true })
    expect(screen.getByText(/loadedCountPartial/)).toBeInTheDocument()
    expect(screen.queryByText(/loadedCount$/)).toBeNull()
  })

  it('states a plain count only once the end is really reached', () => {
    renderHistory({ payments: [payment()], hasNextPage: false })
    expect(screen.getByText(/debts:debtPay\.loadedCount/)).toBeInTheDocument()
    expect(screen.queryByText(/loadedCountPartial/)).toBeNull()
  })

  it('announces the count politely, so a screen reader learns the list grew', () => {
    renderHistory({ payments: [payment()] })
    const status = screen.getByRole('status')
    expect(status).toHaveAttribute('aria-live', 'polite')
  })
})

describe('DebtPaymentHistory — loading more', () => {
  it('offers an explicit control, never infinite scroll', async () => {
    const onLoadMore = vi.fn()
    renderHistory({ payments: [payment()], hasNextPage: true, onLoadMore })
    const button = screen.getByRole('button', { name: 'debts:debtPay.loadMore' })
    expect(button.className).toContain('min-h-11')
    await userEvent.click(button)
    expect(onLoadMore).toHaveBeenCalledTimes(1)
  })

  it('hides the control once the whole history is loaded', () => {
    renderHistory({ payments: [payment()], hasNextPage: false })
    expect(document.querySelector('[data-debt-history-more]')).toBeNull()
  })

  it('shows progress on the control while the next page is in flight', () => {
    renderHistory({ payments: [payment()], hasNextPage: true, isFetchingNextPage: true })
    const button = screen.getByRole('button', { name: 'debts:debtPay.loadingMore' })
    expect(button).toBeDisabled()
  })
})

describe('DebtPaymentHistory — a failed NEXT page', () => {
  it('keeps the loaded rows on screen: they are still correct', () => {
    renderHistory({ payments: [payment()], hasNextPage: false, isNextPageError: true })
    expect(screen.getByRole('listitem')).toBeInTheDocument()
    expect(screen.getByText('debts:debtPay.loadMoreError')).toBeInTheDocument()
  })

  it('retries in place, through the same next-page path', async () => {
    const onLoadMore = vi.fn()
    renderHistory({
      payments: [payment()],
      hasNextPage: false,
      isNextPageError: true,
      onLoadMore,
    })
    await userEvent.click(screen.getByRole('button', { name: 'debts:debtPay.historyRetry' }))
    expect(onLoadMore).toHaveBeenCalledTimes(1)
  })

  it('offers the retry even though hasNextPage is false during the failure', () => {
    renderHistory({ payments: [payment()], hasNextPage: false, isNextPageError: true })
    expect(document.querySelector('[data-debt-history-action="retry"]')).not.toBeNull()
  })
})
