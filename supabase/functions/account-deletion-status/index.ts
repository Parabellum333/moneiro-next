// Etapa 7C.2a — account-deletion-status Edge Function. verify_jwt=true (the
// default — no [functions.account-deletion-status] section in config.toml,
// matching export-household/checkout-create/portal-link's own convention).
// CORS is handled entirely in this file, same allowlist convention as
// those three — this function is called directly from the browser
// (Settings → "Delete account").
//
// STRICTLY READ-ONLY. This function never deletes, disables, or mutates
// anything — it only reports whether the caller's household currently
// qualifies for the (not-yet-implemented) account-deletion flow. See
// docs/data-lifecycle.md § 7's Etapa 7C.2a entry.
//
// Thin entrypoint, same architecture as export-household: every real
// decision (JWT/membership/entitlements/policy) lives in
// handleDeletionEligibility() (src/features/accountDeletion/
// deletionEligibilityHandler.ts), imported directly — production and
// deletionEligibilityHandler.test.ts run the identical function.
//
// Two Supabase clients, deliberately unequal in privilege:
//  - `userClient` (anon key + the caller's own forwarded JWT) is used for
//    EVERYTHING that RLS or a SECURITY DEFINER RPC can already scope
//    correctly on its own: `auth.getUser()`, the caller's own
//    `household_members` row (RLS: `user_id = auth.uid()`), and
//    `get_household_entitlements()` (SECURITY DEFINER, re-verifies the
//    caller's own membership itself).
//  - `admin` (service_role) is used for EXACTLY ONE query:
//    counting a household's total members. RLS's `household_members_select`
//    policy is `user_id = auth.uid()` — it cannot answer "how many members
//    does this household have", even for the household's own owner, by
//    design (the same reason checkout-create/portal-link already need
//    service_role for a household_members read — see
//    20260730142000_household_members_service_role_grant.sql). This is the
//    ONE place this function reads anything beyond the caller's own row,
//    and it returns a bare integer, never row content.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { handleDeletionEligibility } from '../../../src/features/accountDeletion/deletionEligibilityHandler.ts'
import type {
  DeletionEligibilityHandlerDeps,
  EntitlementsSnapshot,
  HouseholdRole,
  OwnMembership,
} from '../../../src/features/accountDeletion/deletionEligibilityHandler.ts'

const json = (body: unknown, status: number, extraHeaders: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...extraHeaders } })

function parseAllowedOrigins(raw: string | undefined): Set<string> {
  if (!raw) return new Set()
  return new Set(raw.split(',').map((s) => s.trim()).filter((s) => s.length > 0))
}

function corsHeaders(originHeader: string | null): Record<string, string> {
  const allowed = parseAllowedOrigins(Deno.env.get('MONEIRO_ALLOWED_ORIGINS'))
  if (!originHeader || !allowed.has(originHeader)) return {}
  // Echoes back only an origin this deployment explicitly approved — never
  // '*', and never an origin this function has not been told to trust.
  return {
    'Access-Control-Allow-Origin': originHeader,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
    Vary: 'Origin',
  }
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('Origin')
  const cors = corsHeaders(origin)

  if (req.method === 'OPTIONS') {
    // A preflight from a non-approved origin gets no CORS headers at all —
    // the browser then blocks the real request itself.
    return new Response(null, { status: 204, headers: cors })
  }
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors)

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
    const authHeader = req.headers.get('Authorization')
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader ?? '' } },
    })

    // Constructed lazily, only if/when getMemberCount is actually called
    // (i.e. never for a non-owner or an already-failed lookup) — see the
    // module doc comment above for why this one query needs it.
    let adminClient: ReturnType<typeof createClient> | null = null
    const getAdmin = () => {
      if (!adminClient) {
        const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
        adminClient = createClient(supabaseUrl, serviceKey)
      }
      return adminClient
    }

    const deps: DeletionEligibilityHandlerDeps = {
      async getUser(jwt) {
        const { data, error } = await userClient.auth.getUser(jwt)
        if (error || !data.user) return null
        return { id: data.user.id }
      },
      async getOwnMembership(userId): Promise<OwnMembership | null> {
        // household_members_select restricts every row to user_id =
        // auth.uid() (finance_core.sql:292-294) — this can only ever
        // return the CALLER's own row, regardless of the .eq below.
        const { data, error } = await userClient
          .from('household_members')
          .select('household_id, role')
          .eq('user_id', userId)
          .maybeSingle()
        if (error) throw error
        if (!data) return null
        return { householdId: data.household_id as string, role: data.role as HouseholdRole }
      },
      async getMemberCount(householdId) {
        // The ONE service_role read in this function — see module doc
        // comment. select('id', {count:'exact', head:true}) returns only a
        // count in the response header; no row content is ever fetched.
        const { count, error } = await getAdmin()
          .from('household_members')
          .select('id', { count: 'exact', head: true })
          .eq('household_id', householdId)
        if (error) throw error
        return count ?? 0
      },
      async getEntitlements(householdId): Promise<EntitlementsSnapshot> {
        // The one sanctioned entitlements read (SECURITY DEFINER,
        // re-verifies the caller's own membership in p_household_id
        // itself) — via userClient, exactly like every other gate in this
        // app that reads Free/Pro state. Never re-derives the status
        // matrix locally.
        const { data, error } = await userClient.rpc('get_household_entitlements', { p_household_id: householdId })
        if (error) throw error
        const row = data?.[0] as { plan: string; status: string | null; effective_until: string | null } | undefined
        if (!row) throw new Error('get_household_entitlements returned no row')
        return { plan: row.plan, status: row.status, effectiveUntil: row.effective_until }
      },
    }

    const result = await handleDeletionEligibility(authHeader, deps)

    if (result.httpStatus === 401) {
      return json({ error: 'unauthorized' }, 401, cors)
    }
    const { httpStatus: _httpStatus, ...body } = result
    return json(body, 200, cors)
  } catch (e) {
    // Never the row data, never a raw query — matches every other billing
    // Edge Function's own logging discipline (docs/security.md § 5S.9a).
    console.error('[account-deletion-status] unhandled error:', e instanceof Error ? e.message : String(e))
    return json({ error: 'internal_error' }, 500, cors)
  }
})
