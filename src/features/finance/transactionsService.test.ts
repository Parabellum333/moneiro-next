import { describe, expect, it, beforeEach, vi } from 'vitest'

const captured = vi.hoisted(() => ({
  inserts: [] as { table: string; payload: Record<string, unknown> }[],
  updates: [] as { table: string; payload: Record<string, unknown> }[],
}))

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({
    from: (table: string) => ({
      insert: (payload: Record<string, unknown>) => {
        captured.inserts.push({ table, payload })
        return Promise.resolve({ error: null })
      },
      update: (payload: Record<string, unknown>) => ({
        eq: () => {
          captured.updates.push({ table, payload })
          return Promise.resolve({ error: null })
        },
      }),
    }),
  }),
}))

import {
  archiveTransaction,
  createIncomeOrExpense,
  createTransfer,
} from './transactionsService'

beforeEach(() => {
  captured.inserts = []
  captured.updates = []
})

describe('transactionsService', () => {
  it('snapshots a 1:1 base amount when the currency matches the base', async () => {
    await createIncomeOrExpense('h1', {
      type: 'expense',
      accountId: 'a1',
      currency: 'RON',
      amount: '25.50',
      categoryId: 'c1',
      merchant: null,
      description: null,
      occurredAt: '2026-07-23',
      status: 'cleared',
      baseCurrency: 'RON',
    })
    const p = captured.inserts[0]!.payload
    expect(p.type).toBe('expense')
    expect(p.amount).toBe('25.50')
    expect(p.exchange_rate).toBe('1')
    expect(p.base_amount).toBe('25.50')
  })

  it('leaves base fields empty when currency differs from base (no invented FX)', async () => {
    await createIncomeOrExpense('h1', {
      type: 'income',
      accountId: 'a1',
      currency: 'EUR',
      amount: '100',
      categoryId: null,
      merchant: null,
      description: null,
      occurredAt: '2026-07-23',
      status: 'cleared',
      baseCurrency: 'RON',
    })
    const p = captured.inserts[0]!.payload
    expect(p.exchange_rate).toBeNull()
    expect(p.base_amount).toBeNull()
  })

  it('creates a transfer as a single atomic row holding both legs', async () => {
    await createTransfer('h1', {
      fromAccountId: 'a1',
      toAccountId: 'a2',
      fromCurrency: 'RON',
      toCurrency: 'EUR',
      fromAmount: '500',
      toAmount: '100',
      description: null,
      occurredAt: '2026-07-23',
      status: 'cleared',
    })
    expect(captured.inserts).toHaveLength(1)
    const p = captured.inserts[0]!.payload
    expect(p.type).toBe('transfer')
    expect(p.account_id).toBe('a1')
    expect(p.to_account_id).toBe('a2')
    expect(p.amount).toBe('500')
    expect(p.to_amount).toBe('100')
    expect(p.currency).toBe('RON')
    expect(p.to_currency).toBe('EUR')
  })

  it('archives instead of deleting', async () => {
    await archiveTransaction('t1')
    expect(captured.updates).toHaveLength(1)
    expect(captured.updates[0]!.payload).toEqual({ is_archived: true })
  })
})
