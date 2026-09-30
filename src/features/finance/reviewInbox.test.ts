import { describe, expect, it } from 'vitest'
import type { CategoryView, TransactionView } from './model'
import { buildReviewInbox, bulkCategoryKind, categoriesForKind, reviewReasons } from './reviewInbox'

/** Track C, CI-C5 — which transactions wait for review. */

const txn = (id: string, over: Partial<TransactionView> = {}): TransactionView => ({
  id,
  type: 'expense',
  status: 'cleared',
  source: 'manual',
  account_id: 'a1',
  category_id: 'c1',
  amount: '10.0000',
  currency: 'MDL',
  to_account_id: null,
  to_amount: null,
  to_currency: null,
  merchant: null,
  description: null,
  occurred_at: '2026-10-01',
  base_amount: '10.0000',
  is_archived: false,
  ...over,
})

describe('review inbox', () => {
  it('flags imports, receipts and income/expense without a category — never a categorized manual entry or a transfer', () => {
    expect(reviewReasons(txn('1', { source: 'import' }))).toEqual(['imported'])
    expect(reviewReasons(txn('2', { source: 'receipt', category_id: null }))).toEqual(['receipt', 'uncategorized'])
    expect(reviewReasons(txn('3', { type: 'income', category_id: null }))).toEqual(['uncategorized'])
    expect(reviewReasons(txn('4'))).toEqual([])
    expect(reviewReasons(txn('5', { type: 'transfer', category_id: null }))).toEqual([])
  })

  it('leaves out reviewed and archived rows and lists the newest first', () => {
    const items = buildReviewInbox(
      [
        txn('old', { source: 'import', occurred_at: '2026-09-01' }),
        txn('done', { source: 'import' }),
        txn('gone', { source: 'import', is_archived: true }),
        txn('new', { category_id: null, occurred_at: '2026-10-05' }),
        txn('fine'),
      ],
      new Set(['done']),
    )
    expect(items.map((i) => i.transaction.id)).toEqual(['new', 'old'])
  })

  it('allows a bulk category only for a single income or expense type', () => {
    expect(bulkCategoryKind([])).toBeNull()
    expect(bulkCategoryKind([txn('1'), txn('2')])).toBe('expense')
    expect(bulkCategoryKind([txn('1'), txn('2', { type: 'income' })])).toBeNull()
    expect(bulkCategoryKind([txn('1', { type: 'transfer' })])).toBeNull()
    const cats = [
      { id: 'e', kind: 'expense', is_archived: false },
      { id: 'x', kind: 'expense', is_archived: true },
      { id: 'i', kind: 'income', is_archived: false },
    ] as CategoryView[]
    expect(categoriesForKind(cats, 'expense').map((c) => c.id)).toEqual(['e'])
  })
})
