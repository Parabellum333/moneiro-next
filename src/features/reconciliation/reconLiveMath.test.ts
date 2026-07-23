import { describe, expect, it } from 'vitest'
import { computeLiveReconciliation } from './reconLiveMath'
import type {
  AccountReconciliationRow,
  BankStatementLineRow,
  StatementMatchRow,
  TransactionEffectRow,
} from '@/lib/supabase/database.types'

// Money columns are `number` in the generated types but arrive as strings at
// runtime (selected with ::text); the factories accept loose overrides.
type Over = Record<string, unknown>

const recon = (over: Over) =>
  ({
    account_id: 'acc1',
    import_id: null,
    statement_opening_balance: '1000',
    statement_closing_balance: '1487.5',
    ...over,
  }) as unknown as AccountReconciliationRow

const match = (over: Over) =>
  ({
    account_id: 'acc1',
    statement_line_id: 'l1',
    transaction_id: 't1',
    allocated_amount: '12.5',
    status: 'confirmed',
    ...over,
  }) as unknown as StatementMatchRow

const effect = (over: Over) =>
  ({ transaction_id: 't1', account_id: 'acc1', effect: '-12.5', ...over }) as unknown as TransactionEffectRow

const line = (over: Over) =>
  ({ id: 'l1', import_id: 'imp1', is_archived: false, status: 'matched', ...over }) as unknown as BankStatementLineRow

describe('computeLiveReconciliation', () => {
  it('applies the effect sign to the allocation (a debit reduces the calculated balance)', () => {
    // opening 1000, one confirmed −12.5 movement → calculated 987.5, closing 987.5 balances.
    const out = computeLiveReconciliation(
      recon({ statement_closing_balance: '987.5' }),
      [match({})],
      [effect({ effect: '-12.5' })],
      [line({})],
    )
    expect(out.reconciledMovements).toBe('-12.5000')
    expect(out.calculatedClosingBalance).toBe('987.5000')
    expect(out.difference).toBe('0.0000')
    expect(out.balanced).toBe(true)
    expect(out.canComplete).toBe(true)
  })

  it('reports a non-zero difference when the closing balance does not match', () => {
    const out = computeLiveReconciliation(recon({ statement_closing_balance: '1000' }), [match({})], [effect({})], [line({})])
    expect(out.difference).toBe('12.5000')
    expect(out.balanced).toBe(false)
    expect(out.canComplete).toBe(false)
  })

  it('surfaces proposed matches as pending without counting them', () => {
    const out = computeLiveReconciliation(
      recon({ statement_closing_balance: '1000' }),
      [match({ status: 'proposed' })],
      [effect({})],
      [line({ status: 'suggested' })],
    )
    expect(out.reconciledMovements).toBe('0.0000')
    expect(out.pendingTotal).toBe('-12.5000')
    expect(out.difference).toBe('0.0000')
  })

  it('excludes confirmed matches from a different import', () => {
    const out = computeLiveReconciliation(
      recon({ import_id: 'imp1', statement_closing_balance: '1000' }),
      [match({ statement_line_id: 'other' })],
      [effect({})],
      [line({ id: 'other', import_id: 'imp2' })],
    )
    expect(out.reconciledMovements).toBe('0.0000')
  })

  it('blocks completion while import lines are unresolved', () => {
    const out = computeLiveReconciliation(
      recon({ import_id: 'imp1', statement_closing_balance: '987.5' }),
      [match({})],
      [effect({ effect: '-12.5' })],
      [line({ status: 'matched' }), line({ id: 'l2', status: 'unmatched' })],
    )
    expect(out.balanced).toBe(true)
    expect(out.unresolvedLineCount).toBe(1)
    expect(out.canComplete).toBe(false)
  })
})
