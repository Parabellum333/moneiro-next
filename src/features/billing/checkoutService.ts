import { FunctionsHttpError } from '@supabase/supabase-js'
import { getSupabaseClient } from '@/lib/supabase/client'

/**
 * Etapa 6B.3a — frontend access to the checkout-create/portal-link Edge
 * Functions (6B.2). Mirrors fxService.ts's own EdgeFxRateProvider pattern:
 * `functions.invoke()` attaches the caller's own Supabase session JWT
 * automatically — this module never reads or forwards a token itself, and
 * never sends anything beyond the handler's own safe contract (householdId,
 * billingPeriod). Price, variant, store, customer id, role, and redirect url
 * are never read from here — they are resolved entirely server-side.
 */

export type BillingPeriod = 'monthly' | 'annual'

export type CheckoutErrorReason =
  | 'not_owner'
  | 'existing_subscription'
  | 'checkout_in_progress'
  | 'period_conflict'
  | 'unauthorized'
  | 'generic'

export type CheckoutOutcome =
  | { status: 'ok'; url: string; expiresAt: string; reused: boolean }
  | { status: 'error'; reason: CheckoutErrorReason }

export type PortalErrorReason = 'not_owner' | 'no_subscription' | 'unauthorized' | 'generic'

export type PortalOutcome = { status: 'ok'; url: string } | { status: 'error'; reason: PortalErrorReason }

const CHECKOUT_REASONS = new Set<CheckoutErrorReason>([
  'not_owner',
  'existing_subscription',
  'checkout_in_progress',
  'period_conflict',
  'unauthorized',
])
const PORTAL_REASONS = new Set<PortalErrorReason>(['not_owner', 'no_subscription', 'unauthorized'])

/**
 * The handler's own JSON error body is `{ error: string }` (see
 * checkoutHandler.ts/portalHandler.ts's CheckoutResult/PortalResult ->
 * index.ts's json() mapping) — read from the raw Response FunctionsHttpError
 * carries as `.context` (per @supabase/functions-js's own documented
 * pattern). Never assumes a body exists; any parse failure or unrecognized
 * shape falls back to the generic reason, never a raw provider/internal
 * message.
 */
async function readErrorReason(error: unknown): Promise<string | null> {
  if (!(error instanceof FunctionsHttpError)) return null
  try {
    const body: unknown = await error.context.json()
    if (body && typeof body === 'object' && typeof (body as { error?: unknown }).error === 'string') {
      return (body as { error: string }).error
    }
  } catch {
    // Non-JSON or already-consumed body — generic fallback below.
  }
  return null
}

export async function createCheckout(householdId: string, billingPeriod: BillingPeriod): Promise<CheckoutOutcome> {
  const { data, error } = await getSupabaseClient().functions.invoke('checkout-create', {
    body: { householdId, billingPeriod },
  })
  if (error) {
    const reason = await readErrorReason(error)
    return { status: 'error', reason: reason && CHECKOUT_REASONS.has(reason as CheckoutErrorReason) ? (reason as CheckoutErrorReason) : 'generic' }
  }
  const body = data as { url: string; expiresAt: string; reused: boolean }
  return { status: 'ok', url: body.url, expiresAt: body.expiresAt, reused: body.reused }
}

export async function getPortalLink(householdId: string): Promise<PortalOutcome> {
  const { data, error } = await getSupabaseClient().functions.invoke('portal-link', {
    body: { householdId },
  })
  if (error) {
    const reason = await readErrorReason(error)
    return { status: 'error', reason: reason && PORTAL_REASONS.has(reason as PortalErrorReason) ? (reason as PortalErrorReason) : 'generic' }
  }
  const body = data as { url: string }
  return { status: 'ok', url: body.url }
}
