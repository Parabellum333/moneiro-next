// Etapa 7C.1 — export-household Edge Function. verify_jwt=true (the
// default — no [functions.export-household] section in config.toml,
// matching checkout-create/portal-link). CORS is handled entirely in this
// file, same allowlist convention as those two — this function is also
// called directly from the browser (Settings → "Export your data").
//
// Thin entrypoint, same architecture as checkout-create/portal-link: every
// real decision (JWT/owner/allowlist/volume-limit/manifest/zip) lives in
// handleExportHousehold() (src/features/dataExport/exportHandler.ts),
// imported directly — production and exportHandler.test.ts run the
// identical function.
//
// TWO Supabase clients, deliberately never conflated:
//  - `admin` (service_role) is used ONLY for the owner-household lookup —
//    an authorization check, not a read of the household's actual
//    financial data, exactly mirroring checkout-create's/portal-link's own
//    `getHouseholdRole`.
//  - `userClient` (anon key + the caller's own forwarded JWT — the same
//    pattern fx-rates/index.ts already establishes) is what EVERY actual
//    exported-table read goes through, so RLS enforces cross-household
//    isolation exactly as it would for any other authenticated request —
//    this function never widens access beyond what the browser itself
//    could already read.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { handleExportHousehold } from '../../../src/features/dataExport/exportHandler.ts'
import type { ExportHandlerDeps, OwnerHousehold } from '../../../src/features/dataExport/exportHandler.ts'
import { buildSelect, EXPORT_TABLES } from '../../../src/features/dataExport/tables.ts'
import type { ExportTableSpec } from '../../../src/features/dataExport/tables.ts'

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
    'Access-Control-Expose-Headers': 'Content-Disposition',
    Vary: 'Origin',
  }
}

async function fetchTableViaUserClient(
  userClient: ReturnType<typeof createClient>,
  spec: ExportTableSpec,
  ctx: { userId: string; householdId: string },
  limit: number,
): Promise<Record<string, unknown>[]> {
  const select = buildSelect(spec)
  let query = userClient.from(spec.table).select(select).limit(limit)
  if (spec.scope === 'household') query = query.eq('household_id', ctx.householdId)
  else if (spec.scope === 'self') query = query.eq('id', ctx.userId)
  // spec.scope === 'rls-only' (transaction_splits, no household_id column):
  // no filter applied here — the table's own RLS policy (scoped via a join
  // through transactions.household_id) is what restricts it.
  const { data, error } = await query
  if (error) throw error
  return (data ?? []) as Record<string, unknown>[]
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
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const admin = createClient(supabaseUrl, serviceKey)

    const authHeader = req.headers.get('Authorization')
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader ?? '' } },
    })

    const deps: ExportHandlerDeps = {
      async getUser(jwt) {
        const { data, error } = await admin.auth.getUser(jwt)
        if (error || !data.user) return null
        return { id: data.user.id }
      },
      async getOwnerHousehold(userId): Promise<OwnerHousehold | null> {
        const { data: memberRow, error: memberError } = await admin
          .from('household_members')
          .select('household_id')
          .eq('user_id', userId)
          .eq('role', 'owner')
          .maybeSingle()
        if (memberError) throw memberError
        if (!memberRow) return null
        const { data: household, error: householdError } = await admin
          .from('households')
          .select('id, name')
          .eq('id', memberRow.household_id as string)
          .maybeSingle()
        if (householdError) throw householdError
        if (!household) return null
        return { id: household.id as string, name: household.name as string }
      },
      fetchTable: (spec, ctx, limit) => fetchTableViaUserClient(userClient, spec, ctx, limit),
      nowMs: () => Date.now(),
      appVersion: Deno.env.get('MONEIRO_APP_VERSION') || '0.1.0',
    }

    const result = await handleExportHousehold(authHeader, deps)

    switch (result.httpStatus) {
      case 200:
        // application/octet-stream, not application/zip: @supabase/functions-js's
        // FunctionsClient only auto-parses a response as a Blob for
        // application/octet-stream or application/pdf — any other
        // Content-Type (application/zip included) falls through to
        // response.text(), which would UTF-8-decode and corrupt these raw
        // binary bytes. Content-Disposition's filename="....zip" is what
        // actually names the saved file — the browser doesn't need the
        // Content-Type to match the extension to save it correctly.
        return new Response(result.zipBytes, {
          status: 200,
          headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Disposition': `attachment; filename="${result.filename}"`,
            'Cache-Control': 'no-store',
            ...cors,
          },
        })
      case 401:
        return json({ error: 'unauthorized' }, 401, cors)
      case 403:
        return json({ error: 'forbidden' }, 403, cors)
      case 413:
        // The offending table name is server-internal detail, not surfaced
        // to the client — a generic reason code is enough for the UI.
        return json({ error: 'export_too_large' }, 413, cors)
    }
  } catch (e) {
    // Never the row data, never a raw query — matches every other billing
    // Edge Function's own logging discipline (docs/security.md § 5S.9a).
    console.error('[export-household] unhandled error:', e instanceof Error ? e.message : String(e))
    return json({ error: 'internal_error' }, 500, cors)
  }
})
