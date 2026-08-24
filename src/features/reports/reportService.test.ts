import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  data: [] as unknown,
  error: null as Error | null,
  calls: [] as Array<{ name: string; args: Record<string, unknown> }>,
}))

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({
    rpc: (name: string, args: Record<string, unknown>) => {
      state.calls.push({ name, args })
      return Promise.resolve({ data: state.data, error: state.error })
    },
  }),
}))

import { getCashFlowDaily, getNetWorthDaily, getReportDataset, getSpendingByCategory } from './reportService'

const filters = {
  householdId: 'hh-1',
  dateFrom: '2026-01-01',
  dateTo: '2026-01-31',
  accountIds: ['a-1'],
  categoryIds: ['c-1'],
  currencies: ['RON'],
}

describe('Gate 27 report service', () => {
  beforeEach(() => {
    state.data = []
    state.error = null
    state.calls = []
  })

  it('sends every filter to the cash-flow RPC and preserves decimal strings', async () => {
    state.data = [{
      report_date: '2026-01-02', currency: 'RON', status: 'cleared',
      income_amount: '9007199254740993.1234', expense_amount: '0', transaction_count: 2,
    }]
    await expect(getCashFlowDaily(filters)).resolves.toEqual([{
      reportDate: '2026-01-02', currency: 'RON', status: 'cleared',
      incomeAmount: '9007199254740993.1234', expenseAmount: '0', transactionCount: 2,
    }])
    expect(state.calls).toEqual([{ name: 'get_report_cash_flow_daily', args: {
      p_household_id: 'hh-1', p_date_from: '2026-01-01', p_date_to: '2026-01-31',
      p_account_ids: ['a-1'], p_category_ids: ['c-1'], p_currencies: ['RON'],
    } }])
  })

  it('keeps category identity, source dates and status explainable', async () => {
    state.data = [{
      category_id: 'c-1', category_key: 'groceries', category_name: null,
      currency: 'RON', status: 'pending', expense_amount: '12.3400',
      transaction_count: 3, first_occurred_at: '2026-01-02', last_occurred_at: '2026-01-09',
    }]
    const rows = await getSpendingByCategory(filters)
    expect(rows[0]).toMatchObject({
      categoryId: 'c-1', categoryKey: 'groceries', categoryName: null,
      status: 'pending', expenseAmount: '12.3400', transactionCount: 3,
    })
    expect(state.calls[0]?.name).toBe('get_report_spending_by_category')
  })

  it('omits category filters from net worth and preserves per-currency rows', async () => {
    state.data = [{
      report_date: '2026-01-31', currency: 'EUR', net_worth: '-0.0001',
      account_count: 2, effect_count: 7,
    }]
    await expect(getNetWorthDaily(filters)).resolves.toEqual([{
      reportDate: '2026-01-31', currency: 'EUR', netWorth: '-0.0001',
      accountCount: 2, effectCount: 7,
    }])
    expect(state.calls).toEqual([{ name: 'get_report_net_worth_daily', args: {
      p_household_id: 'hh-1', p_date_from: '2026-01-01', p_date_to: '2026-01-31',
      p_account_ids: ['a-1'], p_currencies: ['RON'],
    } }])
  })

  it('rejects numeric money and malformed response shapes instead of rounding or emptying', async () => {
    state.data = [{
      report_date: '2026-01-02', currency: 'RON', status: 'cleared',
      income_amount: 10, expense_amount: '0', transaction_count: 1,
    }]
    await expect(getCashFlowDaily(filters)).rejects.toThrow(/income_amount must be text/)
    state.data = { rows: [] }
    await expect(getNetWorthDaily(filters)).rejects.toThrow(/unexpected shape/)
  })

  it('propagates RPC errors unchanged', async () => {
    state.error = new Error('report unavailable')
    await expect(getSpendingByCategory(filters)).rejects.toThrow('report unavailable')
  })

  it('loads the three report families as one bounded dataset', async () => {
    state.data = []
    await expect(getReportDataset(filters)).resolves.toEqual({
      cashFlow: [], spending: [], netWorth: [],
    })
    expect(state.calls.map((call) => call.name)).toEqual([
      'get_report_cash_flow_daily',
      'get_report_spending_by_category',
      'get_report_net_worth_daily',
    ])
  })
})
