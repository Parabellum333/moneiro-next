import { beforeEach, describe, expect, it, vi } from 'vitest'

const captured = vi.hoisted(() => ({
  calls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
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

const service = await import('./planningHistoryService')
const { PLANNING_HISTORY_PAGE_LIMIT } = await import('./planningHistory')

const HH = 'household-1'
const PARENT = 'parent-1'
const rate = (id: string, parent = 'debt_detail_id') => ({
  id, [parent]: PARENT, effective_from: '2026-08-01', annual_rate: '4.250000',
  source: 'contract', note: null,
})
const reserve = (id: string) => ({
  id, goal_id: PARENT, account_id: 'account-1', event_type: 'reserve',
  amount: '10.0000', currency: 'RON', occurred_at: '2026-08-01', note: null,
  is_archived: false, created_at: '2026-08-01T10:00:00Z',
})
const interest = (id: string) => ({
  id, savings_account_id: PARENT, event_date: '2026-08-01', currency: 'RON',
  gross_amount: '10.0000', withholding_amount: '1.0000', fee_amount: '2.0000',
  net_amount: '7.0000', note: null, is_archived: false,
  created_at: '2026-08-01T10:00:00Z',
})

beforeEach(() => {
  captured.calls = []
  captured.data = []
  captured.error = null
})

describe('planning history page services', () => {
  it('uses per-parent RPCs with a bounded default and explicit null cursors', async () => {
    await service.listDebtRatePeriodsPage(HH, PARENT)
    await service.listGoalReserveEventsPage(HH, PARENT)
    await service.listSavingsInterestEventsPage(HH, PARENT)
    await service.listSavingsRatePeriodsPage(HH, PARENT)

    expect(captured.calls.map((c) => c.fn)).toEqual([
      'list_debt_rate_periods_page',
      'list_goal_reserve_events_page',
      'list_savings_interest_events_page',
      'list_savings_rate_periods_page',
    ])
    expect(captured.calls.every((c) => c.args.p_limit === PLANNING_HISTORY_PAGE_LIMIT)).toBe(true)
    expect(captured.calls.every((c) => c.args.p_cursor_id === null)).toBe(true)
  })

  it('sends every event cursor coordinate together', async () => {
    await service.listGoalReserveEventsPage(HH, PARENT, {
      date: '2026-07-01', createdAt: '2026-07-01T12:00:00Z', id: 'event-2',
    })
    expect(captured.calls[0]?.args).toMatchObject({
      p_cursor_occurred_at: '2026-07-01',
      p_cursor_created_at: '2026-07-01T12:00:00Z',
      p_cursor_id: 'event-2',
    })
  })

  it('drops the sentinel and exposes measured truncation', async () => {
    captured.data = [rate('r1'), rate('r2'), rate('sentinel')]
    const page = await service.listDebtRatePeriodsPage(HH, PARENT, null, 2)
    expect(page.rows.map((row) => row.id)).toEqual(['r1', 'r2'])
    expect(page.isTruncated).toBe(true)
  })

  it('accepts exact decimal strings and rejects JSON numbers', async () => {
    captured.data = [reserve('r1')]
    await expect(service.listGoalReserveEventsPage(HH, PARENT)).resolves.toMatchObject({ loadedCount: 1 })
    captured.data = [{ ...reserve('r1'), amount: 10 }]
    await expect(service.listGoalReserveEventsPage(HH, PARENT)).rejects.toThrow(/unexpected shape/)

    captured.data = [interest('i1')]
    await expect(service.listSavingsInterestEventsPage(HH, PARENT)).resolves.toMatchObject({ loadedCount: 1 })
    captured.data = [{ ...interest('i1'), net_amount: 7 }]
    await expect(service.listSavingsInterestEventsPage(HH, PARENT)).rejects.toThrow(/unexpected shape/)
  })

  it('rethrows failures instead of turning them into empty histories', async () => {
    captured.error = { message: 'not a member of this household' }
    await expect(service.listSavingsInterestEventsPage(HH, PARENT)).rejects.toMatchObject({
      message: 'not a member of this household',
    })
  })
})

describe('whole-history summaries', () => {
  it('uses aggregate RPCs that have no page argument', async () => {
    captured.data = [{
      savings_account_id: 'account-1', currency: 'RON', gross_amount: '10.0000',
      withholding_amount: '1.0000', fee_amount: '2.0000', net_amount: '7.0000', event_count: 1,
    }]
    const totals = await service.summarizeSavingsInterest(HH)
    expect(totals[0]?.net_amount).toBe('7.0000')
    expect(captured.calls[0]).toEqual({
      fn: 'summarize_savings_interest', args: { p_household_id: HH },
    })
    expect(captured.calls[0]?.args).not.toHaveProperty('p_limit')
  })

  it('preserves signed goal/account totals as exact strings', async () => {
    captured.data = [{ goal_id: 'goal-1', account_id: 'account-1', currency: 'RON', reserved: '-2.5000' }]
    const totals = await service.summarizeGoalAccountReserves(HH)
    expect(totals[0]?.reserved).toBe('-2.5000')
  })

  it('rejects numeric aggregate output before precision can be lost silently', async () => {
    captured.data = [{
      savings_account_id: 'account-1', currency: 'RON', gross_amount: '10.0000',
      withholding_amount: '1.0000', fee_amount: '2.0000', net_amount: 7, event_count: 1,
    }]
    await expect(service.summarizeSavingsInterest(HH)).rejects.toThrow(/unexpected shape/)
  })
})

describe('cursor construction', () => {
  it('uses the last real row, including every tiebreaker', () => {
    expect(service.reserveCursorAfter(
      [reserve('first'), reserve('last')] as Parameters<typeof service.reserveCursorAfter>[0],
    )).toEqual({
      date: '2026-08-01', createdAt: '2026-08-01T10:00:00Z', id: 'last',
    })
    expect(service.interestCursorAfter(
      [interest('last')] as Parameters<typeof service.interestCursorAfter>[0],
    )).toEqual({
      date: '2026-08-01', createdAt: '2026-08-01T10:00:00Z', id: 'last',
    })
  })
})
