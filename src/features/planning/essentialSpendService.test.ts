import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Premium 1.0 Gate 9b-e-d-b — the essential-spend read, asserted at the RPC
 * boundary.
 *
 * The SQL contract (what counts as essential, the closed window, RLS, the
 * membership refusal, the 100+ row cases) is proved against real PostgreSQL in
 * `supabase/tests/emergency_fund_essential_spend.test.sql`. Nothing here
 * re-proves it. These cover what the CLIENT owns: the exact arguments sent, the
 * shapes it refuses, and its refusal to turn a failure into a zero.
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

const { summarizeEssentialSpend } = await import('./essentialSpendService')

const WINDOW = { since: '2026-05-20', until: '2026-08-19', months: 3 }

const row = (over: Record<string, unknown> = {}) => ({
  base_currency: 'RON',
  cleared_total: '3600.0000',
  pending_total: '250.0000',
  cleared_count: 42,
  pending_count: 1,
  unconverted_count: 2,
  window_since: '2026-05-20',
  window_until: '2026-08-19',
  ...over,
})

describe('summarizeEssentialSpend', () => {
  beforeEach(() => {
    captured.calls = []
    captured.data = [row()]
    captured.error = null
  })

  it('calls the aggregate with the household and both window bounds', async () => {
    await summarizeEssentialSpend('hh-1', WINDOW)
    expect(captured.calls).toEqual([
      {
        fn: 'summarize_essential_spend',
        args: { p_household_id: 'hh-1', p_since: '2026-05-20', p_until: '2026-08-19' },
      },
    ])
  })

  it('sends the window bounds verbatim, never a derived or widened pair', async () => {
    await summarizeEssentialSpend('hh-1', { since: '2024-02-29', until: '2024-05-31', months: 3 })
    expect(captured.calls[0]!.args.p_since).toBe('2024-02-29')
    expect(captured.calls[0]!.args.p_until).toBe('2024-05-31')
  })

  it('maps every field onto the summary', async () => {
    const s = await summarizeEssentialSpend('hh-1', WINDOW)
    expect(s).toEqual({
      baseCurrency: 'RON',
      clearedTotal: '3600.0000',
      pendingTotal: '250.0000',
      clearedCount: 42,
      pendingCount: 1,
      unconvertedCount: 2,
      since: '2026-05-20',
      until: '2026-08-19',
    })
  })

  it('accepts the row unwrapped as well as inside a one-element array', async () => {
    captured.data = row()
    const s = await summarizeEssentialSpend('hh-1', WINDOW)
    expect(s.clearedTotal).toBe('3600.0000')
  })

  it('keeps money as the exact decimal string it was given', async () => {
    captured.data = [row({ cleared_total: '12345678901234.5678' })]
    const s = await summarizeEssentialSpend('hh-1', WINDOW)
    // A value no IEEE double can hold. Arriving as a string is the whole point
    // of the `::text` cast in the migration.
    expect(s.clearedTotal).toBe('12345678901234.5678')
  })

  it('REFUSES money that arrives as a number', async () => {
    // A number means PostgREST already rounded it through a double. Accepting
    // it would silently re-open exactly the hole the text cast closes.
    captured.data = [row({ cleared_total: 3600.0 })]
    await expect(summarizeEssentialSpend('hh-1', WINDOW)).rejects.toThrow(/unexpected shape/)
  })

  it('refuses a pending total that arrives as a number too', async () => {
    captured.data = [row({ pending_total: 250 })]
    await expect(summarizeEssentialSpend('hh-1', WINDOW)).rejects.toThrow(/unexpected shape/)
  })

  it('refuses a count that arrives as a string', async () => {
    captured.data = [row({ cleared_count: '42' })]
    await expect(summarizeEssentialSpend('hh-1', WINDOW)).rejects.toThrow(/unexpected shape/)
  })

  it.each([
    'base_currency', 'cleared_total', 'pending_total', 'cleared_count',
    'pending_count', 'unconverted_count', 'window_since', 'window_until',
  ])('refuses a row missing %s', async (field) => {
    const partial = row()
    delete (partial as Record<string, unknown>)[field]
    captured.data = [partial]
    await expect(summarizeEssentialSpend('hh-1', WINDOW)).rejects.toThrow(/unexpected shape/)
  })

  it('refuses an empty result rather than inventing zeros', async () => {
    // The aggregate always returns exactly one row. No row means something is
    // wrong, and "nothing spent on essentials" is a very different claim.
    captured.data = []
    await expect(summarizeEssentialSpend('hh-1', WINDOW)).rejects.toThrow(/unexpected shape/)
  })

  it('refuses a null payload', async () => {
    captured.data = null
    await expect(summarizeEssentialSpend('hh-1', WINDOW)).rejects.toThrow(/unexpected shape/)
  })

  it('propagates an RPC error instead of returning zeros', async () => {
    captured.error = { message: 'not a member of this household' }
    await expect(summarizeEssentialSpend('hh-1', WINDOW)).rejects.toMatchObject({
      message: 'not a member of this household',
    })
  })
})
