import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  archiveGoal,
  archiveInterest,
  archiveReserveEvent,
  restoreGoal,
  restoreInterest,
  restoreReserveEvent,
} from './goalsService'
import { archiveRule, restoreRule } from './recurringService'
import { archivePeriod, restorePeriod } from './budgetService'
import { archiveProfile, restoreProfile } from '@/features/reconciliation/profilesService'

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({ rpc }),
}))

describe('Gate 24 lifecycle service boundary', () => {
  beforeEach(() => {
    rpc.mockReset().mockResolvedValue({ data: null, error: null })
  })

  it.each([
    ['archive goal', archiveGoal, 'archive_savings_goal', 'p_goal_id'],
    ['restore goal', restoreGoal, 'restore_savings_goal', 'p_goal_id'],
    ['archive reserve event', archiveReserveEvent, 'archive_goal_reserve_event', 'p_event_id'],
    ['restore reserve event', restoreReserveEvent, 'restore_goal_reserve_event', 'p_event_id'],
    ['archive interest', archiveInterest, 'archive_savings_interest', 'p_event_id'],
    ['restore interest', restoreInterest, 'restore_savings_interest', 'p_event_id'],
    ['archive rule', archiveRule, 'archive_recurring_rule', 'p_rule_id'],
    ['restore rule', restoreRule, 'restore_recurring_rule', 'p_rule_id'],
    ['archive period', archivePeriod, 'archive_budget_period', 'p_period_id'],
    ['restore period', restorePeriod, 'restore_budget_period', 'p_period_id'],
    ['archive profile', archiveProfile, 'archive_statement_import_profile', 'p_profile_id'],
    ['restore profile', restoreProfile, 'restore_statement_import_profile', 'p_profile_id'],
  ] as const)('%s uses the exact checked RPC and identifier', async (_label, call, rpcName, argName) => {
    await call('gate24-id')
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith(rpcName, { [argName]: 'gate24-id' })
  })

  it('propagates a database lifecycle refusal to the UI mutation', async () => {
    const refusal = new Error('restore dependency refused')
    rpc.mockResolvedValueOnce({ data: null, error: refusal })

    await expect(restoreGoal('goal-id')).rejects.toBe(refusal)
  })
})
