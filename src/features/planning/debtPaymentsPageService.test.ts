import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DebtPaymentView } from './model'

/**
 * Premium 1.0 Gate 10-b — the debt payment history read, at the RPC boundary.
 *
 * The SQL contract (ordering, tiebreaks, cursor validation, scoping to one
 * debt, RLS, household isolation, the exact totals) is proved against real
 * PostgreSQL in `supabase/tests/debt_payments_keyset_pagination.test.sql`, and
 * the JSON wire shape through real PostgREST in
 * `supabase/tests/rpcWireContract.mjs`. Nothing here re-proves either.
 *
 * These cover what the CLIENT owns: the exact arguments it sends, the sentinel
 * it drops, the shapes it refuses, and its refusal to turn a failure into "this
 * debt has never been paid".
 */
interface RecordedCall {
  fn: string
  args: Record<string, unknown>
}

const captured = vi.hoisted(() => ({
  calls: [] as RecordedCall[],
  data: null as unknown,
  error: null as { message: string } | null,
}))

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({
    rpc: (fn: string, args: Record<string, unknown>) => {
      captured.calls.push({ fn, args })
      return Promise.resolve({ data: captured.data, error: captured.error })
    },
  }),
}))

const {
  cursorAfter,
  isDebtPaymentRow,
  listDebtPaymentsPage,
  summarizeDebtPayments,
} = await import('./debtPaymentsPageService')
const { DEBT_PAYMENTS_PAGE_LIMIT } = await import('./debtPagination')

/** The recorded call, asserted to exist: a missing one is itself a failure. */
function callAt(index = 0): RecordedCall {
  const call = captured.calls[index]
  if (!call) throw new Error(`no RPC call was recorded at index ${index}`)
  return call
}

const HOUSEHOLD = '99999999-9999-4999-8999-999999999999'
const DEBT = '88888888-8888-4888-8888-888888888888'

const row = (over: Record<string, unknown> = {}) => ({
  id: '11111111-1111-4111-8111-111111111111',
  debt_account_id: DEBT,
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

const summary = (over: Record<string, unknown> = {}) => ({
  principal_paid: '500.0000',
  interest_paid: '30.0000',
  fee_paid: '10.0000',
  total_paid: '540.0000',
  source_currency: 'RON',
  source_currency_count: 1,
  principal_paid_debt: '500.0000',
  debt_currency: 'RON',
  scheduled_fulfilled_count: 1,
  payment_count: 1,
  archived_count: 0,
  ...over,
})

beforeEach(() => {
  captured.calls = []
  captured.data = null
  captured.error = null
})

describe('listDebtPaymentsPage — what the client sends', () => {
  it('calls the per-debt RPC, never a household-wide table read', async () => {
    captured.data = []
    await listDebtPaymentsPage(HOUSEHOLD, DEBT)
    expect(captured.calls).toHaveLength(1)
    expect(callAt().fn).toBe('list_debt_payments_page')
    expect(callAt().args.p_household_id).toBe(HOUSEHOLD)
    expect(callAt().args.p_debt_account_id).toBe(DEBT)
  })

  it('asks for the default page size, which is the one the module publishes', async () => {
    captured.data = []
    await listDebtPaymentsPage(HOUSEHOLD, DEBT)
    expect(callAt().args.p_limit).toBe(DEBT_PAYMENTS_PAGE_LIMIT)
  })

  it('sends an ABSENT cursor as three explicit nulls on page 1', async () => {
    captured.data = []
    await listDebtPaymentsPage(HOUSEHOLD, DEBT)
    const { args } = callAt()
    expect(args.p_cursor_payment_date).toBeNull()
    expect(args.p_cursor_created_at).toBeNull()
    expect(args.p_cursor_id).toBeNull()
  })

  it('sends all three cursor coordinates together, never a partial position', async () => {
    captured.data = []
    await listDebtPaymentsPage(HOUSEHOLD, DEBT, {
      paymentDate: '2026-07-01',
      createdAt: '2026-07-01T09:00:00.000Z',
      id: '33333333-3333-4333-8333-333333333333',
    })
    const { args } = callAt()
    expect(args.p_cursor_payment_date).toBe('2026-07-01')
    expect(args.p_cursor_created_at).toBe('2026-07-01T09:00:00.000Z')
    expect(args.p_cursor_id).toBe('33333333-3333-4333-8333-333333333333')
  })
})

describe('listDebtPaymentsPage — reversed payments (Gate 11-b)', () => {
  it('asks for active payments only by default', async () => {
    captured.data = []
    await listDebtPaymentsPage(HOUSEHOLD, DEBT)
    expect(callAt().args.p_include_archived).toBe(false)
  })

  it('asks for them explicitly when the reader turns the toggle on', async () => {
    captured.data = []
    await listDebtPaymentsPage(HOUSEHOLD, DEBT, null, 20, true)
    expect(callAt().args.p_include_archived).toBe(true)
  })

  it('accepts a reversed row without complaint when it asked for one', async () => {
    captured.data = [row({ is_archived: true })]
    const page = await listDebtPaymentsPage(HOUSEHOLD, DEBT, null, 20, true)
    expect(page.rows[0]?.is_archived).toBe(true)
  })

  it('still refuses a row whose is_archived is not a boolean', async () => {
    captured.data = [row({ is_archived: 'yes' })]
    await expect(listDebtPaymentsPage(HOUSEHOLD, DEBT, null, 20, true)).rejects.toThrow(
      /unexpected shape/,
    )
  })
})

describe('listDebtPaymentsPage — the sentinel', () => {
  it('drops the extra row and reports truncation from it, not from a count', async () => {
    captured.data = Array.from({ length: 4 }, (_, i) =>
      row({ id: `1111111${i}-1111-4111-8111-111111111111` }),
    )
    const page = await listDebtPaymentsPage(HOUSEHOLD, DEBT, null, 3)
    expect(page.rows).toHaveLength(3)
    expect(page.loadedCount).toBe(3)
    expect(page.isTruncated).toBe(true)
  })

  it('a page that exactly fills the limit with no sentinel is COMPLETE', async () => {
    captured.data = Array.from({ length: 3 }, (_, i) =>
      row({ id: `2222222${i}-2222-4222-8222-222222222222` }),
    )
    const page = await listDebtPaymentsPage(HOUSEHOLD, DEBT, null, 3)
    expect(page.rows).toHaveLength(3)
    expect(page.isTruncated).toBe(false)
  })

  it('an empty history is not truncated', async () => {
    captured.data = []
    const page = await listDebtPaymentsPage(HOUSEHOLD, DEBT, null, 3)
    expect(page.rows).toEqual([])
    expect(page.isTruncated).toBe(false)
  })
})

describe('listDebtPaymentsPage — failure is never "never paid"', () => {
  it('rethrows the RPC error instead of returning an empty history', async () => {
    captured.error = { message: 'not a member of this household' }
    await expect(listDebtPaymentsPage(HOUSEHOLD, DEBT)).rejects.toMatchObject({
      message: 'not a member of this household',
    })
  })

  it('throws when any row has an unexpected shape rather than dropping it', async () => {
    captured.data = [row(), row({ id: 'not-a-uuid' })]
    await expect(listDebtPaymentsPage(HOUSEHOLD, DEBT)).rejects.toThrow(
      /unexpected shape/,
    )
  })

  it('throws when money arrives as a NUMBER — the F-9b-e-h-1 shape', async () => {
    captured.data = [row({ total_source_amount: 540 })]
    await expect(listDebtPaymentsPage(HOUSEHOLD, DEBT)).rejects.toThrow(
      /unexpected shape/,
    )
  })
})

describe('isDebtPaymentRow', () => {
  it('accepts a well-formed row', () => {
    expect(isDebtPaymentRow(row())).toBe(true)
  })

  it('accepts a null exchange rate and a null note', () => {
    expect(isDebtPaymentRow(row({ transfer_exchange_rate: null, notes: null }))).toBe(true)
  })

  it.each([
    ['a numeric total', { total_source_amount: 540 }],
    ['a numeric principal', { principal_source_amount: 500 }],
    ['a numeric interest', { interest_source_amount: 30 }],
    ['a numeric fee', { fee_source_amount: 10 }],
    ['a numeric debt principal', { principal_debt_amount: 500 }],
    ['a numeric exchange rate', { transfer_exchange_rate: 1 }],
  ])('rejects %s — a JSON number has already lost precision', (_label, over) => {
    expect(isDebtPaymentRow(row(over))).toBe(false)
  })

  it('rejects a payment kind the product does not have', () => {
    expect(isDebtPaymentRow(row({ payment_kind: 'refund' }))).toBe(false)
  })

  it('rejects a timestamp date where a calendar day belongs', () => {
    expect(isDebtPaymentRow(row({ payment_date: '2026-08-01T00:00:00Z' }))).toBe(false)
  })

  it('rejects a row with no created_at — no cursor could be built from it', () => {
    expect(isDebtPaymentRow(row({ created_at: '' }))).toBe(false)
  })

  it('rejects a currency that is not an ISO-4217 code', () => {
    expect(isDebtPaymentRow(row({ source_currency: 'lei' }))).toBe(false)
  })

  it.each([null, undefined, 'a string', 42, []])('rejects %p', (value) => {
    expect(isDebtPaymentRow(value)).toBe(false)
  })
})

describe('cursorAfter', () => {
  it('builds the position from the LAST row of the page', () => {
    const rows = [
      row({ id: '44444444-4444-4444-8444-444444444444', payment_date: '2026-08-02' }),
      row({ id: '55555555-5555-4555-8555-555555555555', payment_date: '2026-08-01' }),
    ]
    expect(cursorAfter(rows as DebtPaymentView[])).toEqual({
      paymentDate: '2026-08-01',
      createdAt: '2026-08-01T09:00:00.000Z',
      id: '55555555-5555-4555-8555-555555555555',
    })
  })

  it('has no position past an empty page', () => {
    expect(cursorAfter([])).toBeNull()
  })
})

describe('summarizeDebtPayments', () => {
  it('calls the aggregate RPC with the debt, so no page can affect the answer', async () => {
    captured.data = [summary()]
    await summarizeDebtPayments(HOUSEHOLD, DEBT)
    expect(callAt().fn).toBe('summarize_debt_payments')
    expect(callAt().args).toEqual({
      p_household_id: HOUSEHOLD,
      p_debt_account_id: DEBT,
    })
  })

  it('returns the money as the exact strings the database sent', async () => {
    captured.data = [summary({ total_paid: '11234.5678', principal_paid: '11200.1234' })]
    const totals = await summarizeDebtPayments(HOUSEHOLD, DEBT)
    expect(totals.totalPaid).toBe('11234.5678')
    expect(totals.principalPaid).toBe('11200.1234')
  })

  it('carries the mixed-currency verdict through instead of flattening it', async () => {
    captured.data = [summary({ source_currency: null, source_currency_count: 2 })]
    const totals = await summarizeDebtPayments(HOUSEHOLD, DEBT)
    expect(totals.sourceCurrency).toBeNull()
    expect(totals.sourceCurrencyCount).toBe(2)
  })

  it('reports reversed payments separately from the totals', async () => {
    captured.data = [summary({ archived_count: 3, payment_count: 10 })]
    const totals = await summarizeDebtPayments(HOUSEHOLD, DEBT)
    expect(totals.archivedCount).toBe(3)
    expect(totals.paymentCount).toBe(10)
  })

  it('throws when a total arrives as a NUMBER', async () => {
    captured.data = [summary({ total_paid: 540 })]
    await expect(summarizeDebtPayments(HOUSEHOLD, DEBT)).rejects.toThrow(/unexpected shape/)
  })

  it('throws when a count is not an integer', async () => {
    captured.data = [summary({ payment_count: '10' })]
    await expect(summarizeDebtPayments(HOUSEHOLD, DEBT)).rejects.toThrow(/unexpected shape/)
  })

  it('throws on an empty result rather than inventing zeros', async () => {
    captured.data = []
    await expect(summarizeDebtPayments(HOUSEHOLD, DEBT)).rejects.toThrow(/unexpected shape/)
  })

  it('rethrows the RPC error', async () => {
    captured.error = { message: 'account does not belong to this household' }
    await expect(summarizeDebtPayments(HOUSEHOLD, DEBT)).rejects.toMatchObject({
      message: 'account does not belong to this household',
    })
  })
})
