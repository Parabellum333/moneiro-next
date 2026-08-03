// Etapa 7C.2b — delete-account Edge Function. verify_jwt=true (the default
// — no [functions.delete-account] section in config.toml, matching every
// other browser-facing function in this project). CORS uses the same
// MONEIRO_ALLOWED_ORIGINS allowlist convention as export-household/
// checkout-create/portal-link/account-deletion-status.
//
// This is the REAL, DESTRUCTIVE endpoint 7C.2a's read-only eligibility
// gate exists in front of. See the migration this function calls into
// (20260802093606_add_account_deletion_backend.sql) for the full,
// empirically-proven safe-delete-order and atomicity reasoning — this file
// only orchestrates: re-authentication/session checks, reading the
// household's own historical Lemon Squeezy ids (to hash into tombstones),
// calling the atomic Phase 1 RPC, and then — strictly afterward, never
// before — calling the real Auth Admin API for Phase 2.
//
// Two Supabase clients, deliberately unequal in privilege, same pattern as
// account-deletion-status:
//  - `userClient` (anon key + the caller's own forwarded JWT) for
//    `auth.getUser()`, `auth.getClaims()`, and the caller's own
//    `household_members` row (RLS-scoped).
//  - `admin` (service_role) for: `verify_active_session()`,
//    `finalize_account_deletion()`, reading the household's raw
//    `billing_customers`/`subscriptions` ids (RLS denies these to
//    `authenticated` entirely — unchanged from Etapa 6A.2), and the real
//    `auth.admin.deleteUser()` call. Every one of these is either already
//    service_role-only by existing RLS/grants, or newly granted to
//    service_role ONLY by this etapa's own migration (never anon/authenticated).
import { createClient } from 'npm:@supabase/supabase-js@2'
import {
  FinalizeDeletionError,
  handleDeleteAccount,
} from '../../../src/features/accountDeletion/deleteAccountHandler.ts'
import type {
  AmrEntry,
  DeleteAccountHandlerDeps,
  OwnMembership,
  Tombstone,
  TombstoneSource,
  VerifiedClaims,
} from '../../../src/features/accountDeletion/deleteAccountHandler.ts'

const json = (body: unknown, status: number, extraHeaders: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...extraHeaders } })

function parseAllowedOrigins(raw: string | undefined): Set<string> {
  if (!raw) return new Set()
  return new Set(raw.split(',').map((s) => s.trim()).filter((s) => s.length > 0))
}

function corsHeaders(originHeader: string | null): Record<string, string> {
  const allowed = parseAllowedOrigins(Deno.env.get('MONEIRO_ALLOWED_ORIGINS'))
  if (!originHeader || !allowed.has(originHeader)) return {}
  return {
    'Access-Control-Allow-Origin': originHeader,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
    Vary: 'Origin',
  }
}

/** hex-encoded HMAC-SHA256 — the sign-side mirror of webhookHandler.ts's own `computeHmac`. */
async function hmacHex(value: string, secret: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const signature = await crypto.subtle.sign('HMAC', key, enc.encode(value))
  return Array.from(new Uint8Array(signature)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('Origin')
  const cors = corsHeaders(origin)

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors })
  }
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors)

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const tombstoneSecret = Deno.env.get('MONEIRO_DELETION_TOMBSTONE_SECRET')
    const authHeader = req.headers.get('Authorization')

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader ?? '' } },
    })
    const admin = createClient(supabaseUrl, serviceKey)

    // Read exactly once, before any auth/claims work — mirrors
    // lemon-squeezy-webhook's own discipline of reading the body up front.
    const rawBody = await req.text()

    const deps: DeleteAccountHandlerDeps = {
      async getUser(jwt) {
        const { data, error } = await userClient.auth.getUser(jwt)
        if (error || !data.user) return null
        return { id: data.user.id }
      },
      async getClaims(jwt): Promise<VerifiedClaims | null> {
        // getClaims() can throw synchronously on a malformed token (proven
        // empirically during this etapa's own audit — a corrupted base64
        // payload segment breaks its internal decodeJWT() call before it
        // ever reaches a normal { error } return) — never let that escape
        // as an unhandled 500; it means exactly the same thing as an
        // invalid token.
        try {
          const result = await userClient.auth.getClaims(jwt)
          if (result.error || !result.data) return null
          const claims = result.data.claims as { amr?: AmrEntry[]; session_id?: string }
          return { amr: claims.amr, sessionId: claims.session_id }
        } catch {
          return null
        }
      },
      async verifyActiveSession(sessionId, userId) {
        const { data, error } = await admin.rpc('verify_active_session', {
          p_session_id: sessionId,
          p_user_id: userId,
        })
        if (error) throw error
        return data === true
      },
      async getPreparedOperation(userId) {
        // Etapa 7C.2b.1 — the durable "Phase 1 already committed" marker
        // (account_deletion_operations, service_role-only). Presence is
        // real proof, inserted inside finalize_account_deletion's own
        // transaction — never inferred from membership's absence.
        const { data, error } = await admin
          .from('account_deletion_operations')
          .select('operation_id')
          .eq('user_id', userId)
          .maybeSingle()
        if (error) throw error
        if (!data) return null
        return { operationId: data.operation_id as string }
      },
      async getOwnMembership(userId): Promise<OwnMembership | null> {
        // household_members_select restricts every row to user_id =
        // auth.uid() — same pattern as account-deletion-status/
        // export-household's own owner-lookup.
        const { data, error } = await userClient
          .from('household_members')
          .select('household_id, role')
          .eq('user_id', userId)
          .maybeSingle()
        if (error) throw error
        if (!data) return null
        return { householdId: data.household_id as string, role: data.role as OwnMembership['role'] }
      },
      async getTombstoneSources(householdId): Promise<TombstoneSource[]> {
        // RLS denies billing_customers/subscriptions to `authenticated`
        // entirely (Etapa 6A.2, unchanged) — service_role is required for
        // this one read, exactly like checkout-create/portal-link already
        // need it for household_members. Read-only: the household is
        // still fully intact at this point, deleted only later, inside
        // finalize_account_deletion's own transaction.
        const sources: TombstoneSource[] = []
        const { data: customer, error: customerError } = await admin
          .from('billing_customers')
          .select('ls_customer_id')
          .eq('household_id', householdId)
          .maybeSingle()
        if (customerError) throw customerError
        const { data: subs, error: subsError } = await admin
          .from('subscriptions')
          .select('ls_subscription_id, test_mode')
          .eq('household_id', householdId)
        if (subsError) throw subsError
        const testModes = new Set<boolean>((subs ?? []).map((s) => s.test_mode as boolean))
        if (customer) {
          // A household can only ever be linked to one Lemon Squeezy
          // customer id (Etapa 6A.2's own anti-remap rule) — tombstoned
          // once per distinct test_mode this household's own subscription
          // history actually used (or `false` if it somehow has a
          // customer row but never a subscription).
          for (const testMode of testModes.size > 0 ? testModes : [false]) {
            sources.push({ resourceType: 'ls_customer', resourceId: customer.ls_customer_id as string, testMode })
          }
        }
        for (const s of subs ?? []) {
          sources.push({ resourceType: 'ls_subscription', resourceId: s.ls_subscription_id as string, testMode: s.test_mode as boolean })
        }
        return sources
      },
      async computeHmac(rawResourceId) {
        // Missing secret -> an empty-but-valid hash space would risk
        // accidental collisions across ids; fail the whole request instead
        // (unlike the webhook's OWN secret, which fails open — see that
        // file's own doc comment for why an inbound safety net degrading
        // gracefully is fine, but an outbound write of a wrong/weak
        // tombstone is not).
        if (!tombstoneSecret) throw new Error('MONEIRO_DELETION_TOMBSTONE_SECRET is not configured')
        return hmacHex(rawResourceId, tombstoneSecret)
      },
      async finalizeAccountDeletion(householdId, userId, tombstones: Tombstone[]) {
        const { error } = await admin.rpc('finalize_account_deletion', {
          p_household_id: householdId,
          p_user_id: userId,
          p_tombstones: tombstones,
        })
        if (error) {
          if (error.code === 'MN010') throw new FinalizeDeletionError('not_owner', error.message)
          if (error.code === 'MN011') throw new FinalizeDeletionError('multiple_members', error.message)
          if (error.code === 'MN012' && error.message === 'grace_period') {
            throw new FinalizeDeletionError('grace_period', error.message)
          }
          if (error.code === 'MN012') throw new FinalizeDeletionError('active_subscription', error.message)
          if (error.code === 'MN013') throw new FinalizeDeletionError('inconsistent_billing', error.message)
          throw error
        }
      },
      async deleteAuthUser(userId) {
        const { error } = await admin.auth.admin.deleteUser(userId)
        // GoTrue returns a 404-shaped error for an already-deleted user —
        // idempotent-retry-safe: this is success, not failure (see this
        // handler's own doc comment on why Phase 2 must tolerate this).
        if (error && error.status !== 404) throw error
      },
      async recordDeletionAttemptFailure(userId, errorCode) {
        // Best-effort observability only — must never throw (the pure
        // handler already returns 500 regardless of this call's outcome).
        // A short, fixed code only, never a raw exception message.
        try {
          await admin.rpc('record_deletion_attempt_failure', {
            p_user_id: userId,
            p_error_code: errorCode,
          })
        } catch {
          // Swallowed deliberately — see this deps method's own doc
          // comment in deleteAccountHandler.ts.
        }
      },
      nowMs: () => Date.now(),
    }

    const result = await handleDeleteAccount(authHeader, rawBody, deps)

    switch (result.httpStatus) {
      case 200:
        return json({ success: true }, 200, cors)
      case 400:
      case 401:
      case 403:
      case 409:
        return json({ error: result.reason }, result.httpStatus, cors)
      case 500:
        return json({ error: 'internal_error' }, 500, cors)
    }
  } catch (e) {
    // Never the row data, never a raw query, never a token/claims value —
    // matches every other function's own logging discipline
    // (docs/security.md § 5S.9a).
    console.error('[delete-account] unhandled error:', e instanceof Error ? e.message : String(e))
    return json({ error: 'internal_error' }, 500, cors)
  }
})
