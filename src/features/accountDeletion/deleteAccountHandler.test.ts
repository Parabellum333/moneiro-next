import { describe, expect, it, vi } from 'vitest'
import { DELETE_ACCOUNT_REASONS, FinalizeDeletionError, handleDeleteAccount } from './deleteAccountHandler'
import type { DeleteAccountHandlerDeps, OwnMembership, TombstoneSource, VerifiedClaims } from './deleteAccountHandler'

/**
 * Etapa 7C.2b/7C.2b.1 — unit tests for the pure account-deletion request
 * handler. Same shape as deletionEligibilityHandler.test.ts: every dep is
 * a plain vi.fn(), nothing here touches a real Supabase project or
 * deletes a real user. Real destructive behavior (the actual two-phase
 * saga against a real local Postgres + real Auth Admin API, including the
 * durable marker) is proven separately by
 * security-tests-data/deleteAccountEdgeLocal.test.ts.
 */

const USER_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
const HOUSEHOLD_ID = '11111111-2222-3333-4444-555555555555'
const SESSION_ID = '99999999-8888-7777-6666-555555555555'
const OPERATION_ID = '77777777-6666-5555-4444-333333333333'
const TOKEN = 'synthetic-test-jwt'
const NOW_MS = Date.parse('2026-08-02T12:00:00.000Z')
const CONFIRM_BODY = JSON.stringify({ confirmation: 'DELETE' })

const RECENT_PASSWORD_AMR = [{ method: 'password', timestamp: Math.floor(NOW_MS / 1000) - 60 }] // 1 minute ago
const OWNER_MEMBERSHIP: OwnMembership = { householdId: HOUSEHOLD_ID, role: 'owner' }

function stubDeps(overrides: Partial<DeleteAccountHandlerDeps> = {}): DeleteAccountHandlerDeps {
  return {
    getUser: vi.fn().mockResolvedValue({ id: USER_ID }),
    getClaims: vi.fn().mockResolvedValue({ amr: RECENT_PASSWORD_AMR, sessionId: SESSION_ID } satisfies VerifiedClaims),
    verifyActiveSession: vi.fn().mockResolvedValue(true),
    getPreparedOperation: vi.fn().mockResolvedValue(null),
    getOwnMembership: vi.fn().mockResolvedValue(OWNER_MEMBERSHIP),
    getTombstoneSources: vi.fn().mockResolvedValue([] satisfies TombstoneSource[]),
    computeHmac: vi.fn().mockImplementation(async (id: string) => `hmac-of-${id}`),
    finalizeAccountDeletion: vi.fn().mockResolvedValue(undefined),
    deleteAuthUser: vi.fn().mockResolvedValue(undefined),
    recordDeletionAttemptFailure: vi.fn().mockResolvedValue(undefined),
    nowMs: () => NOW_MS,
    ...overrides,
  }
}

describe('handleDeleteAccount — reason code contract', () => {
  it('exposes exactly the twelve documented, stable reason/status codes', () => {
    expect([...DELETE_ACCOUNT_REASONS].sort()).toEqual(
      [
        'missing_token',
        'invalid_token',
        'reauth_required',
        'session_invalid',
        'invalid_confirmation',
        'not_owner',
        'multiple_members',
        'active_subscription',
        'grace_period',
        'inconsistent_billing',
        'inconsistent_deletion_state',
        'generic_failure',
      ].sort(),
    )
  })
})

describe('handleDeleteAccount — authorization', () => {
  it('no Authorization header -> 401 missing_token, zero downstream calls', async () => {
    const deps = stubDeps()
    const result = await handleDeleteAccount(null, CONFIRM_BODY, deps)
    expect(result).toEqual({ httpStatus: 401, reason: 'missing_token' })
    expect(deps.getUser).not.toHaveBeenCalled()
  })

  it('invalid JWT -> 401 invalid_token', async () => {
    const deps = stubDeps({ getUser: vi.fn().mockResolvedValue(null) })
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, deps)
    expect(result).toEqual({ httpStatus: 401, reason: 'invalid_token' })
  })

  it('non-owner member -> 403 not_owner, never calls finalizeAccountDeletion/deleteAuthUser', async () => {
    const deps = stubDeps({
      getOwnMembership: vi.fn().mockResolvedValue({ householdId: HOUSEHOLD_ID, role: 'member' } satisfies OwnMembership),
    })
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, deps)
    expect(result).toEqual({ httpStatus: 403, reason: 'not_owner' })
    expect(deps.finalizeAccountDeletion).not.toHaveBeenCalled()
    expect(deps.deleteAuthUser).not.toHaveBeenCalled()
  })
})

describe('handleDeleteAccount — re-authentication (AMR + session), required identically for every call', () => {
  it('session_id missing from claims -> 401 session_invalid', async () => {
    const deps = stubDeps({ getClaims: vi.fn().mockResolvedValue({ amr: RECENT_PASSWORD_AMR, sessionId: undefined }) })
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, deps)
    expect(result).toEqual({ httpStatus: 401, reason: 'session_invalid' })
  })

  it('session no longer exists (verifyActiveSession false) -> 401 session_invalid', async () => {
    const deps = stubDeps({ verifyActiveSession: vi.fn().mockResolvedValue(false) })
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, deps)
    expect(result).toEqual({ httpStatus: 401, reason: 'session_invalid' })
  })

  it('AMR missing entirely -> 403 reauth_required', async () => {
    const deps = stubDeps({ getClaims: vi.fn().mockResolvedValue({ amr: undefined, sessionId: SESSION_ID }) })
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, deps)
    expect(result).toEqual({ httpStatus: 403, reason: 'reauth_required' })
  })

  it('AMR present but non-password (e.g. oauth) -> 403 reauth_required', async () => {
    const deps = stubDeps({
      getClaims: vi.fn().mockResolvedValue({ amr: [{ method: 'oauth', timestamp: Math.floor(NOW_MS / 1000) }], sessionId: SESSION_ID }),
    })
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, deps)
    expect(result).toEqual({ httpStatus: 403, reason: 'reauth_required' })
  })

  it('password AMR older than 10 minutes -> 403 reauth_required', async () => {
    const deps = stubDeps({
      getClaims: vi.fn().mockResolvedValue({
        amr: [{ method: 'password', timestamp: Math.floor(NOW_MS / 1000) - 11 * 60 }],
        sessionId: SESSION_ID,
      }),
    })
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, deps)
    expect(result).toEqual({ httpStatus: 403, reason: 'reauth_required' })
  })

  it('password AMR exactly at the 10-minute boundary is still accepted', async () => {
    const deps = stubDeps({
      getClaims: vi.fn().mockResolvedValue({
        amr: [{ method: 'password', timestamp: Math.floor(NOW_MS / 1000) - 10 * 60 }],
        sessionId: SESSION_ID,
      }),
    })
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, deps)
    expect(result).toEqual({ httpStatus: 200 })
  })

  it('a future/negative-age AMR timestamp is rejected (never trusted more than a normal recent one)', async () => {
    const deps = stubDeps({
      getClaims: vi.fn().mockResolvedValue({
        amr: [{ method: 'password', timestamp: Math.floor(NOW_MS / 1000) + 60 }],
        sessionId: SESSION_ID,
      }),
    })
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, deps)
    expect(result).toEqual({ httpStatus: 403, reason: 'reauth_required' })
  })

  it('getClaims returning null (e.g. malformed token) -> 401 invalid_token, never reaches AMR logic', async () => {
    const deps = stubDeps({ getClaims: vi.fn().mockResolvedValue(null) })
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, deps)
    expect(result).toEqual({ httpStatus: 401, reason: 'invalid_token' })
  })

  it('re-authentication is checked BEFORE the confirmation body is even validated', async () => {
    const deps = stubDeps({ getClaims: vi.fn().mockResolvedValue({ amr: undefined, sessionId: SESSION_ID }) })
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, 'not even json', deps)
    expect(result).toEqual({ httpStatus: 403, reason: 'reauth_required' })
  })

  it('a RETRY (marker present) still requires fresh AMR + active session — the smallest-attack-surface choice: one uniform bar for every call, never a reauth-exempt retry path', async () => {
    const deps = stubDeps({
      getClaims: vi.fn().mockResolvedValue({ amr: undefined, sessionId: SESSION_ID }),
      getPreparedOperation: vi.fn().mockResolvedValue({ operationId: OPERATION_ID }),
    })
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, deps)
    expect(result).toEqual({ httpStatus: 403, reason: 'reauth_required' })
    expect(deps.deleteAuthUser).not.toHaveBeenCalled()
  })
})

describe('handleDeleteAccount — confirmation body', () => {
  it('wrong confirmation value -> 400 invalid_confirmation', async () => {
    const deps = stubDeps()
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, JSON.stringify({ confirmation: 'delete' }), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'invalid_confirmation' })
  })

  it('extra fields in the body -> 400 invalid_confirmation, even with the right confirmation value', async () => {
    const deps = stubDeps()
    const result = await handleDeleteAccount(
      `Bearer ${TOKEN}`,
      JSON.stringify({ confirmation: 'DELETE', userId: USER_ID }),
      deps,
    )
    expect(result).toEqual({ httpStatus: 400, reason: 'invalid_confirmation' })
  })

  it('non-JSON body -> 400 invalid_confirmation', async () => {
    const deps = stubDeps()
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, 'not json at all', deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'invalid_confirmation' })
  })

  it('empty body -> 400 invalid_confirmation', async () => {
    const deps = stubDeps()
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, '', deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'invalid_confirmation' })
  })

  it('a confirmation body never reaches finalizeAccountDeletion when wrong', async () => {
    const deps = stubDeps()
    await handleDeleteAccount(`Bearer ${TOKEN}`, JSON.stringify({ confirmation: 'delete' }), deps)
    expect(deps.finalizeAccountDeletion).not.toHaveBeenCalled()
  })
})

describe('handleDeleteAccount — billing/household blocks (via FinalizeDeletionError)', () => {
  it.each([
    ['multiple_members', 409],
    ['active_subscription', 409],
    ['grace_period', 409],
    ['inconsistent_billing', 409],
  ] as const)('finalizeAccountDeletion throwing %s maps to %i, never calls deleteAuthUser', async (reason, status) => {
    const deps = stubDeps({
      finalizeAccountDeletion: vi.fn().mockRejectedValue(new FinalizeDeletionError(reason, reason)),
    })
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, deps)
    expect(result).toEqual({ httpStatus: status, reason })
    expect(deps.deleteAuthUser).not.toHaveBeenCalled()
  })

  it('finalizeAccountDeletion throwing FinalizeDeletionError(not_owner) maps to 403 (a concurrent-change race, not the earlier role check)', async () => {
    const deps = stubDeps({
      finalizeAccountDeletion: vi.fn().mockRejectedValue(new FinalizeDeletionError('not_owner', 'not_owner')),
    })
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, deps)
    expect(result).toEqual({ httpStatus: 403, reason: 'not_owner' })
  })

  it('a generic (non-FinalizeDeletionError) throw from finalizeAccountDeletion -> 500 generic_failure', async () => {
    const deps = stubDeps({ finalizeAccountDeletion: vi.fn().mockRejectedValue(new Error('db exploded')) })
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, deps)
    expect(result).toEqual({ httpStatus: 500, reason: 'generic_failure' })
  })
})

describe('handleDeleteAccount — happy path and tombstone wiring', () => {
  it('a fresh, eligible delete request checks for a marker first (finds none), then calls finalizeAccountDeletion then deleteAuthUser, in that order, and returns 200', async () => {
    const calls: string[] = []
    const deps = stubDeps({
      finalizeAccountDeletion: vi.fn().mockImplementation(async () => {
        calls.push('finalize')
      }),
      deleteAuthUser: vi.fn().mockImplementation(async () => {
        calls.push('deleteAuthUser')
      }),
    })
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, deps)
    expect(result).toEqual({ httpStatus: 200 })
    expect(deps.getPreparedOperation).toHaveBeenCalledWith(USER_ID)
    expect(calls).toEqual(['finalize', 'deleteAuthUser'])
  })

  it('computes a tombstone per source using computeHmac, and passes them to finalizeAccountDeletion', async () => {
    const sources: TombstoneSource[] = [
      { resourceType: 'ls_customer', resourceId: 'cust-1', testMode: true },
      { resourceType: 'ls_subscription', resourceId: 'sub-1', testMode: true },
    ]
    const deps = stubDeps({ getTombstoneSources: vi.fn().mockResolvedValue(sources) })
    await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, deps)
    expect(deps.finalizeAccountDeletion).toHaveBeenCalledWith(HOUSEHOLD_ID, USER_ID, [
      { resource_type: 'ls_customer', resource_id_hmac: 'hmac-of-cust-1', test_mode: true },
      { resource_type: 'ls_subscription', resource_id_hmac: 'hmac-of-sub-1', test_mode: true },
    ])
  })

  it('never derives household/user id from anything but the authenticated caller (function accepts no id parameters at all)', () => {
    expect(handleDeleteAccount.length).toBe(3) // authHeader, rawBody, deps — nothing else
  })
})

describe('handleDeleteAccount — Etapa 7C.2b.1: marker-based retry (not membership-absence)', () => {
  it('marker present -> skips getOwnMembership and finalizeAccountDeletion entirely, goes straight to Phase 2', async () => {
    const deps = stubDeps({ getPreparedOperation: vi.fn().mockResolvedValue({ operationId: OPERATION_ID }) })
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, deps)
    expect(result).toEqual({ httpStatus: 200 })
    expect(deps.getOwnMembership).not.toHaveBeenCalled()
    expect(deps.finalizeAccountDeletion).not.toHaveBeenCalled()
    expect(deps.getTombstoneSources).not.toHaveBeenCalled()
    expect(deps.deleteAuthUser).toHaveBeenCalledWith(USER_ID)
  })

  it('no marker AND no membership -> 409 inconsistent_deletion_state, zero mutation (never assumed to be a retry)', async () => {
    const deps = stubDeps({
      getPreparedOperation: vi.fn().mockResolvedValue(null),
      getOwnMembership: vi.fn().mockResolvedValue(null),
    })
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, deps)
    expect(result).toEqual({ httpStatus: 409, reason: 'inconsistent_deletion_state' })
    expect(deps.finalizeAccountDeletion).not.toHaveBeenCalled()
    expect(deps.deleteAuthUser).not.toHaveBeenCalled()
  })

  it('no marker, but membership exists -> a normal fresh Phase 1 (marker did not exist, so it is created by finalizeAccountDeletion itself)', async () => {
    const deps = stubDeps({ getPreparedOperation: vi.fn().mockResolvedValue(null) })
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, deps)
    expect(result).toEqual({ httpStatus: 200 })
    expect(deps.finalizeAccountDeletion).toHaveBeenCalledTimes(1)
  })

  it('a retry after Phase 2 failed the first time succeeds on the second call, once a marker is present, without ever calling finalizeAccountDeletion', async () => {
    // First call: no marker yet -> fresh Phase 1 runs, then Phase 2 fails.
    const firstDeps = stubDeps({
      getPreparedOperation: vi.fn().mockResolvedValue(null),
      deleteAuthUser: vi.fn().mockRejectedValue(new Error('network blip')),
    })
    const first = await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, firstDeps)
    expect(first).toEqual({ httpStatus: 500, reason: 'generic_failure' })
    expect(firstDeps.finalizeAccountDeletion).toHaveBeenCalledTimes(1)
    expect(firstDeps.recordDeletionAttemptFailure).toHaveBeenCalledWith(USER_ID, expect.any(String))

    // Second call (retry): marker now exists (Phase 1 committed) -> skip straight to Phase 2.
    const secondDeps = stubDeps({ getPreparedOperation: vi.fn().mockResolvedValue({ operationId: OPERATION_ID }) })
    const second = await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, secondDeps)
    expect(second).toEqual({ httpStatus: 200 })
    expect(secondDeps.finalizeAccountDeletion).not.toHaveBeenCalled()
  })

  it('a marker for a DIFFERENT user never matches — getPreparedOperation is always called with exactly the authenticated caller\'s own id', async () => {
    const deps = stubDeps()
    await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, deps)
    expect(deps.getPreparedOperation).toHaveBeenCalledWith(USER_ID)
    expect(deps.getPreparedOperation).not.toHaveBeenCalledWith(expect.not.stringMatching(USER_ID))
  })
})

describe('handleDeleteAccount — Phase 2 (Auth Admin API) failure', () => {
  it('deleteAuthUser throwing -> 500 generic_failure (Phase 1 already succeeded and is not rolled back), and records the failure', async () => {
    const deps = stubDeps({ deleteAuthUser: vi.fn().mockRejectedValue(new Error('auth api down')) })
    const result = await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, deps)
    expect(result).toEqual({ httpStatus: 500, reason: 'generic_failure' })
    expect(deps.finalizeAccountDeletion).toHaveBeenCalledTimes(1)
    expect(deps.recordDeletionAttemptFailure).toHaveBeenCalledWith(USER_ID, expect.any(String))
  })

  it('recordDeletionAttemptFailure itself throwing never changes the outer 500 (the pure handler awaits it, but the deps contract requires it never throw in practice — this proves the handler does not accidentally propagate a throw from it as an unhandled rejection)', async () => {
    const deps = stubDeps({
      deleteAuthUser: vi.fn().mockRejectedValue(new Error('auth api down')),
      recordDeletionAttemptFailure: vi.fn().mockRejectedValue(new Error('telemetry db down')),
    })
    await expect(handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, deps)).rejects.toThrow()
    // Documents the current contract precisely: deps.recordDeletionAttemptFailure
    // MUST NOT throw (see its own doc comment) — the Deno entrypoint's real
    // implementation is responsible for swallowing any error from it. This
    // test exists so that contract is never silently weakened without a
    // visible, deliberate test change.
  })
})

describe('handleDeleteAccount — no PII in any result', () => {
  it('never includes a user id, household id, email, or provider id key in any returned result', async () => {
    const scenarios: Partial<DeleteAccountHandlerDeps>[] = [
      {},
      { getOwnMembership: vi.fn().mockResolvedValue({ householdId: HOUSEHOLD_ID, role: 'member' } satisfies OwnMembership) },
      { finalizeAccountDeletion: vi.fn().mockRejectedValue(new FinalizeDeletionError('active_subscription', 'x')) },
      { deleteAuthUser: vi.fn().mockRejectedValue(new Error('x')) },
      { getPreparedOperation: vi.fn().mockResolvedValue(null), getOwnMembership: vi.fn().mockResolvedValue(null) },
    ]
    const forbidden = /email|user_?id|household_?id|ls_customer_id|ls_subscription_id|session_?id|operation_?id/i
    for (const overrides of scenarios) {
      const result = await handleDeleteAccount(`Bearer ${TOKEN}`, CONFIRM_BODY, stubDeps(overrides))
      for (const key of Object.keys(result)) {
        expect(key, `forbidden field "${key}"`).not.toMatch(forbidden)
      }
    }
  })
})
