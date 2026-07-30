import { afterEach, describe, expect, it, vi } from 'vitest'

const mockRpc = vi.fn()
vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({ rpc: mockRpc }),
}))

import { getHouseholdEntitlements } from './entitlementsService'

afterEach(() => {
  vi.clearAllMocks()
})

function row(overrides: Record<string, unknown> = {}) {
  return {
    plan: 'free',
    status: null,
    effective_until: null,
    accounts_limit: 3,
    budgets_limit: 1,
    recurring_rules_limit: 5,
    goals_limit: 3,
    statement_imports_limit: 2,
    receipt_ocr_limit: 5,
    ...overrides,
  }
}

describe('getHouseholdEntitlements', () => {
  it('calls the RPC with p_household_id and maps snake_case to camelCase', async () => {
    mockRpc.mockResolvedValue({ data: [row()], error: null })
    const result = await getHouseholdEntitlements('household-1')
    expect(mockRpc).toHaveBeenCalledWith('get_household_entitlements', { p_household_id: 'household-1' })
    expect(result).toEqual({
      plan: 'free',
      status: null,
      effectiveUntil: null,
      accountsLimit: 3,
      budgetsLimit: 1,
      recurringRulesLimit: 5,
      goalsLimit: 3,
      statementImportsLimit: 2,
      receiptOcrLimit: 5,
    })
  })

  it('maps a Pro row with null limits through unchanged', async () => {
    mockRpc.mockResolvedValue({
      data: [row({ plan: 'pro', status: 'active', accounts_limit: null, budgets_limit: null, recurring_rules_limit: null, goals_limit: null, statement_imports_limit: null, receipt_ocr_limit: null })],
      error: null,
    })
    const result = await getHouseholdEntitlements('household-2')
    expect(result.plan).toBe('pro')
    expect(result.accountsLimit).toBeNull()
    expect(result.receiptOcrLimit).toBeNull()
  })

  it('carries effective_until through for a cancelled Pro household', async () => {
    mockRpc.mockResolvedValue({
      data: [row({ plan: 'pro', status: 'cancelled', effective_until: '2026-08-15T00:00:00Z' })],
      error: null,
    })
    const result = await getHouseholdEntitlements('household-3')
    expect(result.status).toBe('cancelled')
    expect(result.effectiveUntil).toBe('2026-08-15T00:00:00Z')
  })

  it('fails closed to free when the database returns an unrecognized plan string', async () => {
    mockRpc.mockResolvedValue({ data: [row({ plan: 'enterprise' })], error: null })
    const result = await getHouseholdEntitlements('household-4')
    expect(result.plan).toBe('free')
  })

  it('throws when the RPC itself errors', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'permission denied' } })
    await expect(getHouseholdEntitlements('household-5')).rejects.toBeTruthy()
  })

  it('throws when the RPC returns zero rows (household with no snapshot)', async () => {
    mockRpc.mockResolvedValue({ data: [], error: null })
    await expect(getHouseholdEntitlements('household-6')).rejects.toThrow('get_household_entitlements returned no row')
  })
})
