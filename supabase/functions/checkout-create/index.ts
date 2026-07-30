// Etapa 6B.2 — checkout-create Edge Function. verify_jwt=true (the default —
// no [functions.checkout-create] section in config.toml, matching
// edgeFunctionParity.test.ts's own allowlist of the only two functions
// justified in disabling it). CORS is handled entirely in this file (no
// prior in-repo precedent — neither fx-rates nor lemon-squeezy-webhook needs
// it, since fx-rates is called by the app's own same-origin backend path and
// the webhook is server-to-server only); this function is called directly
// from the browser, so a real allowlist (never a wildcard) is required.
//
// Thin entrypoint, same architecture as fx-rates/lemon-squeezy-webhook:
// every real decision (JWT/owner/idempotency/request-building/response-
// validation) lives in handleCheckoutCreate() (src/features/billing/
// checkoutHandler.ts), imported directly — production and
// checkoutHandler.test.ts run the identical function. The official Lemon
// Squeezy API base URL is hardcoded HERE, as a literal constant, with no
// env var or override path of any kind — this stage's gate explicitly
// forbids a configurable provider-base-URL environment override in production (unlike
// fx-rates' own gated local-test override).
import { createClient } from 'npm:@supabase/supabase-js@2'
import { handleCheckoutCreate } from '../../../src/features/billing/checkoutHandler.ts'
import type { CheckoutConfig, CheckoutHandlerDeps, HouseholdRole, ProviderResponse, ReserveOutcome } from '../../../src/features/billing/checkoutHandler.ts'

const OFFICIAL_API_BASE = 'https://api.lemonsqueezy.com/v1'

const json = (body: unknown, status: number, extraHeaders: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...extraHeaders } })

function parseVariantIds(raw: string | undefined): Set<string> | undefined {
  if (!raw) return undefined
  const ids = raw.split(',').map((s) => s.trim()).filter((s) => s.length > 0)
  return ids.length > 0 ? new Set(ids) : undefined
}

function parseExpectTestMode(raw: string | undefined): boolean | undefined {
  if (raw === 'true') return true
  if (raw === 'false') return false
  return undefined
}

function parseAllowedOrigins(raw: string | undefined): Set<string> {
  if (!raw) return new Set()
  return new Set(raw.split(',').map((s) => s.trim()).filter((s) => s.length > 0))
}

function readConfig(): CheckoutConfig {
  return {
    apiKey: Deno.env.get('LEMON_SQUEEZY_API_KEY') || undefined,
    apiBase: OFFICIAL_API_BASE,
    storeId: Deno.env.get('LEMON_SQUEEZY_STORE_ID') || undefined,
    monthlyVariantId: Deno.env.get('LEMON_SQUEEZY_PRO_MONTHLY_VARIANT_ID') || undefined,
    annualVariantId: Deno.env.get('LEMON_SQUEEZY_PRO_ANNUAL_VARIANT_ID') || undefined,
    allowedVariantIds: parseVariantIds(Deno.env.get('LEMON_SQUEEZY_PRO_VARIANT_IDS')),
    expectTestMode: parseExpectTestMode(Deno.env.get('LEMON_SQUEEZY_EXPECT_TEST_MODE')),
    appUrl: Deno.env.get('MONEIRO_APP_URL') || undefined,
    checkoutHost: Deno.env.get('LEMON_SQUEEZY_CHECKOUT_HOST') || undefined,
  }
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
    const config = readConfig()
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const admin = createClient(supabaseUrl, serviceKey)

    const rawBody = await req.text()
    const authHeader = req.headers.get('Authorization')

    const deps: CheckoutHandlerDeps = {
      async getUser(jwt) {
        const { data, error } = await admin.auth.getUser(jwt)
        if (error || !data.user) return null
        return { id: data.user.id, email: data.user.email ?? null }
      },
      async getHouseholdRole(householdId, userId) {
        const { data, error } = await admin
          .from('household_members')
          .select('role')
          .eq('household_id', householdId)
          .eq('user_id', userId)
          .maybeSingle()
        if (error) throw error
        return (data?.role as HouseholdRole | undefined) ?? null
      },
      async reserveCheckoutIntent(householdId, userId, billingPeriod, variantId) {
        const { data, error } = await admin
          .rpc('reserve_checkout_intent', {
            p_household_id: householdId,
            p_requested_by: userId,
            p_billing_period: billingPeriod,
            p_ls_variant_id: variantId,
          })
          .single()
        if (error) {
          // reserve_checkout_intent() (20260730140000) signals these two
          // business outcomes by RAISING with a dedicated SQLSTATE, never by
          // returning a row — MN003 (an existing non-terminal subscription)
          // and MN004 (a live ready intent for a different period/variant)
          // are expected, non-exceptional branches from this handler's own
          // point of view. Any other error is a genuine failure and rethrown
          // (surfaces as 500 internal_error, per the fail-closed contract).
          if (error.code === 'MN003') return { intentId: '', outcome: 'blocked_existing_subscription', checkoutUrl: null, checkoutExpiresAt: null }
          if (error.code === 'MN004') return { intentId: '', outcome: 'blocked_period_conflict', checkoutUrl: null, checkoutExpiresAt: null }
          throw error
        }
        const row = data as { intent_id: string; outcome: ReserveOutcome['outcome']; checkout_url: string | null; checkout_expires_at: string | null }
        return {
          intentId: row.intent_id,
          outcome: row.outcome,
          checkoutUrl: row.checkout_url,
          // Postgres/PostgREST serializes timestamptz as e.g. "...+00:00",
          // never the canonical ISO-8601 "Z" suffix a JS Date.toISOString()
          // produces (the shape the provider's own expires_at — and this
          // same field on the fresh-checkout path — already comes back in).
          // Normalized here so the client-facing contract is always exactly
          // one format, regardless of which internal path produced it.
          checkoutExpiresAt: row.checkout_expires_at ? new Date(row.checkout_expires_at).toISOString() : null,
        }
      },
      async postCheckout(body) {
        let res: Response
        try {
          res = await fetch(`${config.apiBase}/checkouts`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${config.apiKey}`,
              Accept: 'application/vnd.api+json',
              'Content-Type': 'application/vnd.api+json',
            },
            body: JSON.stringify(body),
          })
        } catch (e) {
          throw e instanceof Error ? e : new Error('checkout-create: provider request failed')
        }
        const contentType = res.headers.get('content-type')
        let parsedJson: unknown = null
        try {
          parsedJson = await res.json()
        } catch {
          parsedJson = null
        }
        const resp: ProviderResponse = { status: res.status, contentType, json: parsedJson }
        return resp
      },
      async finalizeCheckoutIntent(intentId, lsCheckoutId, checkoutUrl, checkoutExpiresAt) {
        const { error } = await admin.rpc('finalize_checkout_intent', {
          p_intent_id: intentId,
          p_ls_checkout_id: lsCheckoutId,
          p_checkout_url: checkoutUrl,
          p_checkout_expires_at: checkoutExpiresAt,
        })
        if (error) throw error
      },
      async failCheckoutIntent(intentId, errorCode) {
        const { error } = await admin.rpc('fail_checkout_intent', { p_intent_id: intentId, p_error_code: errorCode })
        if (error) throw error
      },
      nowMs: () => Date.now(),
    }

    const result = await handleCheckoutCreate(authHeader, rawBody, config, deps)

    switch (result.httpStatus) {
      case 200:
        return json({ url: result.url, expiresAt: result.expiresAt, reused: result.reused }, 200, cors)
      case 401:
        return json({ error: 'unauthorized' }, 401, cors)
      case 403:
        return json({ error: 'forbidden' }, 403, cors)
      case 400:
        return json({ error: result.reason }, 400, cors)
      case 409:
        return json({ error: result.reason }, 409, cors)
      case 500:
        return json({ error: 'internal_error' }, 500, cors)
    }
  } catch (e) {
    console.error('[checkout-create] unhandled error:', e instanceof Error ? e.message : (e as { message?: string })?.message ?? String(e))
    return json({ error: 'internal_error' }, 500, cors)
  }
})
