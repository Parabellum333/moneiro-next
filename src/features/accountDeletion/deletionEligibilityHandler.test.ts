import { describe, expect, it, vi } from 'vitest'
import { DELETION_ELIGIBILITY_REASONS, handleDeletionEligibility } from './deletionEligibilityHandler'
import type { DeletionEligibilityHandlerDeps, EntitlementsSnapshot, OwnMembership } from './deletionEligibilityHandler'

/**
 * Etapa 7C.2a — unit tests for the pure account-deletion ELIGIBILITY
 * handler. Same shape as exportHandler.test.ts: every dep is a plain
 * vi.fn(), nothing here touches a real Supabase project. Real RLS
 * cross-household isolation is proven separately by
 * supabase/tests/account_deletion_eligibility_rls.test.sql. What these
 * tests prove is the handler's OWN policy logic (docs/data-lifecycle.md
 * § 8.2's approved decision).
 */

const USER_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
const HOUSEHOLD_ID = '11111111-2222-3333-4444-555555555555'
const TOKEN = 'synthetic-test-jwt'
const OWNER_MEMBERSHIP: OwnMembership = { householdId: HOUSEHOLD_ID, role: 'owner' }

function freeEntitlements(): EntitlementsSnapshot {
  return { plan: 'free', status: null, effectiveUntil: null }
}

function stubDeps(overrides: Partial<DeletionEligibilityHandlerDeps> = {}): DeletionEligibilityHandlerDeps {
  return {
    getUser: vi.fn().mockResolvedValue({ id: USER_ID }),
    getOwnMembership: vi.fn().mockResolvedValue(OWNER_MEMBERSHIP),
    getMemberCount: vi.fn().mockResolvedValue(1),
    getEntitlements: vi.fn().mockResolvedValue(freeEntitlements()),
    ...overrides,
  }
}

describe('handleDeletionEligibility — reason code contract (stable for a future re-authentication step)', () => {
  it('exposes exactly the seven documented, stable, PII-free reason codes', () => {
    // Locks the contract docs/data-lifecycle.md § 4 promises a future
    // re-authentication/step-up gate will layer on top of, without
    // changing — see that doc's "Every irreversible action requires
    // recent re-authentication" section.
    expect([...DELETION_ELIGIBILITY_REASONS].sort()).toEqual(
      [
        'active_subscription',
        'eligible',
        'entitlement_unavailable',
        'grace_period',
        'inconsistent_billing',
        'multiple_members',
        'not_owner',
      ].sort(),
    )
  })
})

describe('handleDeletionEligibility — auth', () => {
  it('returns 401 missing_token when there is no Authorization header', async () => {
    const result = await handleDeletionEligibility(null, stubDeps())
    expect(result).toEqual({ httpStatus: 401, reason: 'missing_token' })
  })

  it('returns 401 invalid_token when the JWT does not resolve to a user', async () => {
    const deps = stubDeps({ getUser: vi.fn().mockResolvedValue(null) })
    const result = await handleDeletionEligibility(`Bearer ${TOKEN}`, deps)
    expect(result).toEqual({ httpStatus: 401, reason: 'invalid_token' })
  })

  it('never calls getOwnMembership/getEntitlements/getMemberCount when the JWT is invalid', async () => {
    const deps = stubDeps({ getUser: vi.fn().mockResolvedValue(null) })
    await handleDeletionEligibility(`Bearer ${TOKEN}`, deps)
    expect(deps.getOwnMembership).not.toHaveBeenCalled()
    expect(deps.getEntitlements).not.toHaveBeenCalled()
    expect(deps.getMemberCount).not.toHaveBeenCalled()
  })
})

describe('handleDeletionEligibility — policy: eligible', () => {
  it('owner, Free plan, no subscription at all → eligible', async () => {
    const deps = stubDeps({ getEntitlements: vi.fn().mockResolvedValue(freeEntitlements()) })
    const result = await handleDeletionEligibility(`Bearer ${TOKEN}`, deps)
    expect(result).toMatchObject({ httpStatus: 200, eligible: true, reason: 'eligible', plan: 'free' })
  })

  it('owner, expired subscription that the RPC already resolved to Free → eligible', async () => {
    const deps = stubDeps({
      getEntitlements: vi.fn().mockResolvedValue({ plan: 'free', status: 'expired', effectiveUntil: null }),
    })
    const result = await handleDeletionEligibility(`Bearer ${TOKEN}`, deps)
    expect(result).toMatchObject({ eligible: true, reason: 'eligible', plan: 'free' })
  })

  it('owner, cancelled but past its grace period (RPC already resolved to Free) → eligible', async () => {
    const deps = stubDeps({
      getEntitlements: vi.fn().mockResolvedValue({ plan: 'free', status: 'cancelled', effectiveUntil: null }),
    })
    const result = await handleDeletionEligibility(`Bearer ${TOKEN}`, deps)
    expect(result).toMatchObject({ eligible: true, reason: 'eligible', plan: 'free' })
  })

  it('owner, access_revoked_at set (RPC already resolved to Free, coherent with the RPC output alone) → eligible', async () => {
    // The handler never reads access_revoked_at directly — it trusts
    // get_household_entitlements()'s own resolved plan, exactly as
    // instructed ("Nu duplica o matrice de statusuri care poate diverge").
    const deps = stubDeps({
      getEntitlements: vi.fn().mockResolvedValue({ plan: 'free', status: 'active', effectiveUntil: null }),
    })
    const result = await handleDeletionEligibility(`Bearer ${TOKEN}`, deps)
    expect(result).toMatchObject({ eligible: true, reason: 'eligible', plan: 'free' })
  })
})

describe('handleDeletionEligibility — policy: blocked by an active/effective subscription', () => {
  it('status active → blocked, active_subscription', async () => {
    const deps = stubDeps({
      getEntitlements: vi.fn().mockResolvedValue({ plan: 'pro', status: 'active', effectiveUntil: null }),
    })
    const result = await handleDeletionEligibility(`Bearer ${TOKEN}`, deps)
    expect(result).toMatchObject({ eligible: false, reason: 'active_subscription', plan: 'pro', subscriptionStatus: 'active' })
  })

  it('status on_trial → blocked, active_subscription', async () => {
    const deps = stubDeps({
      getEntitlements: vi.fn().mockResolvedValue({ plan: 'pro', status: 'on_trial', effectiveUntil: null }),
    })
    const result = await handleDeletionEligibility(`Bearer ${TOKEN}`, deps)
    expect(result).toMatchObject({ eligible: false, reason: 'active_subscription', plan: 'pro' })
  })

  it('status past_due → blocked, active_subscription', async () => {
    const deps = stubDeps({
      getEntitlements: vi.fn().mockResolvedValue({ plan: 'pro', status: 'past_due', effectiveUntil: null }),
    })
    const result = await handleDeletionEligibility(`Bearer ${TOKEN}`, deps)
    expect(result).toMatchObject({ eligible: false, reason: 'active_subscription', plan: 'pro' })
  })

  it('status paused with plan still pro → blocked, active_subscription', async () => {
    const deps = stubDeps({
      getEntitlements: vi.fn().mockResolvedValue({ plan: 'pro', status: 'paused', effectiveUntil: null }),
    })
    const result = await handleDeletionEligibility(`Bearer ${TOKEN}`, deps)
    expect(result).toMatchObject({ eligible: false, reason: 'active_subscription', plan: 'pro' })
  })

  it('cancelled WITH a future effective_until (grace period) → blocked, grace_period, date surfaced', async () => {
    const deps = stubDeps({
      getEntitlements: vi
        .fn()
        .mockResolvedValue({ plan: 'pro', status: 'cancelled', effectiveUntil: '2026-09-01T00:00:00.000Z' }),
    })
    const result = await handleDeletionEligibility(`Bearer ${TOKEN}`, deps)
    expect(result).toMatchObject({
      eligible: false,
      reason: 'grace_period',
      plan: 'pro',
      subscriptionStatus: 'cancelled',
      effectiveUntil: '2026-09-01T00:00:00.000Z',
    })
  })
})

describe('handleDeletionEligibility — policy: household composition', () => {
  it('owner with more than one household member → blocked, multiple_members', async () => {
    const deps = stubDeps({ getMemberCount: vi.fn().mockResolvedValue(2) })
    const result = await handleDeletionEligibility(`Bearer ${TOKEN}`, deps)
    expect(result).toMatchObject({ eligible: false, reason: 'multiple_members', memberCount: 2 })
  })

  it('non-owner (member role) → blocked, not_owner, and member count is never even queried', async () => {
    const deps = stubDeps({
      getOwnMembership: vi.fn().mockResolvedValue({ householdId: HOUSEHOLD_ID, role: 'member' } satisfies OwnMembership),
    })
    const result = await handleDeletionEligibility(`Bearer ${TOKEN}`, deps)
    expect(result).toMatchObject({ eligible: false, reason: 'not_owner' })
    expect(deps.getMemberCount).not.toHaveBeenCalled()
  })

  it('non-owner (viewer role) → blocked, not_owner', async () => {
    const deps = stubDeps({
      getOwnMembership: vi.fn().mockResolvedValue({ householdId: HOUSEHOLD_ID, role: 'viewer' } satisfies OwnMembership),
    })
    const result = await handleDeletionEligibility(`Bearer ${TOKEN}`, deps)
    expect(result).toMatchObject({ eligible: false, reason: 'not_owner' })
  })
})

describe('handleDeletionEligibility — fail-closed', () => {
  it('billing shape is inconsistent (unrecognized plan value) → fail-closed, inconsistent_billing, never eligible', async () => {
    const deps = stubDeps({
      getEntitlements: vi.fn().mockResolvedValue({ plan: 'enterprise', status: null, effectiveUntil: null } as unknown as EntitlementsSnapshot),
    })
    const result = await handleDeletionEligibility(`Bearer ${TOKEN}`, deps)
    expect(result).toMatchObject({ eligible: false, reason: 'inconsistent_billing' })
  })

  it('billing shape is inconsistent (unrecognized status value) → fail-closed, inconsistent_billing', async () => {
    const deps = stubDeps({
      getEntitlements: vi.fn().mockResolvedValue({ plan: 'pro', status: 'weird_unknown_status', effectiveUntil: null }),
    })
    const result = await handleDeletionEligibility(`Bearer ${TOKEN}`, deps)
    expect(result).toMatchObject({ eligible: false, reason: 'inconsistent_billing' })
  })

  it('entitlements RPC throws → fail-closed, entitlement_unavailable, requiresSupport true', async () => {
    const deps = stubDeps({ getEntitlements: vi.fn().mockRejectedValue(new Error('rpc failed')) })
    const result = await handleDeletionEligibility(`Bearer ${TOKEN}`, deps)
    expect(result).toMatchObject({ eligible: false, reason: 'entitlement_unavailable', requiresSupport: true })
  })

  it('member-count read throws (owner path) → fail-closed, entitlement_unavailable', async () => {
    const deps = stubDeps({ getMemberCount: vi.fn().mockRejectedValue(new Error('count failed')) })
    const result = await handleDeletionEligibility(`Bearer ${TOKEN}`, deps)
    expect(result).toMatchObject({ eligible: false, reason: 'entitlement_unavailable' })
  })

  it('no household membership at all → fail-closed, entitlement_unavailable, plan null', async () => {
    const deps = stubDeps({ getOwnMembership: vi.fn().mockResolvedValue(null) })
    const result = await handleDeletionEligibility(`Bearer ${TOKEN}`, deps)
    expect(result).toMatchObject({ eligible: false, reason: 'entitlement_unavailable', plan: null })
  })

  it('never returns eligible: true on any fail-closed path', async () => {
    const failClosedDeps = [
      stubDeps({ getEntitlements: vi.fn().mockRejectedValue(new Error('x')) }),
      stubDeps({ getEntitlements: vi.fn().mockResolvedValue({ plan: 'bad', status: null, effectiveUntil: null } as unknown as EntitlementsSnapshot) }),
      stubDeps({ getMemberCount: vi.fn().mockRejectedValue(new Error('x')) }),
      stubDeps({ getOwnMembership: vi.fn().mockResolvedValue(null) }),
    ]
    for (const deps of failClosedDeps) {
      const result = await handleDeletionEligibility(`Bearer ${TOKEN}`, deps)
      expect(result).toMatchObject({ eligible: false })
    }
  })
})

describe('handleDeletionEligibility — household derivation and zero mutation', () => {
  it('derives the household id solely from the authenticated user, never from any client input (function signature has no household/user id parameter)', async () => {
    const deps = stubDeps()
    // The only arguments handleDeletionEligibility itself accepts are the
    // Authorization header and the deps object — no household/user id can
    // be smuggled in through this call at all.
    expect(handleDeletionEligibility.length).toBe(2)
    await handleDeletionEligibility(`Bearer ${TOKEN}`, deps)
    expect(deps.getOwnMembership).toHaveBeenCalledWith(USER_ID)
    expect(deps.getEntitlements).toHaveBeenCalledWith(HOUSEHOLD_ID)
  })

  it('never includes a PII or billing-internal field (email/user id/household id/provider id) in any returned result, across every branch', async () => {
    const scenarios: Partial<DeletionEligibilityHandlerDeps>[] = [
      {},
      { getEntitlements: vi.fn().mockResolvedValue({ plan: 'pro', status: 'active', effectiveUntil: null }) },
      {
        getEntitlements: vi
          .fn()
          .mockResolvedValue({ plan: 'pro', status: 'cancelled', effectiveUntil: '2026-09-01T00:00:00.000Z' }),
      },
      { getMemberCount: vi.fn().mockResolvedValue(2) },
      { getOwnMembership: vi.fn().mockResolvedValue({ householdId: HOUSEHOLD_ID, role: 'member' } satisfies OwnMembership) },
      { getOwnMembership: vi.fn().mockResolvedValue(null) },
      { getEntitlements: vi.fn().mockRejectedValue(new Error('x')) },
    ]
    const forbidden = /email|user_?id|household_?id|ls_customer_id|ls_subscription_id|customer_id|subscription_id/i
    for (const overrides of scenarios) {
      const result = await handleDeletionEligibility(`Bearer ${TOKEN}`, stubDeps(overrides))
      for (const key of Object.keys(result)) {
        expect(key, `forbidden field "${key}" in result ${JSON.stringify(result)}`).not.toMatch(forbidden)
      }
    }
  })

  it('deps interface exposes no write/delete/mutation method of any kind', () => {
    const deps = stubDeps()
    const methodNames = Object.keys(deps)
    expect(methodNames).toEqual(['getUser', 'getOwnMembership', 'getMemberCount', 'getEntitlements'])
    for (const name of methodNames) {
      expect(name).not.toMatch(/delete|remove|mutate|update|insert|write/i)
    }
  })
})
