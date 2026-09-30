import { describe, expect, it, beforeEach, vi } from 'vitest'

const captured = vi.hoisted(() => ({
  inserts: [] as { table: string; payload: Record<string, unknown> }[],
  updates: [] as { table: string; payload: Record<string, unknown> }[],
  rpcs: [] as { fn: string; args: Record<string, unknown> }[],
}))

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({
    rpc: (fn: string, args: Record<string, unknown>) => {
      captured.rpcs.push({ fn, args })
      return Promise.resolve({ error: null })
    },
    from: (table: string) => ({
      insert: (payload: Record<string, unknown>) => {
        captured.inserts.push({ table, payload })
        // Thenable for plain inserts; `.select().single()` for inserts that return the id.
        const done = Promise.resolve({ error: null })
        return Object.assign(done, {
          select: () => ({ single: () => Promise.resolve({ data: { id: 'new-id' }, error: null }) }),
        })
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
  restoreTransaction,
  updateAdjustment,
  updateIncomeOrExpense,
  updateTransfer,
} from './transactionsService'

// Every FX/provenance column the database (trigger or FX engine) computes —
// never a client-editable field on any UPDATE path. A regression here would
// mean the payload could falsify a value only the database is supposed to set
// (Micro-etapa 5B.1, integrity check #4).
const FX_AND_PROVENANCE_COLUMNS = [
  'base_currency',
  'exchange_rate',
  'base_amount',
  'transfer_exchange_rate',
  'fx_rate_id',
  'exchange_rate_origin',
  'exchange_rate_date',
  'exchange_rate_provider',
  'transfer_fx_rate_id',
  'transfer_exchange_rate_origin',
  'transfer_exchange_rate_date',
  'transfer_exchange_rate_provider',
]

function expectNoFxOrProvenanceColumns(payload: Record<string, unknown>) {
  for (const column of FX_AND_PROVENANCE_COLUMNS) {
    expect(payload).not.toHaveProperty(column)
  }
  // household_id is immutable — no UPDATE path may re-specify a tenant.
  expect(payload).not.toHaveProperty('household_id')
}

beforeEach(() => {
  captured.inserts = []
  captured.updates = []
  captured.rpcs = []
})

describe('transactionsService', () => {
  it('sends the core fields and defers the base snapshot to the DB trigger', async () => {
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
    })
    const p = captured.inserts[0]!.payload
    expect(p.type).toBe('expense')
    expect(p.amount).toBe('25.50')
    expect(p.currency).toBe('RON')
    // Base-currency snapshot is computed by the DB trigger, not the client.
    expect(p).not.toHaveProperty('exchange_rate')
    expect(p).not.toHaveProperty('base_amount')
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

  it('archives through the checked lifecycle RPC instead of a direct update', async () => {
    await archiveTransaction('t1')
    expect(captured.rpcs).toEqual([
      { fn: 'archive_transaction', args: { p_transaction_id: 't1' } },
    ])
    expect(captured.updates).toHaveLength(0)
  })

  it('restores through the paired lifecycle RPC', async () => {
    await restoreTransaction('t1')
    expect(captured.rpcs).toEqual([
      { fn: 'restore_transaction', args: { p_transaction_id: 't1' } },
    ])
    expect(captured.updates).toHaveLength(0)
  })

  it('updateIncomeOrExpense sends only editable fields — never an FX/provenance column', async () => {
    await updateIncomeOrExpense('t1', {
      type: 'expense',
      accountId: 'a1',
      amount: '90.0000',
      categoryId: 'c1',
      merchant: 'Kaufland',
      description: null,
      occurredAt: '2026-07-23',
    })
    expect(captured.updates).toHaveLength(1)
    const p = captured.updates[0]!.payload
    expect(p).toEqual({
      type: 'expense',
      account_id: 'a1',
      category_id: 'c1',
      amount: '90.0000',
      merchant: 'Kaufland',
      description: null,
      occurred_at: '2026-07-23',
    })
    // Currency is never sent either — (account_id, currency) moves as a pair.
    expect(p).not.toHaveProperty('currency')
    expectNoFxOrProvenanceColumns(p)
  })

  it('updateTransfer sends only editable fields — never type, currency or an FX/provenance column', async () => {
    await updateTransfer('t2', {
      fromAccountId: 'a1',
      toAccountId: 'a2',
      fromAmount: '500.0000',
      toAmount: '100.0000',
      description: null,
      occurredAt: '2026-07-23',
    })
    expect(captured.updates).toHaveLength(1)
    const p = captured.updates[0]!.payload
    expect(p).toEqual({
      account_id: 'a1',
      amount: '500.0000',
      to_account_id: 'a2',
      to_amount: '100.0000',
      description: null,
      occurred_at: '2026-07-23',
    })
    expect(p).not.toHaveProperty('type')
    expect(p).not.toHaveProperty('currency')
    expect(p).not.toHaveProperty('to_currency')
    expectNoFxOrProvenanceColumns(p)
  })

  it('updateAdjustment sends amount/date/description only — type, category, account and currency can never move', async () => {
    await updateAdjustment('t3', {
      amount: '-22.5000',
      occurredAt: '2026-07-23',
      description: 'Corrected fee',
    })
    expect(captured.updates).toHaveLength(1)
    const p = captured.updates[0]!.payload
    expect(p).toEqual({
      amount: '-22.5000',
      occurred_at: '2026-07-23',
      description: 'Corrected fee',
    })
    expect(p).not.toHaveProperty('type')
    expect(p).not.toHaveProperty('category_id')
    expect(p).not.toHaveProperty('account_id')
    expect(p).not.toHaveProperty('currency')
    expectNoFxOrProvenanceColumns(p)
  })

  it('updateAdjustment preserves a negative amount exactly, as a decimal string (no Number()/parseFloat)', async () => {
    // Full scale-4 precision, sign included — never rounded or coerced through
    // a JS number.
    await updateAdjustment('t4', {
      amount: '-1234.5678',
      occurredAt: '2026-07-23',
      description: null,
    })
    expect(captured.updates[0]!.payload.amount).toBe('-1234.5678')
    expect(typeof captured.updates[0]!.payload.amount).toBe('string')
  })
})
