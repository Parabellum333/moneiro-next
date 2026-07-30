/**
 * Etapa 6B.2 — the pure checkout-create request handler. Same architecture
 * as `webhookHandler.ts` (6B.1) / `src/features/fx/edgeHandler.ts`
 * (5S.7c.1b): all I/O (JWT verification, the household-role lookup, the
 * reserve/finalize/fail RPCs, the Lemon Squeezy HTTP call itself) is
 * injected, so the whole policy is unit-testable with a fake fetch and no
 * real network, real Supabase project, or real Lemon Squeezy account.
 * `supabase/functions/checkout-create/index.ts` imports and calls
 * `handleCheckoutCreate` directly — production and tests run the identical
 * function. The official Lemon Squeezy API base URL is resolved by that
 * entrypoint and handed in via `config.apiBase` (exactly like fx-rates'
 * `resolveProviderBaseUrl()`) — this module never hardcodes or reads an env
 * var for it, and there is no local-test override path at all (unlike
 * fx-rates' gated FX_LOCAL_TEST_MODE escape hatch — this stage's own gate
 * explicitly forbids any configurable API base URL in production).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_BODY_BYTES = 10_000 // this body is two small fields; generous but bounded
const CHECKOUT_LEASE_EXPIRES_SECONDS = 30 * 60 // Lemon Squeezy checkouts expire 30 minutes after creation

export type BillingPeriod = 'monthly' | 'annual'

export interface CheckoutConfig {
  /** LEMON_SQUEEZY_API_KEY. Missing -> every request fails closed with 500. */
  apiKey: string | undefined
  /** Resolved by the entrypoint — the official Lemon Squeezy API base URL in production, an injectable value in tests. Never read from an env var here. */
  apiBase: string
  /** LEMON_SQUEEZY_STORE_ID. */
  storeId: string | undefined
  /** LEMON_SQUEEZY_PRO_MONTHLY_VARIANT_ID. */
  monthlyVariantId: string | undefined
  /** LEMON_SQUEEZY_PRO_ANNUAL_VARIANT_ID. */
  annualVariantId: string | undefined
  /** LEMON_SQUEEZY_PRO_VARIANT_IDS, comma-separated. Must include BOTH monthly and annual ids, or config is treated as invalid. */
  allowedVariantIds: ReadonlySet<string> | undefined
  /** LEMON_SQUEEZY_EXPECT_TEST_MODE ('true' | 'false'). */
  expectTestMode: boolean | undefined
  /** MONEIRO_APP_URL — the only source for product_options.redirect_url. */
  appUrl: string | undefined
  /** LEMON_SQUEEZY_CHECKOUT_HOST — the exact hostname a returned checkout url must have. */
  checkoutHost: string | undefined
}

export interface AuthenticatedUser {
  id: string
  email: string | null
}

export type HouseholdRole = 'owner' | 'admin' | 'member' | 'viewer'

export interface ReserveOutcome {
  intentId: string
  outcome: 'reuse_ready' | 'claimed_creating' | 'wait_in_progress' | 'blocked_existing_subscription' | 'blocked_period_conflict'
  checkoutUrl: string | null
  checkoutExpiresAt: string | null
}

/** The raw shape returned by the injected Lemon Squeezy POST call — never thrown for a non-2xx status, so the handler can validate/sanitize it itself. */
export interface ProviderResponse {
  status: number
  contentType: string | null
  /** Already-parsed JSON body, or null if the response was not valid JSON. */
  json: unknown
}

export interface CheckoutHandlerDeps {
  /** Validates the JWT against Supabase Auth and returns the authenticated user, or null if invalid/expired. */
  getUser(jwt: string): Promise<AuthenticatedUser | null>
  /** Resolves the caller's role in the household, or null if the household does not exist or the caller is not a member. */
  getHouseholdRole(householdId: string, userId: string): Promise<HouseholdRole | null>
  reserveCheckoutIntent(householdId: string, userId: string, billingPeriod: BillingPeriod, variantId: string): Promise<ReserveOutcome>
  /** POSTs the already-built JSON:API request body to `${config.apiBase}/checkouts`. Never throws for a non-2xx HTTP response — only for a genuine transport failure. */
  postCheckout(body: Record<string, unknown>): Promise<ProviderResponse>
  finalizeCheckoutIntent(intentId: string, lsCheckoutId: string, checkoutUrl: string, checkoutExpiresAt: string): Promise<void>
  failCheckoutIntent(intentId: string, errorCode: string): Promise<void>
  /** Injected clock, so expires_at is deterministic in tests. */
  nowMs(): number
}

export type CheckoutResult =
  | { httpStatus: 401; reason: 'missing_token' | 'invalid_token' }
  | { httpStatus: 400; reason: 'invalid_json' | 'invalid_body' }
  | { httpStatus: 403; reason: 'not_owner' }
  | { httpStatus: 409; reason: 'existing_subscription' | 'period_conflict' | 'checkout_in_progress' }
  | { httpStatus: 500; reason: 'config_invalid' | 'provider_error' | 'finalize_failed' }
  | { httpStatus: 200; url: string; expiresAt: string; reused: boolean }

function isNonEmptyString(v: unknown, maxLen = 256): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= maxLen
}

function configValid(config: CheckoutConfig): boolean {
  if (
    !config.apiKey ||
    !config.apiBase ||
    !config.storeId ||
    !config.monthlyVariantId ||
    !config.annualVariantId ||
    !config.allowedVariantIds ||
    config.allowedVariantIds.size === 0 ||
    config.expectTestMode === undefined ||
    !config.appUrl ||
    !config.checkoutHost
  ) {
    return false
  }
  // Belt and suspenders: the two variants this handler can ever resolve to
  // must themselves be members of the allowlist the webhook independently
  // enforces — a divergence here is a configuration bug, not something to
  // silently paper over.
  return config.allowedVariantIds.has(config.monthlyVariantId) && config.allowedVariantIds.has(config.annualVariantId)
}

/** Bearer token extraction — never any other header/query-string source. */
function extractBearerToken(authHeader: string | null): string | null {
  if (!authHeader) return null
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim())
  return match ? match[1]!.trim() || null : null
}

function isValidHttpsUrl(url: unknown, expectedHost: string): url is string {
  if (typeof url !== 'string') return false
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  return (
    parsed.protocol === 'https:' &&
    parsed.hostname === expectedHost &&
    parsed.username === '' &&
    parsed.password === ''
  )
}

function isValidIsoTimestamp(v: unknown): v is string {
  return typeof v === 'string' && Number.isFinite(Date.parse(v))
}

/**
 * Validates the Lemon Squeezy /checkouts response against every field this
 * stage's gate requires before ANY of it is trusted: HTTP status, Content-
 * Type, JSON:API structure, type=checkouts, id, store_id, variant_id,
 * test_mode, expires_at, and an https url on the exact approved host with no
 * embedded credentials. Returns the sanitized fields the handler needs, or
 * null on any single deviation — never a partial/best-effort acceptance.
 */
function validateProviderResponse(
  resp: ProviderResponse,
  config: CheckoutConfig,
  expectedVariantId: string,
): { checkoutId: string; url: string; expiresAt: string } | null {
  if (resp.status < 200 || resp.status >= 300) return null
  if (!resp.contentType || !resp.contentType.toLowerCase().includes('json')) return null
  if (!resp.json || typeof resp.json !== 'object') return null
  const body = resp.json as Record<string, unknown>
  const data = body.data
  if (!data || typeof data !== 'object') return null
  const dataObj = data as Record<string, unknown>
  if (dataObj.type !== 'checkouts') return null
  if (!isNonEmptyString(dataObj.id, 128)) return null
  const attrs = dataObj.attributes
  if (!attrs || typeof attrs !== 'object') return null
  const a = attrs as Record<string, unknown>

  const storeId = a.store_id
  const storeIdStr = typeof storeId === 'number' ? String(storeId) : typeof storeId === 'string' ? storeId : null
  if (storeIdStr === null || storeIdStr !== config.storeId) return null

  const variantId = a.variant_id
  const variantIdStr = typeof variantId === 'number' ? String(variantId) : typeof variantId === 'string' ? variantId : null
  if (variantIdStr === null || variantIdStr !== expectedVariantId) return null

  if (typeof a.test_mode !== 'boolean' || a.test_mode !== config.expectTestMode) return null
  if (!isValidIsoTimestamp(a.expires_at)) return null
  if (!isValidHttpsUrl(a.url, config.checkoutHost!)) return null

  return { checkoutId: dataObj.id, url: a.url, expiresAt: a.expires_at }
}

/**
 * Builds the exact JSON:API request Lemon Squeezy's own docs specify for
 * `POST /checkouts`. Every value is either server-resolved (store/variant
 * from env, test_mode from env, expires_at from the server clock) or the
 * authenticated user's own email — NEVER anything from the request body.
 * custom_price and any Moneiro-side role/entitlement/plan data are never
 * sent, by construction (nothing here reads them).
 */
function buildCheckoutRequest(
  config: CheckoutConfig,
  variantId: string,
  user: AuthenticatedUser,
  householdId: string,
  intentId: string,
  nowMs: number,
): Record<string, unknown> {
  const expiresAt = new Date(nowMs + CHECKOUT_LEASE_EXPIRES_SECONDS * 1000).toISOString()
  return {
    data: {
      type: 'checkouts',
      attributes: {
        checkout_data: {
          email: user.email ?? undefined,
          custom: { household_id: householdId, checkout_intent_id: intentId },
        },
        checkout_options: { embed: false },
        expires_at: expiresAt,
        test_mode: config.expectTestMode,
        product_options: {
          enabled_variants: [Number(variantId)],
          redirect_url: `${config.appUrl}/app/settings?billing=success#plan`,
        },
      },
      relationships: {
        store: { data: { type: 'stores', id: config.storeId } },
        variant: { data: { type: 'variants', id: variantId } },
      },
    },
  }
}

export async function handleCheckoutCreate(
  authHeader: string | null,
  rawBody: string,
  config: CheckoutConfig,
  deps: CheckoutHandlerDeps,
): Promise<CheckoutResult> {
  if (!configValid(config)) return { httpStatus: 500, reason: 'config_invalid' }

  const token = extractBearerToken(authHeader)
  if (!token) return { httpStatus: 401, reason: 'missing_token' }
  const user = await deps.getUser(token)
  if (!user) return { httpStatus: 401, reason: 'invalid_token' }

  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) return { httpStatus: 400, reason: 'invalid_body' }
  let parsed: unknown
  try {
    parsed = JSON.parse(rawBody)
  } catch {
    return { httpStatus: 400, reason: 'invalid_json' }
  }
  if (!parsed || typeof parsed !== 'object') return { httpStatus: 400, reason: 'invalid_body' }
  const body = parsed as Record<string, unknown>
  const householdId = body.householdId
  const billingPeriod = body.billingPeriod
  if (typeof householdId !== 'string' || !UUID.test(householdId)) return { httpStatus: 400, reason: 'invalid_body' }
  if (billingPeriod !== 'monthly' && billingPeriod !== 'annual') return { httpStatus: 400, reason: 'invalid_body' }

  // Owner-only. A non-member and a genuinely non-existent household both
  // resolve to null here and are treated identically (403) — this endpoint
  // never reveals whether a household id exists to a caller who is not
  // already one of its members.
  const role = await deps.getHouseholdRole(householdId, user.id)
  if (role !== 'owner') return { httpStatus: 403, reason: 'not_owner' }

  // Variant id is resolved SERVER-SIDE from billingPeriod — never accepted
  // from the client in any form.
  const variantId = billingPeriod === 'monthly' ? config.monthlyVariantId! : config.annualVariantId!

  const reserved = await deps.reserveCheckoutIntent(householdId, user.id, billingPeriod, variantId)

  if (reserved.outcome === 'reuse_ready') {
    // An unexpired, same-period/variant checkout already exists — reused
    // as-is, no Lemon Squeezy call at all.
    return { httpStatus: 200, url: reserved.checkoutUrl!, expiresAt: reserved.checkoutExpiresAt!, reused: true }
  }
  if (reserved.outcome === 'wait_in_progress') return { httpStatus: 409, reason: 'checkout_in_progress' }
  if (reserved.outcome === 'blocked_existing_subscription') return { httpStatus: 409, reason: 'existing_subscription' }
  if (reserved.outcome === 'blocked_period_conflict') return { httpStatus: 409, reason: 'period_conflict' }
  // reserved.outcome === 'claimed_creating' — this caller now owns the right
  // to call Lemon Squeezy for this household.

  const request = buildCheckoutRequest(config, variantId, user, householdId, reserved.intentId, deps.nowMs())

  let providerResp: ProviderResponse
  try {
    providerResp = await deps.postCheckout(request)
  } catch {
    // Transport failure — never retried automatically. Freeing the lease
    // sooner than its own timeout lets a legitimate next click try again.
    await deps.failCheckoutIntent(reserved.intentId, 'provider_unreachable')
    return { httpStatus: 500, reason: 'provider_error' }
  }

  const validated = validateProviderResponse(providerResp, config, variantId)
  if (!validated) {
    await deps.failCheckoutIntent(reserved.intentId, 'provider_response_invalid')
    return { httpStatus: 500, reason: 'provider_error' }
  }

  try {
    await deps.finalizeCheckoutIntent(reserved.intentId, validated.checkoutId, validated.url, validated.expiresAt)
  } catch {
    // The provider call itself succeeded, but persisting it did not — per
    // this stage's gate, the url is NEVER returned in this case, the intent
    // is NEVER marked ready, and the provider POST is NEVER retried. The
    // orphaned checkout simply becomes unreachable and expires on its own.
    return { httpStatus: 500, reason: 'finalize_failed' }
  }

  return { httpStatus: 200, url: validated.url, expiresAt: validated.expiresAt, reused: false }
}
