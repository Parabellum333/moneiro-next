import type { CategoryView, TransactionView } from './model'

/**
 * Track C, CI-C5 — the "To review" inbox.
 *
 * A transaction waits for review when it did not come from a person typing it
 * (an import or a receipt) or when it is an income/expense with no category.
 * Marking it reviewed takes it out; nothing about the transaction changes.
 */

export type ReviewReason = 'imported' | 'receipt' | 'uncategorized'

export interface ReviewItem {
  transaction: TransactionView
  reasons: ReviewReason[]
}

export function reviewReasons(txn: TransactionView): ReviewReason[] {
  const reasons: ReviewReason[] = []
  if (txn.source === 'import') reasons.push('imported')
  if (txn.source === 'receipt') reasons.push('receipt')
  if ((txn.type === 'income' || txn.type === 'expense') && txn.category_id === null) {
    reasons.push('uncategorized')
  }
  return reasons
}

/** The inbox: unarchived, not yet reviewed, with at least one reason; newest first. */
export function buildReviewInbox(
  transactions: readonly TransactionView[],
  reviewed: ReadonlySet<string>,
): ReviewItem[] {
  const items: ReviewItem[] = []
  for (const transaction of transactions) {
    if (transaction.is_archived || reviewed.has(transaction.id)) continue
    const reasons = reviewReasons(transaction)
    if (reasons.length > 0) items.push({ transaction, reasons })
  }
  return items.sort((a, b) => b.transaction.occurred_at.localeCompare(a.transaction.occurred_at))
}

/**
 * The one category kind a bulk "set category" may use for a selection, or
 * null when the selection mixes income and expense or holds a transfer — the
 * database only accepts a category whose kind matches the transaction type.
 */
export function bulkCategoryKind(
  selected: readonly TransactionView[],
): 'income' | 'expense' | null {
  if (selected.length === 0) return null
  const kind = selected[0]?.type
  if (kind !== 'income' && kind !== 'expense') return null
  return selected.every((t) => t.type === kind) ? kind : null
}

/** Active categories of that kind, for the bulk category picker. */
export function categoriesForKind(
  categories: readonly CategoryView[],
  kind: 'income' | 'expense',
): CategoryView[] {
  return categories.filter((c) => c.kind === kind && !c.is_archived)
}
