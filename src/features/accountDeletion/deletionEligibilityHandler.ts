/**
 * Etapa 7C.2a — the pure account-deletion ELIGIBILITY handler. Same
 * architecture as `exportHandler.ts`/`checkoutHandler.ts`: all I/O (JWT
 * verification, the caller's own household/role lookup, the household's
 * member count, and the household's entitlements) is injected, so the
 * whole eligibility policy is unit-testable with fake deps and no real
 * network, real Supabase project, or real household data.
 * `supabase/functions/account-deletion-status/index.ts` imports and calls
 * `handleDeletionEligibility` directly — production and
 * `deletionEligibilityHandler.test.ts` run the identical function.
 *
 * This is a STRICTLY READ-ONLY status check (docs/data-lifecycle.md § 7,
 * Etapa 7C.2a) — it never deletes, disables, or mutates anything. Real
 * account/household deletion is Etapa 7C.2b, not started here.
 *
 * Policy (approved product decision, see docs/data-lifecycle.md § 8.2):
 *   1. Free plan, no current Pro access → eligible.
 *   2. Pro access currently granted (active/on_trial/past_due/paused-Pro) →
 *      blocked, reason 'active_subscription'.
 *   3. Cancelled but still inside the grace period (now < effective_until,
 *      i.e. plan is still 'pro') → blocked, reason 'grace_period', with the
 *      date the access — and the block — ends.
 *   4. Expired/unpaid/no-subscription-at-all, once the entitlements RPC
 *      resolves that to plan 'free' → eligible (this already covers a
 *      cancelled subscription PAST its grace period, since the RPC itself
 *      flips `plan` to 'free' at that point — no separate branch needed).
 *   5. More than one household member → blocked, reason 'multiple_members'
 *      (ownership transfer/leave is a future etapa; every household has
 *      exactly one member today, but the check is real, not assumed).
 *   6. Caller is not the household owner → blocked, reason 'not_owner'.
 *
 * The plan/status/grace-period mapping itself is NEVER re-derived here —
 * `deps.getEntitlements` is expected to be backed by the one sanctioned RPC
 * (`get_household_entitlements`, SECURITY DEFINER, already the single
 * source of truth every other gate in this app reads from). Duplicating
 * that matrix locally is exactly what this etapa's own instructions forbid
 * ("Nu duplica o matrice de statusuri care poate diverge.").
 */

/** The complete, closed set of reason codes this endpoint can return — never PII, always stable across releases (a future re-authentication/step-up gate reuses this same contract, see docs/data-lifecycle.md § 4). */
export const DELETION_ELIGIBILITY_REASONS = [
  'eligible',
  'active_subscription',
  'grace_period',
  'multiple_members',
  'not_owner',
  'inconsistent_billing',
  'entitlement_unavailable',
] as const

export type DeletionEligibilityReason = (typeof DELETION_ELIGIBILITY_REASONS)[number]

export interface AuthenticatedUser {
  id: string
}

export type HouseholdRole = 'owner' | 'admin' | 'member' | 'viewer'

export interface OwnMembership {
  householdId: string
  role: HouseholdRole
}

/** Mirrors get_household_entitlements()'s own return row exactly — see entitlementsService.ts's HouseholdEntitlements. Never re-derived, only consumed. */
export interface EntitlementsSnapshot {
  plan: string
  status: string | null
  effectiveUntil: string | null
}

export interface DeletionEligibilityHandlerDeps {
  /** Validates the JWT against Supabase Auth and returns the authenticated user, or null if invalid/expired. */
  getUser(jwt: string): Promise<AuthenticatedUser | null>
  /**
   * Resolves the CALLER's OWN household membership — never any other
   * user's, never from client input. RLS (`household_members_select`)
   * already restricts a caller to their own row; this is expected to be
   * backed by a plain `userClient` read, never service_role.
   */
  getOwnMembership(userId: string): Promise<OwnMembership | null>
  /**
   * Total member count of the given household. RLS structurally cannot
   * answer this for anyone but the caller's own row (`household_members_select`
   * is `user_id = auth.uid()`, not household-scoped) — this is the one
   * deliberate, minimal, service_role-backed read in this whole handler,
   * mirroring the existing `checkout-create`/`portal-link` precedent for
   * this exact table. Must never return row content, only a count.
   */
  getMemberCount(householdId: string): Promise<number>
  /** The one sanctioned entitlements read (get_household_entitlements RPC), via userClient. */
  getEntitlements(householdId: string): Promise<EntitlementsSnapshot>
}

export interface DeletionEligibilityBody {
  eligible: boolean
  reason: DeletionEligibilityReason
  /** null only in the one edge case where no household could be resolved at all (see handler body). */
  plan: 'free' | 'pro' | null
  subscriptionStatus?: string
  effectiveUntil?: string
  memberCount?: number
  requiresSupport: boolean
}

export type DeletionEligibilityResult =
  | { httpStatus: 401; reason: 'missing_token' | 'invalid_token' }
  | ({ httpStatus: 200 } & DeletionEligibilityBody)

const KNOWN_STATUSES = new Set(['on_trial', 'active', 'paused', 'past_due', 'unpaid', 'cancelled', 'expired'])

function isKnownPlan(plan: string): plan is 'free' | 'pro' {
  return plan === 'free' || plan === 'pro'
}

/** Bearer token extraction — never any other header/query-string source. Same convention as exportHandler.ts. */
function extractBearerToken(authHeader: string | null): string | null {
  if (!authHeader) return null
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim())
  return match ? (match[1] ?? '').trim() || null : null
}

function ok(body: DeletionEligibilityBody): DeletionEligibilityResult {
  return { httpStatus: 200, ...body }
}

export async function handleDeletionEligibility(
  authHeader: string | null,
  deps: DeletionEligibilityHandlerDeps,
): Promise<DeletionEligibilityResult> {
  const token = extractBearerToken(authHeader)
  if (!token) return { httpStatus: 401, reason: 'missing_token' }

  const user = await deps.getUser(token)
  if (!user) return { httpStatus: 401, reason: 'invalid_token' }

  const membership = await deps.getOwnMembership(user.id)
  if (!membership) {
    // Every authenticated user has exactly one household, created at
    // signup (ensure_personal_setup) — a missing membership row here is a
    // genuinely inconsistent state, not a normal branch. Fail closed
    // rather than guess.
    return ok({ eligible: false, reason: 'entitlement_unavailable', plan: null, requiresSupport: true })
  }

  let entitlements: EntitlementsSnapshot
  try {
    entitlements = await deps.getEntitlements(membership.householdId)
  } catch {
    return ok({ eligible: false, reason: 'entitlement_unavailable', plan: null, requiresSupport: true })
  }

  if (!isKnownPlan(entitlements.plan) || (entitlements.status !== null && !KNOWN_STATUSES.has(entitlements.status))) {
    // Deliberately diverges from entitlementsService.ts's own display-only
    // fallback (which fails closed to 'free' for a DISPLAY badge — safe,
    // since showing "Free" when unsure is harmless). For a destructive
    // gate, silently defaulting to "eligible" on an unrecognized shape
    // would be the wrong direction to fail in — this fails closed to
    // NOT eligible instead.
    return ok({ eligible: false, reason: 'inconsistent_billing', plan: null, requiresSupport: true })
  }

  if (membership.role !== 'owner') {
    return ok({
      eligible: false,
      reason: 'not_owner',
      plan: entitlements.plan,
      requiresSupport: false,
    })
  }

  let memberCount: number
  try {
    memberCount = await deps.getMemberCount(membership.householdId)
  } catch {
    return ok({ eligible: false, reason: 'entitlement_unavailable', plan: entitlements.plan, requiresSupport: true })
  }

  if (memberCount > 1) {
    return ok({
      eligible: false,
      reason: 'multiple_members',
      plan: entitlements.plan,
      memberCount,
      requiresSupport: false,
    })
  }

  if (entitlements.plan === 'pro') {
    if (entitlements.status === 'cancelled' && entitlements.effectiveUntil) {
      return ok({
        eligible: false,
        reason: 'grace_period',
        plan: 'pro',
        subscriptionStatus: entitlements.status,
        effectiveUntil: entitlements.effectiveUntil,
        memberCount,
        requiresSupport: false,
      })
    }
    return ok({
      eligible: false,
      reason: 'active_subscription',
      plan: 'pro',
      ...(entitlements.status ? { subscriptionStatus: entitlements.status } : {}),
      memberCount,
      requiresSupport: false,
    })
  }

  return ok({ eligible: true, reason: 'eligible', plan: 'free', memberCount, requiresSupport: false })
}
