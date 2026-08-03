/**
 * Etapa 7C.2b/7C.2b.1 — the pure account-deletion request handler. Same
 * architecture as `exportHandler.ts`/`deletionEligibilityHandler.ts`: all
 * I/O (JWT verification, AMR/session checks, the prepared-operation
 * marker, the household read, the tombstone HMACs, the actual destructive
 * RPC, and the Auth Admin API call) is injected, so the whole
 * orchestration is unit-testable with fake deps and no real network, real
 * Supabase project, or real user data. `supabase/functions/delete-account/
 * index.ts` imports and calls `handleDeleteAccount` directly — production
 * and `deleteAccountHandler.test.ts` run the identical function.
 *
 * ATOMICITY MODEL (see the migration's own header comment for the full,
 * empirically-proven reasoning): an idempotent TWO-PHASE saga, never a
 * single cross-system transaction (impossible — one phase is a Postgres
 * transaction, the other an external Auth Admin HTTP call).
 *   Phase 1 (`deps.finalizeAccountDeletion`): one real Postgres
 *   transaction — rechecks owner/member-count/Free-plan atomically,
 *   inserts a durable `account_deletion_operations` marker, then deletes
 *   the household (cascading every household-scoped table). Either all of
 *   it happens, or (any failed check, any error) none of it does.
 *   Phase 2 (`deps.deleteAuthUser`): the real Auth Admin API call,
 *   strictly AFTER phase 1 has already committed — never before (see the
 *   migration's own header comment for the empirical proof of why the
 *   order matters).
 *
 * Etapa 7C.2b.1 — the durable "phase 1 already done" signal is now a real,
 * explicit, unambiguous marker (`deps.getPreparedOperation`), NOT the mere
 * absence of a household for this user. The original 7C.2b design treated
 * "no household_members row" as proof of a Phase-2-only retry — but that
 * is indistinguishable from a genuinely inconsistent account that never
 * went through Phase 1 at all. The marker can only exist if Phase 1's own
 * transaction committed (it is inserted inside that same transaction, in
 * `finalize_account_deletion()`), so its presence is real proof, never a
 * guess:
 *   - Marker present -> this is a legitimate retry. Skip Phase 1 entirely
 *     (never re-run the recheck, never create duplicate tombstones).
 *     Attempt only Phase 2.
 *   - Marker absent AND no household membership either -> a genuinely
 *     inconsistent state this handler cannot safely interpret. Fail
 *     closed (`inconsistent_deletion_state`), zero mutation — never
 *     silently assumed to be a retry.
 *   - Marker absent, household membership present -> a fresh delete
 *     request. Normal Phase 1 then Phase 2.
 * Re-authentication (AMR + session) is required identically for EVERY
 * call, fresh delete or retry alike — deliberately the smallest-attack-
 * surface choice: one uniform authorization bar for this entire endpoint,
 * never a second "is this retry legitimate enough to skip re-auth" trust
 * decision. The marker's only job is to tell Phase 1 whether to run again
 * — it never weakens who is allowed to call this endpoint at all.
 */

export const DELETE_ACCOUNT_REASONS = [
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
] as const

export type DeleteAccountReason = (typeof DELETE_ACCOUNT_REASONS)[number]

export type DeleteAccountResult =
  | { httpStatus: 401; reason: 'missing_token' | 'invalid_token' | 'session_invalid' }
  | { httpStatus: 403; reason: 'reauth_required' | 'not_owner' }
  | { httpStatus: 400; reason: 'invalid_confirmation' }
  | {
      httpStatus: 409
      reason: 'multiple_members' | 'active_subscription' | 'grace_period' | 'inconsistent_billing' | 'inconsistent_deletion_state'
    }
  | { httpStatus: 500; reason: 'generic_failure' }
  | { httpStatus: 200 }

export interface AuthenticatedUser {
  id: string
}

export type HouseholdRole = 'owner' | 'admin' | 'member' | 'viewer'

export interface OwnMembership {
  householdId: string
  role: HouseholdRole
}

/** One entry of a Supabase JWT's `amr` (Authentication Methods Reference) claim. */
export interface AmrEntry {
  method: string
  /** Unix seconds, per Supabase's own JWT claim shape — NOT milliseconds. */
  timestamp: number
}

export interface VerifiedClaims {
  amr: AmrEntry[] | undefined
  sessionId: string | undefined
}

export interface TombstoneSource {
  resourceType: 'ls_customer' | 'ls_subscription'
  /** The RAW Lemon Squeezy id — never stored anywhere; only ever passed to `deps.computeHmac`. */
  resourceId: string
  testMode: boolean
}

export interface Tombstone {
  resource_type: 'ls_customer' | 'ls_subscription'
  resource_id_hmac: string
  test_mode: boolean
}

/** The specific, already-classified reason a Phase 1 recheck refused to delete — never a raw Postgres error. */
export class FinalizeDeletionError extends Error {
  readonly reason: 'not_owner' | 'multiple_members' | 'active_subscription' | 'grace_period' | 'inconsistent_billing'
  constructor(reason: FinalizeDeletionError['reason'], message: string) {
    super(message)
    this.name = 'FinalizeDeletionError'
    this.reason = reason
  }
}

export interface DeleteAccountHandlerDeps {
  /** Validates the JWT against Supabase Auth and returns the authenticated user, or null if invalid/expired. */
  getUser(jwt: string): Promise<AuthenticatedUser | null>
  /**
   * Decodes and verifies the JWT's claims (via getClaims(), which for this
   * project's HS256-signed tokens performs a real server round-trip — see
   * docs/security.md's own entry for the empirical proof). Returns null on
   * any decode/verification failure — never throws (the Deno entrypoint's
   * own implementation must catch getClaims()'s own possible synchronous
   * throw on a malformed token, confirmed empirically during this etapa's
   * own audit).
   */
  getClaims(jwt: string): Promise<VerifiedClaims | null>
  /** The session_id half of re-authentication — see verify_active_session()'s own migration comment for why getClaims()/getUser() alone cannot catch a signed-out-but-unexpired JWT. */
  verifyActiveSession(sessionId: string, userId: string): Promise<boolean>
  /** Same contract as deletionEligibilityHandler.ts's own getOwnMembership — RLS-scoped, never service_role for this specific read. */
  getOwnMembership(userId: string): Promise<OwnMembership | null>
  /**
   * Etapa 7C.2b.1 — the durable "Phase 1 already committed" marker
   * (`account_deletion_operations`, service_role-only). Non-null means
   * Phase 1 genuinely ran and committed for this exact user id — never a
   * guess from other data's absence. See this module's own doc comment.
   */
  getPreparedOperation(userId: string): Promise<{ operationId: string } | null>
  /** The household's own historical Lemon Squeezy customer/subscription ids (RAW, service_role-read) — used only to compute tombstone HMACs, never returned to the client. */
  getTombstoneSources(householdId: string): Promise<TombstoneSource[]>
  /** HMAC-SHA256 over a raw provider id, using MONEIRO_DELETION_TOMBSTONE_SECRET — the secret itself never leaves this function. */
  computeHmac(rawResourceId: string): Promise<string>
  /** PHASE 1 — see this module's own doc comment. Throws FinalizeDeletionError on a failed recheck, or a generic Error on any other failure. Also inserts the durable marker atomically, inside its own transaction. */
  finalizeAccountDeletion(householdId: string, userId: string, tombstones: Tombstone[]): Promise<void>
  /** PHASE 2 — the real Auth Admin API call. Must treat "user already deleted" (a 404-shaped outcome) as success, never an error — see this module's own doc comment on idempotent retry. */
  deleteAuthUser(userId: string): Promise<void>
  /**
   * Best-effort observability only — records a Phase 2 failure against the
   * marker (attempt_count/last_error_code). Must never throw (the Deno
   * entrypoint's own implementation is responsible for swallowing any
   * error from this call) — a failure to record telemetry must never mask
   * or change the outer 500 this handler already returns.
   */
  recordDeletionAttemptFailure(userId: string, errorCode: string): Promise<void>
  nowMs(): number
}

const REAUTH_MAX_AGE_MS = 10 * 60 * 1000

function extractBearerToken(authHeader: string | null): string | null {
  if (!authHeader) return null
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim())
  return match ? (match[1] ?? '').trim() || null : null
}

/** Exactly `{"confirmation":"DELETE"}` — no other shape, no extra fields, no other value. */
function isValidConfirmationBody(body: unknown): boolean {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false
  const keys = Object.keys(body as Record<string, unknown>)
  if (keys.length !== 1 || keys[0] !== 'confirmation') return false
  return (body as Record<string, unknown>).confirmation === 'DELETE'
}

/** A `password`-method AMR entry whose timestamp (Unix seconds) is within the last 10 minutes of `nowMs`. */
function hasRecentPasswordReauth(amr: AmrEntry[] | undefined, nowMs: number): boolean {
  if (!amr) return false
  return amr.some((entry) => {
    if (entry.method !== 'password') return false
    const ageMs = nowMs - entry.timestamp * 1000
    return ageMs >= 0 && ageMs <= REAUTH_MAX_AGE_MS
  })
}

export async function handleDeleteAccount(
  authHeader: string | null,
  rawBody: string,
  deps: DeleteAccountHandlerDeps,
): Promise<DeleteAccountResult> {
  const token = extractBearerToken(authHeader)
  if (!token) return { httpStatus: 401, reason: 'missing_token' }

  const user = await deps.getUser(token)
  if (!user) return { httpStatus: 401, reason: 'invalid_token' }

  // Re-authentication and session checks happen BEFORE anything else that
  // could touch data — including before the confirmation body is even
  // parsed (docs/data-lifecycle.md § 4: "before ANY mutation").
  const claims = await deps.getClaims(token)
  if (!claims) return { httpStatus: 401, reason: 'invalid_token' }
  if (!hasRecentPasswordReauth(claims.amr, deps.nowMs())) {
    return { httpStatus: 403, reason: 'reauth_required' }
  }
  if (!claims.sessionId) return { httpStatus: 401, reason: 'session_invalid' }
  const sessionActive = await deps.verifyActiveSession(claims.sessionId, user.id)
  if (!sessionActive) return { httpStatus: 401, reason: 'session_invalid' }

  let parsedBody: unknown
  try {
    parsedBody = JSON.parse(rawBody)
  } catch {
    return { httpStatus: 400, reason: 'invalid_confirmation' }
  }
  if (!isValidConfirmationBody(parsedBody)) return { httpStatus: 400, reason: 'invalid_confirmation' }

  // Etapa 7C.2b.1 — the durable marker, checked BEFORE membership, is the
  // real signal for "has Phase 1 already committed for this user?" — never
  // inferred from membership's absence.
  const preparedOp = await deps.getPreparedOperation(user.id)
  if (!preparedOp) {
    const membership = await deps.getOwnMembership(user.id)
    if (!membership) {
      // No marker AND no household membership: this handler cannot tell a
      // legitimate (but never-started) account apart from a genuinely
      // inconsistent one. Fail closed rather than assume either.
      return { httpStatus: 409, reason: 'inconsistent_deletion_state' }
    }
    if (membership.role !== 'owner') return { httpStatus: 403, reason: 'not_owner' }

    // PHASE 1 — a fresh delete request (no marker exists yet).
    const sources = await deps.getTombstoneSources(membership.householdId)
    const tombstones: Tombstone[] = await Promise.all(
      sources.map(async (s) => ({
        resource_type: s.resourceType,
        resource_id_hmac: await deps.computeHmac(s.resourceId),
        test_mode: s.testMode,
      })),
    )
    try {
      await deps.finalizeAccountDeletion(membership.householdId, user.id, tombstones)
    } catch (e) {
      if (e instanceof FinalizeDeletionError) {
        if (e.reason === 'not_owner') return { httpStatus: 403, reason: e.reason }
        return { httpStatus: 409, reason: e.reason }
      }
      return { httpStatus: 500, reason: 'generic_failure' }
    }
  }
  // else: a marker already exists — this is a legitimate retry after an
  // earlier Phase 2 failure. Phase 1 already committed; never re-run it,
  // never create duplicate tombstones. Proceed straight to Phase 2 —
  // idempotent by construction (deleteAuthUser must itself treat an
  // already-deleted user as success).

  try {
    await deps.deleteAuthUser(user.id)
  } catch {
    // Best-effort telemetry only — must never throw (see this handler's
    // own deps doc comment) and must never change the 500 below.
    await deps.recordDeletionAttemptFailure(user.id, 'auth_admin_api_error')
    return { httpStatus: 500, reason: 'generic_failure' }
  }

  return { httpStatus: 200 }
}
