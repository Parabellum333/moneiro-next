/**
 * Etapa 6A.3b — the single parser for the machine-readable entitlement-limit
 * error every 6A.3a enforcement trigger raises identically
 * (raise_entitlement_limit_exceeded, 20260730094607): SQLSTATE 'MN001',
 * message 'entitlement_limit_exceeded', and a JSON `detail` payload
 * identifying feature/plan/limit_type/limit/current/period.
 *
 * Recognizes ONLY that exact code+message pair — any other Postgres/
 * PostgREST error (permission denied, a foreign key violation, a network
 * failure, …) returns null here and must keep using the app's existing error
 * handling. Never surfaces the raw `details` string (or any other database
 * text) to the UI; every field is individually validated before use, so a
 * malformed or unexpected payload also returns null rather than a partially
 * trusted result.
 */

export const ENTITLEMENT_FEATURES = [
  'accounts',
  'budgets',
  'recurring_rules',
  'goals',
  'statement_imports',
  'receipt_ocr',
] as const
export type EntitlementFeature = (typeof ENTITLEMENT_FEATURES)[number]

export const ENTITLEMENT_LIMIT_TYPES = ['active_count', 'monthly_quota'] as const
export type EntitlementLimitType = (typeof ENTITLEMENT_LIMIT_TYPES)[number]

export interface EntitlementLimitError {
  feature: EntitlementFeature
  /** The plan the server evaluated the request against ('free' in practice —
   *  Pro never raises this error — kept as the raw server string rather than
   *  re-narrowed, since this is display-only). */
  plan: string
  limitType: EntitlementLimitType
  limit: number
  current: number
  /** The UTC "YYYY-MM" period for a monthly_quota rejection; null for an
   *  active_count rejection. */
  period: string | null
}

const ERROR_CODE = 'MN001'
const ERROR_MESSAGE = 'entitlement_limit_exceeded'

function isEntitlementFeature(value: unknown): value is EntitlementFeature {
  return typeof value === 'string' && (ENTITLEMENT_FEATURES as readonly string[]).includes(value)
}

function isEntitlementLimitType(value: unknown): value is EntitlementLimitType {
  return typeof value === 'string' && (ENTITLEMENT_LIMIT_TYPES as readonly string[]).includes(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/**
 * Returns the parsed, validated error, or null if `error` is not this exact
 * entitlement-limit error (including any malformed payload masquerading as
 * one — fails closed to "not recognized" rather than half-trusting it).
 */
export function parseEntitlementLimitError(error: unknown): EntitlementLimitError | null {
  if (!error || typeof error !== 'object') return null
  const code = 'code' in error ? (error as { code: unknown }).code : undefined
  const message = 'message' in error ? (error as { message: unknown }).message : undefined
  if (code !== ERROR_CODE || message !== ERROR_MESSAGE) return null

  const rawDetails = 'details' in error ? (error as { details: unknown }).details : undefined
  if (typeof rawDetails !== 'string' || rawDetails.length === 0) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(rawDetails)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const d = parsed as Record<string, unknown>

  if (!isEntitlementFeature(d.feature)) return null
  if (typeof d.plan !== 'string' || d.plan.length === 0) return null
  if (!isEntitlementLimitType(d.limit_type)) return null
  if (!isFiniteNumber(d.limit)) return null
  if (!isFiniteNumber(d.current)) return null
  const period = typeof d.period === 'string' && d.period.length > 0 ? d.period : null

  return {
    feature: d.feature,
    plan: d.plan,
    limitType: d.limit_type,
    limit: d.limit,
    current: d.current,
    period,
  }
}
