import { beforeEach, describe, expect, it, vi } from 'vitest'

const captured = vi.hoisted(() => ({
  calls: [] as { name: string; args: Record<string, unknown> }[],
  nextError: null as unknown,
}))

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({
    rpc: (name: string, args: Record<string, unknown>) => {
      captured.calls.push({ name, args })
      return Promise.resolve({ error: captured.nextError })
    },
  }),
}))

import { archiveAccount, restoreAccount } from './accountsService'

beforeEach(() => {
  captured.calls = []
  captured.nextError = null
})

describe('account lifecycle service', () => {
  it('uses the checked archive and restore RPCs', async () => {
    await archiveAccount('account-1')
    await restoreAccount('account-1')

    expect(captured.calls).toEqual([
      { name: 'archive_account', args: { p_account_id: 'account-1' } },
      { name: 'restore_account', args: { p_account_id: 'account-1' } },
    ])
  })

  it('rethrows a lifecycle or entitlement refusal untouched', async () => {
    const refusal = { code: 'MN001', message: 'entitlement_limit_exceeded' }
    captured.nextError = refusal

    await expect(restoreAccount('account-2')).rejects.toBe(refusal)
  })
})
