import { describe, expect, it } from 'vitest'
import { buildCandidates, lineToMatchLine } from './reconMatching'
import type { TransactionView } from '@/features/finance/model'
import type { BankStatementLineRow, StatementMatchRow, TransactionEffectRow } from '@/lib/supabase/database.types'

const effect = (over: Partial<TransactionEffectRow>) =>
  ({ transaction_id: 't1', account_id: 'acc1', currency: 'RON', effect: '-12.5', occurred_at: '2026-07-23', is_archived: false, status: 'cleared', household_id: 'h', ...over }) as unknown as TransactionEffectRow

const tx = (over: Partial<TransactionView>): TransactionView =>
  ({
    id: 't1', type: 'expense', status: 'cleared', source: 'manual', account_id: 'acc1', category_id: null,
    amount: '12.5', currency: 'RON', to_account_id: null, to_amount: null, to_currency: null,
    merchant: 'Coffee Shop', description: 'Coffee', occurred_at: '2026-07-23', base_amount: null, is_archived: false,
    ...over,
  })

describe('lineToMatchLine', () => {
  it('coerces the numeric-typed balance_delta to a string', () => {
    const line = { account_id: 'acc1', currency: 'RON', balance_delta: -12.5, booking_date: '2026-07-23', description: 'Coffee', merchant: null, external_id: null, reference: null } as unknown as BankStatementLineRow
    expect(lineToMatchLine(line).balance_delta).toBe('-12.5')
  })
})

describe('buildCandidates', () => {
  it('enriches effects with transaction text and marks reconciled ones', () => {
    const confirmed = { transaction_id: 't1', status: 'confirmed' } as unknown as StatementMatchRow
    const candidates = buildCandidates([effect({})], [tx({})], [confirmed])
    expect(candidates).toHaveLength(1)
    expect(candidates[0]).toMatchObject({
      transaction_id: 't1',
      effect: '-12.5',
      description: 'Coffee',
      merchant: 'Coffee Shop',
      already_reconciled: true,
    })
  })

  it('leaves already_reconciled false when there is no confirmed match', () => {
    const candidates = buildCandidates([effect({})], [tx({})], [])
    expect(candidates[0]!.already_reconciled).toBe(false)
  })

  it('skips effect rows missing an account or amount', () => {
    const candidates = buildCandidates([effect({ effect: null })], [tx({})], [])
    expect(candidates).toHaveLength(0)
  })
})
