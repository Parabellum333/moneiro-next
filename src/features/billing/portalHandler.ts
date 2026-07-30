/**
 * Etapa 6B.2 — the pure portal-link request handler. Same architecture as
 * `checkoutHandler.ts` / `webhookHandler.ts`: all I/O is injected, so the
 * whole policy is unit-testable with a fake fetch and no real network, real
 * Supabase project, or real Lemon Squeezy account. `supabase/functions/
 * portal-link/index.ts` imports and calls `handlePortalLink` directly.
 *
 * The customer portal URL is a one-time-readable capability, exactly like a
 * checkout url: never saved to any table, never cached, never logged by this
 * module (nothing here calls console.*), and returned to the client as the
 * ONLY field in a successful response.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_BODY_BYTES = 2_000 // this body is a single uuid field

export interface PortalConfig {
  /** LEMON_SQUEEZY_API_KEY. Missing -> every request fails closed with 500. */
  apiKey: string | undefined
  /** Resolved by the entrypoint — the official Lemon Squeezy API base URL in production. Never read from an env var here. */
  apiBase: string
  /** LEMON_SQUEEZY_STORE_ID. */
  storeId: string | undefined
  /** LEMON_SQUEEZY_EXPECT_TEST_MODE ('true' | 'false'). */
  expectTestMode: boolean | undefined
  /** LEMON_SQUEEZY_CHECKOUT_HOST — the exact hostname a returned portal url must have (the same approved Lemon Squeezy hosted-page host used by checkout-create). */
  checkoutHost: string | undefined
}

export interface AuthenticatedUser {
  id: string
  email: string | null
}

export type HouseholdRole = 'owner' | 'admin' | 'member' | 'viewer'

/** The provider GET call is never retried automatically for a 4xx — only for a genuinely transient failure. */
export interface ProviderResponse {
  status: number
  contentType: string | null
  json: unknown
}

export interface PortalHandlerDeps {
  getUser(jwt: string): Promise<AuthenticatedUser | null>
  getHouseholdRole(householdId: string, userId: string): Promise<HouseholdRole | null>
  /** Resolves the household's Lemon Squeezy subscription id EXCLUSIVELY from the database — never from the request body. Null if the household has no subscription on record. */
  getSubscriptionId(householdId: string): Promise<string | null>
  /**
   * GETs `${config.apiBase}/subscriptions/{lsSubscriptionId}`. Throws only
   * for a genuine transport-level failure (network error, timeout) — an
   * HTTP-level error response (4xx/5xx) is returned normally so the handler
   * can decide whether it is safe to retry once.
   */
  getSubscription(lsSubscriptionId: string): Promise<ProviderResponse>
}

export type PortalResult =
  | { httpStatus: 401; reason: 'missing_token' | 'invalid_token' }
  | { httpStatus: 400; reason: 'invalid_json' | 'invalid_body' }
  | { httpStatus: 403; reason: 'not_owner' }
  | { httpStatus: 404; reason: 'no_subscription' }
  | { httpStatus: 500; reason: 'config_invalid' | 'provider_error' }
  | { httpStatus: 200; url: string }

function configValid(config: PortalConfig): boolean {
  return Boolean(config.apiKey && config.apiBase && config.storeId && config.expectTestMode !== undefined && config.checkoutHost)
}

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
  return parsed.protocol === 'https:' && parsed.hostname === expectedHost && parsed.username === '' && parsed.password === ''
}

/** A "safe to retry once" failure — a genuine transient problem, never a definitive 4xx rejection. */
function isTransientFailure(resp: ProviderResponse | null, threw: boolean): boolean {
  if (threw) return true
  return resp !== null && resp.status >= 500
}

/**
 * Validates the Lemon Squeezy GET /subscriptions/{id} response: JSON:API
 * structure, the subscription/customer/store ids, test_mode, and a non-null
 * https customer_portal url on the approved host with no embedded
 * credentials. Returns the sanitized url, or null on any single deviation.
 */
function validateProviderResponse(resp: ProviderResponse, config: PortalConfig, expectedSubscriptionId: string): string | null {
  if (resp.status < 200 || resp.status >= 300) return null
  if (!resp.contentType || !resp.contentType.toLowerCase().includes('json')) return null
  if (!resp.json || typeof resp.json !== 'object') return null
  const body = resp.json as Record<string, unknown>
  const data = body.data
  if (!data || typeof data !== 'object') return null
  const dataObj = data as Record<string, unknown>
  if (dataObj.type !== 'subscriptions') return null
  const id = dataObj.id
  if (typeof id !== 'string' && typeof id !== 'number') return null
  if (String(id) !== expectedSubscriptionId) return null

  const attrs = dataObj.attributes
  if (!attrs || typeof attrs !== 'object') return null
  const a = attrs as Record<string, unknown>

  const customerId = a.customer_id
  if (typeof customerId !== 'string' && typeof customerId !== 'number') return null

  const storeId = a.store_id
  const storeIdStr = typeof storeId === 'number' ? String(storeId) : typeof storeId === 'string' ? storeId : null
  if (storeIdStr === null || storeIdStr !== config.storeId) return null

  if (typeof a.test_mode !== 'boolean' || a.test_mode !== config.expectTestMode) return null

  const urls = a.urls
  if (!urls || typeof urls !== 'object') return null
  const portalUrl = (urls as Record<string, unknown>).customer_portal
  if (portalUrl === null || portalUrl === undefined) return null
  if (!isValidHttpsUrl(portalUrl, config.checkoutHost!)) return null

  return portalUrl
}

export async function handlePortalLink(
  authHeader: string | null,
  rawBody: string,
  config: PortalConfig,
  deps: PortalHandlerDeps,
): Promise<PortalResult> {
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
  if (typeof householdId !== 'string' || !UUID.test(householdId)) return { httpStatus: 400, reason: 'invalid_body' }

  // Owner-only, and a non-member/non-existent household both resolve to 403
  // — this endpoint never reveals household existence to a non-member.
  const role = await deps.getHouseholdRole(householdId, user.id)
  if (role !== 'owner') return { httpStatus: 403, reason: 'not_owner' }

  // The Lemon Squeezy subscription id is resolved EXCLUSIVELY from our own
  // database — the request body carries no subscription/customer id or url
  // of any kind, so there is nothing for a caller to spoof here.
  const lsSubscriptionId = await deps.getSubscriptionId(householdId)
  if (!lsSubscriptionId) return { httpStatus: 404, reason: 'no_subscription' }

  let resp: ProviderResponse | null = null
  let threw = false
  try {
    resp = await deps.getSubscription(lsSubscriptionId)
  } catch {
    threw = true
  }

  let validatedUrl = resp && !threw ? validateProviderResponse(resp, config, lsSubscriptionId) : null

  // At most ONE controlled retry, only for a genuinely transient failure —
  // never for a definitive rejection (4xx), and the checkout POST elsewhere
  // in this stage is never retried at all.
  if (!validatedUrl && isTransientFailure(resp, threw)) {
    resp = null
    threw = false
    try {
      resp = await deps.getSubscription(lsSubscriptionId)
    } catch {
      threw = true
    }
    validatedUrl = resp && !threw ? validateProviderResponse(resp, config, lsSubscriptionId) : null
  }

  if (!validatedUrl) return { httpStatus: 500, reason: 'provider_error' }

  // Never cached, never logged, never persisted anywhere — returned to the
  // owner exactly once, as the only field in the response.
  return { httpStatus: 200, url: validatedUrl }
}
