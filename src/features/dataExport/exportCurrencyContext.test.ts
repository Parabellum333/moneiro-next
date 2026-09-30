import { describe, expect, it } from 'vitest'
import { EXPORT_TABLES } from './tables'

/**
 * Premium 1.0 Gate 46 — every exported amount carries its currency context.
 *
 * An export row must never imply an invalid (mixed-currency) total. Each
 * amount-like column therefore needs one of:
 *
 * 1. a same-table `*currency*` column (explicit pairing), or
 * 2. a documented join below to the table that owns the currency, or
 * 3. a rate-like name (`rate|apr|apy|percent`) — ratios, not money.
 *
 * Adding a money column to a new table without one of the three fails here
 * by design. (Denormalizing the three join cases into explicit columns is a
 * Gate 50 accountant-export consideration, not a Gate 46 defect: every join
 * target ships in the same export, so no information is lost.)
 */

const CURRENCY_VIA_JOIN: Record<string, string> = {
  transaction_splits: 'transaction_id → transactions.currency',
  budget_allocations: 'period_id → budget_periods.currency',
  debt_details: 'account_id → accounts.currency',
  savings_details: 'account_id → accounts.currency',
  statement_transaction_matches:
    'statement_line_id → bank_statement_lines.currency (or transaction_id → transactions.currency)',
  reconciliation_items:
    'reconciliation_id → account_reconciliations (account) or transaction_id → transactions.currency',
  receipt_items: 'receipt_id → receipts.receipt_currency',
}

const AMOUNT_LIKE = /amount|balance|total|price|fee|principal|payment/i
const RATE_LIKE = /rate|apr|apy|percent/i
const CURRENCY_LIKE = /currency/i

describe('Gate 46 — export amounts never lose their currency', () => {
  it.each(EXPORT_TABLES.map((s) => [s.table] as [string]))(
    'table %s pairs every amount with currency context',
    (table) => {
      const spec = EXPORT_TABLES.find((s) => s.table === table)!
      const amountCols = spec.columns.filter(
        (c) => AMOUNT_LIKE.test(c) && !RATE_LIKE.test(c),
      )
      const needsContext =
        !spec.columns.some((other) => CURRENCY_LIKE.test(other)) &&
        CURRENCY_VIA_JOIN[table] === undefined
      const problems = needsContext ? amountCols : []
      expect(
        problems,
        `amount columns without currency context in ${table}: ${problems.join(', ')}`,
      ).toEqual([])
    },
  )

  it('documents every relational currency join used above', () => {
    expect(Object.keys(CURRENCY_VIA_JOIN).sort()).toEqual([
      'budget_allocations',
      'debt_details',
      'receipt_items',
      'reconciliation_items',
      'savings_details',
      'statement_transaction_matches',
      'transaction_splits',
    ])
  })
})
