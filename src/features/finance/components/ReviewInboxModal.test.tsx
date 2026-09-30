import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import { expectNoA11yViolations } from '@/test/a11y'
import type { CategoryView, TransactionView } from '../model'
import { buildReviewInbox } from '../reviewInbox'
import { ReviewInboxModal } from './ReviewInboxModal'

/** Track C, CI-C5 — the inbox and its confirmed bulk actions. */

const txn = (id: string, over: Partial<TransactionView> = {}): TransactionView => ({
  id,
  type: 'expense',
  status: 'cleared',
  source: 'import',
  account_id: 'a1',
  category_id: null,
  amount: '45.0000',
  currency: 'MDL',
  to_account_id: null,
  to_amount: null,
  to_currency: null,
  merchant: null,
  description: null,
  occurred_at: '2026-10-01',
  base_amount: '45.0000',
  is_archived: false,
  ...over,
})

const categories = [
  { id: 'food', key: null, name: 'Food', kind: 'expense', is_default: false, is_essential: false, is_archived: false },
  { id: 'pay', key: null, name: 'Pay', kind: 'income', is_default: false, is_essential: false, is_archived: false },
] as CategoryView[]

const items = buildReviewInbox(
  [txn('t1', { merchant: 'Linella' }), txn('t2', { merchant: 'Kaufland', occurred_at: '2026-10-02' }), txn('t3', { type: 'income', merchant: 'Salary', source: 'manual' })],
  new Set(),
)

function renderInbox(over: Partial<Parameters<typeof ReviewInboxModal>[0]> = {}) {
  const onMarkReviewed = vi.fn(async () => undefined)
  const onSetCategory = vi.fn(async () => undefined)
  const view = renderWithProviders(
    <ReviewInboxModal
      open
      onClose={vi.fn()}
      items={items}
      categories={categories}
      language="en"
      canWrite
      onMarkReviewed={onMarkReviewed}
      onSetCategory={onSetCategory}
      {...over}
    />,
  )
  return { ...view, onMarkReviewed, onSetCategory }
}

const box = (merchant: string) => screen.getByLabelText(new RegExp(`^${merchant} ·`))

describe('ReviewInboxModal', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('lists each waiting transaction with its reasons', () => {
    renderInbox()
    expect(box('Linella')).toBeInTheDocument()
    expect(screen.getAllByText('Imported')).toHaveLength(2)
    expect(screen.getAllByText('No category')).toHaveLength(3)
  })

  it('marks the selection reviewed only after an explicit confirmation', async () => {
    const { onMarkReviewed } = renderInbox()
    fireEvent.click(box('Linella'))
    fireEvent.click(box('Kaufland'))
    fireEvent.click(screen.getByRole('button', { name: 'Mark reviewed (2)' }))
    expect(onMarkReviewed).not.toHaveBeenCalled()
    expect(screen.getByText('Mark 2 transactions as reviewed?')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(onMarkReviewed).toHaveBeenCalledWith(['t2', 't1']))
  })

  it('offers a bulk category only for one type, with the matching categories', async () => {
    const { onSetCategory } = renderInbox()
    fireEvent.click(box('Linella'))
    fireEvent.click(box('Salary'))
    expect(screen.getByLabelText('Category for the selection')).toBeDisabled()
    fireEvent.click(box('Salary'))
    const select = screen.getByLabelText('Category for the selection') as HTMLSelectElement
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['', 'food'])
    fireEvent.change(select, { target: { value: 'food' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply category' }))
    expect(screen.getByText(/1 transaction gets the category “Food”/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(onSetCategory).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Apply category' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(onSetCategory).toHaveBeenCalledWith(['t1'], 'food'))
  })

  it('is read-only for a viewer and calm when empty', () => {
    renderInbox({ canWrite: false })
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByRole('button', { name: /Mark reviewed/ })).toBeNull()
  })

  it('says when there is nothing left', () => {
    renderInbox({ items: [] })
    expect(screen.getByText('Nothing to review. You are all caught up.')).toBeInTheDocument()
  })

  it('has no blocking accessibility findings', async () => {
    await i18n.changeLanguage('ro')
    const { container } = renderInbox({ language: 'ro' })
    await expectNoA11yViolations(container, 'money:review-inbox')
  })
})
