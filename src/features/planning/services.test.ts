import { describe, expect, it, beforeEach, vi } from 'vitest'

const captured = vi.hoisted(() => ({
  inserts: [] as { table: string; payload: Record<string, unknown> }[],
  upserts: [] as { table: string; payload: Record<string, unknown>; opts: unknown }[],
  rpcs: [] as { fn: string; args: Record<string, unknown> }[],
}))

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({
    from: (table: string) => ({
      insert: (payload: Record<string, unknown>) => {
        captured.inserts.push({ table, payload })
        const result: Promise<{ error: null; data: null }> & {
          select?: (c: string) => { single: () => Promise<unknown> }
        } = Promise.resolve({ error: null, data: null })
        result.select = () => ({
          single: () => Promise.resolve({ data: { id: 'period-1' }, error: null }),
        })
        return result
      },
      upsert: (payload: Record<string, unknown>, opts: unknown) => {
        captured.upserts.push({ table, payload, opts })
        return Promise.resolve({ error: null })
      },
    }),
    rpc: (fn: string, args: Record<string, unknown>) => {
      captured.rpcs.push({ fn, args })
      return Promise.resolve({
        data: fn === 'generate_occurrences' ? 3 : 'txn-1',
        error: null,
      })
    },
  }),
}))

import {
  createRule,
  generateOccurrences,
  markOccurrencePaid,
  markOccurrenceSkipped,
  restoreOccurrence,
} from './recurringService'
import { createPeriod, upsertAllocation } from './budgetService'
import { upsertDebt } from './debtService'

beforeEach(() => {
  captured.inserts = []
  captured.upserts = []
  captured.rpcs = []
})

describe('recurringService', () => {
  it('seeds next_due_date from the start date and keeps money as strings', async () => {
    await createRule('h1', {
      kind: 'expense',
      accountId: 'a1',
      categoryId: 'c1',
      amount: '100',
      currency: 'RON',
      toAccountId: null,
      toAmount: null,
      toCurrency: null,
      merchant: null,
      description: null,
      frequency: 'monthly',
      startDate: '2026-01-31',
      endDate: null,
    })
    const p = captured.inserts[0]!.payload
    expect(p.next_due_date).toBe('2026-01-31')
    expect(p.amount).toBe('100')
    expect(p.frequency).toBe('monthly')
  })

  it('generates occurrences through the RPC', async () => {
    const n = await generateOccurrences('rule-1', '2026-12-31')
    expect(n).toBe(3)
    expect(captured.rpcs[0]).toEqual({
      fn: 'generate_occurrences',
      args: { p_rule: 'rule-1', p_until: '2026-12-31' },
    })
  })

  it('marks paid through the atomic RPC with an optional date', async () => {
    const txn = await markOccurrencePaid('occ-1', '2026-02-01')
    expect(txn).toBe('txn-1')
    expect(captured.rpcs[0]).toEqual({
      fn: 'mark_occurrence_paid',
      args: { p_occurrence: 'occ-1', p_paid_date: '2026-02-01' },
    })
  })

  it('skips and restores occurrences through their RPCs', async () => {
    await markOccurrenceSkipped('occ-2')
    await restoreOccurrence('occ-2')
    expect(captured.rpcs.map((r) => r.fn)).toEqual([
      'mark_occurrence_skipped',
      'restore_occurrence',
    ])
    expect(captured.rpcs[1]!.args).toEqual({ p_occurrence: 'occ-2' })
  })
})

describe('budgetService', () => {
  it('creates a period in the base currency, normalized to the first of month', async () => {
    const id = await createPeriod('h1', '2026-07-19', 'RON')
    expect(id).toBe('period-1')
    const p = captured.inserts[0]!.payload
    expect(p.month).toBe('2026-07-01')
    expect(p.currency).toBe('RON')
    expect(p.status).toBe('active')
  })

  it('upserts an allocation keyed on (period, category)', async () => {
    await upsertAllocation('h1', 'p1', 'cat1', '500')
    expect(captured.upserts[0]!.opts).toEqual({ onConflict: 'period_id,category_id' })
    expect(captured.upserts[0]!.payload.amount).toBe('500')
  })
})

describe('debtService', () => {
  it('upserts debt details keyed on the account (1:1)', async () => {
    await upsertDebt('h1', {
      accountId: 'card-1',
      creditor: 'Bank',
      initialPrincipal: '2000',
      apr: '19.99',
      minPayment: '100',
      dueDay: 15,
      statementDay: 1,
      startDate: '2026-01-01',
      strategy: 'avalanche',
    })
    expect(captured.upserts[0]!.opts).toEqual({ onConflict: 'account_id' })
    expect(captured.upserts[0]!.payload.apr).toBe('19.99')
    expect(captured.upserts[0]!.payload.account_id).toBe('card-1')
  })
})
