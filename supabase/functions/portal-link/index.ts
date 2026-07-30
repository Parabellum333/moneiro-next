// Etapa 6B.2 — portal-link Edge Function. verify_jwt=true (the default — no
// [functions.portal-link] section in config.toml). CORS is handled entirely
// in this file, same allowlist convention as checkout-create/index.ts —
// this function is also called directly from the browser.
//
// Thin entrypoint: every real decision (JWT/owner/DB-only-subscription-
// lookup/response-validation/one-retry) lives in handlePortalLink()
// (src/features/billing/portalHandler.ts), imported directly — production
// and portalHandler.test.ts run the identical function. The official Lemon
// Squeezy API base URL is hardcoded HERE as a literal constant — no env var
// or override path, same as checkout-create.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { handlePortalLink } from '../../../src/features/billing/portalHandler.ts'
import type { HouseholdRole, PortalConfig, PortalHandlerDeps, ProviderResponse } from '../../../src/features/billing/portalHandler.ts'

const OFFICIAL_API_BASE = 'https://api.lemonsqueezy.com/v1'
const PROVIDER_TIMEOUT_MS = 8_000

const json = (body: unknown, status: number, extraHeaders: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...extraHeaders } })

function parseExpectTestMode(raw: string | undefined): boolean | undefined {
  if (raw === 'true') return true
  if (raw === 'false') return false
  return undefined
}

function parseAllowedOrigins(raw: string | undefined): Set<string> {
  if (!raw) return new Set()
  return new Set(raw.split(',').map((s) => s.trim()).filter((s) => s.length > 0))
}

function readConfig(): PortalConfig {
  return {
    apiKey: Deno.env.get('LEMON_SQUEEZY_API_KEY') || undefined,
    apiBase: OFFICIAL_API_BASE,
    storeId: Deno.env.get('LEMON_SQUEEZY_STORE_ID') || undefined,
    expectTestMode: parseExpectTestMode(Deno.env.get('LEMON_SQUEEZY_EXPECT_TEST_MODE')),
    checkoutHost: Deno.env.get('LEMON_SQUEEZY_CHECKOUT_HOST') || undefined,
  }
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

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('Origin')
  const cors = corsHeaders(origin)

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors)

  try {
    const config = readConfig()
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const admin = createClient(supabaseUrl, serviceKey)

    const rawBody = await req.text()
    const authHeader = req.headers.get('Authorization')

    const deps: PortalHandlerDeps = {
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
      async getSubscriptionId(householdId) {
        // Every non-terminal-or-not subscription — the most recently
        // updated one for this household — is what "manage subscription"
        // means; a household never has more than a small handful of rows.
        const { data, error } = await admin
          .from('subscriptions')
          .select('ls_subscription_id')
          .eq('household_id', householdId)
          .order('provider_updated_at', { ascending: false })
          .limit(1)
          .maybeSingle()
        if (error) throw error
        return (data?.ls_subscription_id as string | undefined) ?? null
      },
      async getSubscription(lsSubscriptionId) {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS)
        let res: Response
        try {
          res = await fetch(`${config.apiBase}/subscriptions/${encodeURIComponent(lsSubscriptionId)}`, {
            method: 'GET',
            headers: { Authorization: `Bearer ${config.apiKey}`, Accept: 'application/vnd.api+json' },
            signal: controller.signal,
          })
        } catch (e) {
          throw e instanceof Error ? e : new Error('portal-link: provider request failed')
        } finally {
          clearTimeout(timeout)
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
    }

    const result = await handlePortalLink(authHeader, rawBody, config, deps)

    switch (result.httpStatus) {
      case 200:
        // The customer portal url is returned exactly once, to the owner
        // who just requested it — never logged, never cached, never stored.
        return json({ url: result.url }, 200, cors)
      case 401:
        return json({ error: 'unauthorized' }, 401, cors)
      case 403:
        return json({ error: 'forbidden' }, 403, cors)
      case 404:
        return json({ error: result.reason }, 404, cors)
      case 400:
        return json({ error: result.reason }, 400, cors)
      case 500:
        return json({ error: 'internal_error' }, 500, cors)
    }
  } catch (e) {
    console.error('[portal-link] unhandled error:', e instanceof Error ? e.message : String(e))
    return json({ error: 'internal_error' }, 500, cors)
  }
})
