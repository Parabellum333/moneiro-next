/**
 * Etapa 6B.1 — the pure Lemon Squeezy webhook request handler. All I/O
 * (reading env vars, calling the internal RPC) is injected, exactly like
 * `src/features/fx/edgeHandler.ts` (Security Gate 5S.7c.1b) — the SAME
 * function this module exports is what `supabase/functions/lemon-squeezy-
 * webhook/index.ts` calls directly (relative import, explicit `.ts`
 * extension so Deno can resolve it) and what `webhookHandler.test.ts`
 * unit-tests with synthetic, clearly-marked-as-test payloads. Production and
 * tests run the identical implementation.
 *
 * Never accesses Lemon Squeezy, never uses a Lemon Squeezy SDK, never reads
 * `Deno.env` itself (the entrypoint reads env vars and passes them in as
 * `WebhookConfig`).
 */

const HEX_64 = /^[0-9a-f]{64}$/i
const MAX_BODY_BYTES = 200_000 // Lemon Squeezy payloads are small JSON objects; generous but bounded
const MAX_ID_LEN = 64 // matches subscription_webhook_events.resource_id / *_id text CHECK constraints
const MAX_EVENT_NAME_LEN = 64 // matches subscription_webhook_events.event_name CHECK constraint
const ISO_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const SUBSCRIPTION_OBJECT_EVENTS = new Set([
  'subscription_created',
  'subscription_updated',
  'subscription_cancelled',
  'subscription_resumed',
  'subscription_expired',
  'subscription_paused',
  'subscription_unpaused',
])
const INVOICE_OBJECT_EVENTS = new Set([
  'subscription_payment_success',
  'subscription_payment_recovered',
  'subscription_payment_refunded',
  'subscription_payment_failed',
])
const KNOWN_SUBSCRIPTION_STATUSES = new Set([
  'on_trial', 'active', 'paused', 'past_due', 'unpaid', 'cancelled', 'expired',
])
const KNOWN_PAUSE_MODES = new Set(['free', 'void'])

export interface WebhookConfig {
  /** LEMON_SQUEEZY_WEBHOOK_SECRET. Missing -> every request fails closed with 500. */
  secret: string | undefined
  /** LEMON_SQUEEZY_STORE_ID. Missing/blank -> every request fails closed. */
  storeId: string | undefined
  /** LEMON_SQUEEZY_PRO_VARIANT_IDS, comma-separated. Missing/empty -> every subscription-object event fails closed. */
  allowedVariantIds: ReadonlySet<string> | undefined
  /** LEMON_SQUEEZY_EXPECT_TEST_MODE ('true' | 'false'). Missing/invalid -> every request fails closed. */
  expectTestMode: boolean | undefined
  /**
   * Etapa 7C.2b — MONEIRO_DELETION_TOMBSTONE_SECRET, a DIFFERENT secret from
   * `secret` above (never reused from LEMON_SQUEEZY_WEBHOOK_SECRET). Used
   * only to compute the tombstone-lookup HMACs below — never to verify the
   * webhook's own signature. Missing is NOT a fail-closed condition for the
   * whole webhook (this is a secondary safety net, not the primary auth
   * control): the customer/subscription id HMACs are simply omitted, so a
   * tombstone (if any exists for this event's subject) is never matched —
   * the exact same behavior this webhook already had before Etapa 7C.2b,
   * not a new failure mode.
   */
  tombstoneSecret: string | undefined
}

/** The already-validated, already-sanitized shape handed to the internal RPC — never the raw body, never unverified values. */
export interface SanitizedWebhookCall {
  lsSignature: string
  eventName: string
  resourceType: 'subscriptions' | 'subscription-invoices'
  resourceId: string
  testMode: boolean
  payload: Record<string, unknown>
}

export interface WebhookHandlerDeps {
  /** Calls the service_role-only process_lemon_squeezy_webhook RPC and returns its outcome string. */
  processWebhook(call: SanitizedWebhookCall): Promise<string>
}

export type WebhookResult =
  | { httpStatus: 500; reason: 'missing_secret' | 'config_invalid' | 'processing_failed' }
  | { httpStatus: 401; reason: 'missing_signature' | 'invalid_signature_format' | 'signature_mismatch' }
  | { httpStatus: 413; reason: 'payload_too_large' }
  | {
      httpStatus: 400
      reason:
        | 'invalid_json'
        | 'structure_invalid'
        | 'event_name_mismatch'
        | 'store_not_allowed'
        | 'variant_not_allowed'
        | 'test_mode_not_allowed'
        | 'field_invalid'
    }
  | { httpStatus: 200; outcome: string }

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  // Constructed from an explicit ArrayBuffer (not the bare-length overload)
  // so this is typed Uint8Array<ArrayBuffer>, satisfying BufferSource —
  // the bare-length overload infers the looser Uint8Array<ArrayBufferLike>.
  const bytes = new Uint8Array(new ArrayBuffer(hex.length / 2))
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return bytes
}

/**
 * HMAC-SHA256 verification over the raw body bytes via Web Crypto —
 * `crypto.subtle.verify` performs its own constant-time comparison
 * internally; this module never compares signature strings itself.
 */
async function verifySignature(rawBody: string, signatureHex: string, secret: string): Promise<boolean> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  return crypto.subtle.verify('HMAC', key, hexToBytes(signatureHex), enc.encode(rawBody))
}

/**
 * Etapa 7C.2b — the sign-side counterpart of `verifySignature` above (same
 * Web Crypto primitive, opposite key usage). Produces the lowercase hex
 * HMAC-SHA256 stored in `account_deletion_tombstones.resource_id_hmac` and
 * checked here against a live Lemon Squeezy id — the tombstone secret never
 * leaves this Edge Function, and the raw provider id is never stored
 * anywhere, only this one-way hash of it.
 */
async function computeHmac(value: string, secret: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const signature = await crypto.subtle.sign('HMAC', key, enc.encode(value))
  return Array.from(new Uint8Array(signature))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function isNonEmptyString(v: unknown, maxLen: number): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= maxLen
}
function isValidIsoTimestamp(v: unknown): v is string {
  if (typeof v !== 'string') return false
  const t = Date.parse(v)
  return Number.isFinite(t)
}
function isBoolean(v: unknown): v is boolean {
  return typeof v === 'boolean'
}

interface ParsedEnvelope {
  eventName: string
  customData: Record<string, unknown> | null
  metaTestMode: boolean | null
  resourceType: string
  resourceId: string
  attributes: Record<string, unknown>
}

/** Structural validation of the Lemon Squeezy envelope — {meta:{event_name,custom_data?,test_mode?}, data:{type,id,attributes}}. */
function parseEnvelope(json: unknown): ParsedEnvelope | null {
  if (!json || typeof json !== 'object') return null
  const obj = json as Record<string, unknown>
  const meta = obj.meta
  const data = obj.data
  if (!meta || typeof meta !== 'object' || !data || typeof data !== 'object') return null
  const metaObj = meta as Record<string, unknown>
  const dataObj = data as Record<string, unknown>

  const eventName = metaObj.event_name
  if (!isNonEmptyString(eventName, MAX_EVENT_NAME_LEN)) return null

  const customDataRaw = metaObj.custom_data
  const customData =
    customDataRaw && typeof customDataRaw === 'object' && !Array.isArray(customDataRaw)
      ? (customDataRaw as Record<string, unknown>)
      : null

  const metaTestMode = typeof metaObj.test_mode === 'boolean' ? metaObj.test_mode : null

  const resourceType = dataObj.type
  const resourceId = dataObj.id
  const attributes = dataObj.attributes
  if (!isNonEmptyString(resourceType, 32)) return null
  if (typeof resourceId !== 'string' && typeof resourceId !== 'number') return null
  const resourceIdStr = String(resourceId)
  if (resourceIdStr.length === 0 || resourceIdStr.length > MAX_ID_LEN) return null
  if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes)) return null

  return {
    eventName,
    customData,
    metaTestMode,
    resourceType,
    resourceId: resourceIdStr,
    attributes: attributes as Record<string, unknown>,
  }
}

/** Reads a string|number provider id and returns it as text, or null if absent/invalid. */
function idField(attrs: Record<string, unknown>, key: string): string | null {
  const v = attrs[key]
  if (typeof v === 'string' && v.length > 0 && v.length <= MAX_ID_LEN) return v
  if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  return null
}

function resolveTestMode(envelope: ParsedEnvelope): boolean | null {
  if (envelope.metaTestMode !== null) return envelope.metaTestMode
  const attrTestMode = envelope.attributes.test_mode
  return typeof attrTestMode === 'boolean' ? attrTestMode : null
}

function resolveHouseholdId(customData: Record<string, unknown> | null): string | null | 'invalid' {
  if (!customData) return null
  const raw = customData.household_id
  if (raw === undefined || raw === null) return null
  if (typeof raw !== 'string' || !ISO_UUID.test(raw)) return 'invalid'
  return raw
}

/** Same shape as resolveHouseholdId, for meta.custom_data.checkout_intent_id (6B.2). */
function resolveCheckoutIntentId(customData: Record<string, unknown> | null): string | null | 'invalid' {
  if (!customData) return null
  const raw = customData.checkout_intent_id
  if (raw === undefined || raw === null) return null
  if (typeof raw !== 'string' || !ISO_UUID.test(raw)) return 'invalid'
  return raw
}

/**
 * Builds the sanitized subscription-object payload for the RPC. Every field
 * is individually typed/length/format-checked here — nothing unverified
 * ever reaches the database. Returns null on any structural problem.
 */
function buildSubscriptionPayload(
  envelope: ParsedEnvelope,
  isSubscriptionCreated: boolean,
): Record<string, unknown> | null {
  const a = envelope.attributes
  const lsCustomerId = idField(a, 'customer_id')
  // For a subscription-object event, data.id IS the Lemon Squeezy
  // subscription id itself (already validated non-empty/bounded above).
  const lsSubscriptionId = envelope.resourceId
  const variantId = idField(a, 'variant_id')
  const status = a.status
  const providerUpdatedAt = a.updated_at
  if (
    lsCustomerId === null ||
    variantId === null ||
    typeof status !== 'string' ||
    !KNOWN_SUBSCRIPTION_STATUSES.has(status) ||
    !isValidIsoTimestamp(providerUpdatedAt)
  ) {
    return null
  }
  const pauseRaw = a.pause
  let pauseMode: string | null = null
  if (pauseRaw && typeof pauseRaw === 'object' && !Array.isArray(pauseRaw)) {
    const mode = (pauseRaw as Record<string, unknown>).mode
    if (typeof mode === 'string' && KNOWN_PAUSE_MODES.has(mode)) pauseMode = mode
    else return null // a pause object with an unrecognized mode is a structural problem, not silently dropped
  } else if (pauseRaw !== null && pauseRaw !== undefined) {
    return null
  }

  const householdResolved = resolveHouseholdId(envelope.customData)
  if (householdResolved === 'invalid') return null
  if (isSubscriptionCreated && householdResolved === null) return null

  // Etapa 6B.2 — subscription_created must additionally bind to the checkout
  // intent that produced it. checkout_intent_id (meta.custom_data) and
  // provider_created_at (data.attributes.created_at — the PROVIDER's own
  // creation time, never this webhook's receipt time) are only meaningful
  // for subscription_created; every other subscription-object event omits
  // them (the RPC never reads them outside that one branch).
  const checkoutIntentResolved = resolveCheckoutIntentId(envelope.customData)
  if (checkoutIntentResolved === 'invalid') return null
  if (isSubscriptionCreated && checkoutIntentResolved === null) return null

  const providerCreatedAt = a.created_at
  if (isSubscriptionCreated && !isValidIsoTimestamp(providerCreatedAt)) return null

  for (const val of [a.renews_at, a.ends_at, a.trial_ends_at]) {
    if (val !== null && val !== undefined && !isValidIsoTimestamp(val)) return null
  }

  return {
    household_id: householdResolved,
    checkout_intent_id: checkoutIntentResolved,
    provider_created_at: isSubscriptionCreated ? providerCreatedAt : null,
    ls_customer_id: lsCustomerId,
    ls_subscription_id: lsSubscriptionId,
    variant_id: variantId,
    status,
    pause_mode: pauseMode,
    renews_at: a.renews_at ?? null,
    ends_at: a.ends_at ?? null,
    trial_ends_at: a.trial_ends_at ?? null,
    provider_updated_at: providerUpdatedAt,
  }
}

/** Builds the sanitized invoice-object payload for the RPC. */
function buildInvoicePayload(envelope: ParsedEnvelope): Record<string, unknown> | null {
  const a = envelope.attributes
  const lsSubscriptionId = idField(a, 'subscription_id')
  const providerUpdatedAt = a.updated_at
  if (lsSubscriptionId === null || !isValidIsoTimestamp(providerUpdatedAt)) return null

  const refunded = a.refunded
  const invoiceStatus = a.status
  if (refunded !== undefined && !isBoolean(refunded)) return null
  if (invoiceStatus !== undefined && typeof invoiceStatus !== 'string') return null

  const householdResolved = resolveHouseholdId(envelope.customData)
  if (householdResolved === 'invalid') return null

  return {
    household_id: householdResolved,
    ls_subscription_id: lsSubscriptionId,
    invoice_id: envelope.resourceId,
    refunded: isBoolean(refunded) ? refunded : false,
    invoice_status: typeof invoiceStatus === 'string' ? invoiceStatus : null,
    provider_updated_at: providerUpdatedAt,
  }
}

/**
 * The full request lifecycle: verify the HMAC signature over the RAW body
 * BEFORE any JSON.parse, then validate structure/allowlist/fields, then call
 * the injected RPC. Every failure path returns a generic reason — the
 * `index.ts` entrypoint maps each to a fixed, non-descriptive HTTP response;
 * this function's own return value is for tests and internal logging only,
 * never serialized verbatim to the client.
 */
export async function handleLemonSqueezyWebhook(
  rawBody: string,
  headerSignature: string | null,
  headerEventName: string | null,
  config: WebhookConfig,
  deps: WebhookHandlerDeps,
): Promise<WebhookResult> {
  if (!config.secret) return { httpStatus: 500, reason: 'missing_secret' }
  if (!config.storeId || !config.allowedVariantIds || config.allowedVariantIds.size === 0 || config.expectTestMode === undefined) {
    return { httpStatus: 500, reason: 'config_invalid' }
  }

  // Byte length, not JS string length — a single non-ASCII char can be
  // multiple UTF-8 bytes, and the limit exists to bound real request size.
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return { httpStatus: 413, reason: 'payload_too_large' }
  }

  if (!headerSignature) return { httpStatus: 401, reason: 'missing_signature' }
  const signature = headerSignature.trim().toLowerCase()
  if (!HEX_64.test(signature)) return { httpStatus: 401, reason: 'invalid_signature_format' }

  // Signature verified over the exact raw bytes — before any parsing. Any
  // whitespace/body change produces a different HMAC and fails here.
  const validSignature = await verifySignature(rawBody, signature, config.secret)
  if (!validSignature) return { httpStatus: 401, reason: 'signature_mismatch' }

  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(rawBody)
  } catch {
    return { httpStatus: 400, reason: 'invalid_json' }
  }

  const envelope = parseEnvelope(parsedJson)
  if (!envelope) return { httpStatus: 400, reason: 'structure_invalid' }

  if (!headerEventName || headerEventName !== envelope.eventName) {
    return { httpStatus: 400, reason: 'event_name_mismatch' }
  }

  const testMode = resolveTestMode(envelope)
  if (testMode === null) return { httpStatus: 400, reason: 'field_invalid' }
  if (testMode !== config.expectTestMode) return { httpStatus: 400, reason: 'test_mode_not_allowed' }

  const storeId = idField(envelope.attributes, 'store_id')
  if (storeId === null || storeId !== config.storeId) return { httpStatus: 400, reason: 'store_not_allowed' }

  const isSubscriptionEvent = SUBSCRIPTION_OBJECT_EVENTS.has(envelope.eventName)
  const isInvoiceEvent = INVOICE_OBJECT_EVENTS.has(envelope.eventName)
  const isSubscriptionCreated = envelope.eventName === 'subscription_created'

  let resourceType: 'subscriptions' | 'subscription-invoices'
  let payload: Record<string, unknown> | null

  if (isSubscriptionEvent) {
    resourceType = 'subscriptions'
    payload = buildSubscriptionPayload(envelope, isSubscriptionCreated)
    if (payload === null) return { httpStatus: 400, reason: 'field_invalid' }
    // Plan/product identity is decided ONLY by variant id membership in the
    // allowlist — custom_data.plan (if a caller even sent one) is never read
    // anywhere in this module.
    if (!config.allowedVariantIds.has(payload.variant_id as string)) {
      return { httpStatus: 400, reason: 'variant_not_allowed' }
    }
  } else if (isInvoiceEvent) {
    resourceType = 'subscription-invoices'
    payload = buildInvoicePayload(envelope)
    if (payload === null) return { httpStatus: 400, reason: 'field_invalid' }
  } else {
    // A valid, signed, but unsupported event — recorded as ignored via the
    // RPC's own ledger claim, never rejected with a non-2xx (avoids a
    // pointless provider retry loop for something we deliberately don't handle).
    resourceType = 'subscriptions'
    payload = {}
  }

  // Etapa 7C.2b — tombstone-lookup HMACs, computed over whatever raw
  // provider id(s) this event's own payload already carries (never a new
  // network/DB read). Both are independently optional: an event missing
  // one of the two ids (e.g. a follow-up subscription event has no
  // ls_customer_id in its own payload) simply gets a null hash for that
  // one, and process_lemon_squeezy_webhook only ever matches against a
  // non-null hash — this can never produce a false tombstone match.
  let customerIdHmac: string | null = null
  let subscriptionIdHmac: string | null = null
  if (config.tombstoneSecret) {
    const rawCustomerId = payload.ls_customer_id
    const rawSubscriptionId = payload.ls_subscription_id
    if (typeof rawCustomerId === 'string' && rawCustomerId.length > 0) {
      customerIdHmac = await computeHmac(rawCustomerId, config.tombstoneSecret)
    }
    if (typeof rawSubscriptionId === 'string' && rawSubscriptionId.length > 0) {
      subscriptionIdHmac = await computeHmac(rawSubscriptionId, config.tombstoneSecret)
    }
  }

  let outcome: string
  try {
    outcome = await deps.processWebhook({
      lsSignature: signature,
      eventName: envelope.eventName,
      resourceType,
      resourceId: envelope.resourceId,
      testMode,
      payload: { ...payload, customer_id_hmac: customerIdHmac, subscription_id_hmac: subscriptionIdHmac },
    })
  } catch {
    // A DB/RPC error must never be reported as 200 — the provider needs to
    // retry. The specific error is never surfaced to the caller.
    return { httpStatus: 500, reason: 'processing_failed' }
  }

  return { httpStatus: 200, outcome }
}
