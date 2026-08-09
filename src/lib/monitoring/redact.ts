import type { Breadcrumb, Event } from '@sentry/react'

/**
 * Etapa 11B.1 — pure, dependency-free redaction rules for the Sentry
 * integration (src/lib/monitoring/sentry.ts). Kept separate from the SDK
 * wiring so every rule here is unit-testable without touching @sentry/react
 * at all. This etapa's own rule is "prefer complete removal over partial
 * masking" — every function below drops a value entirely rather than
 * keeping a redacted-but-still-partially-useful version of it.
 */

const SENSITIVE_DATA_KEYS = [
  'headers',
  'request_headers',
  'response_headers',
  'cookies',
  'body',
  'request_body',
  'response_body',
  'data',
  'env',
  'query_string',
] as const

// JWT-shaped: three base64url segments separated by dots — this is exactly
// the shape of a Supabase access token, refresh token, service-role key,
// and this app's own anon/publishable key.
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*\b/g
const BEARER_PATTERN = /\bBearer\s+\S+/gi
const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g
// Supabase user/household/row ids are UUIDs; this also catches any other
// UUID-shaped identifier that might end up in a message or URL path.
const UUID_PATTERN = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi

/**
 * Strips the query string and fragment from a URL — never partially masked,
 * always removed entirely (this app's own REST/RPC calls carry household_id,
 * filters, and other identifiers as query parameters). Malformed/relative
 * input still has everything after the first `?`/`#` removed.
 */
export function stripQueryAndFragment(url: string): string {
  try {
    const parsed = new URL(url)
    return `${parsed.origin}${parsed.pathname}`
  } catch {
    return url.split(/[?#]/)[0] ?? ''
  }
}

/** Redacts tokens, emails, and UUID-shaped ids that could appear inside free-text error messages or breadcrumb messages. */
export function redactText(text: string): string {
  return text.replace(JWT_PATTERN, '[redacted-token]').replace(BEARER_PATTERN, '[redacted-token]').replace(EMAIL_PATTERN, '[redacted-email]').replace(UUID_PATTERN, '[redacted-id]')
}

function stripSensitiveDataKeys(data: Record<string, unknown>): Record<string, unknown> {
  const result = { ...data }
  for (const key of SENSITIVE_DATA_KEYS) delete result[key]
  return result
}

/**
 * beforeBreadcrumb — applied to every automatically-collected breadcrumb
 * (console, fetch/xhr, navigation). Drops headers/cookies/bodies entirely
 * (they are not part of this app's own fetch/xhr breadcrumb data by
 * default, but this stays defensive against a future SDK change or a
 * differently-shaped breadcrumb) and strips query strings/fragments from
 * every URL-shaped field.
 */
export function sanitizeBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb {
  const sanitized: Breadcrumb = { ...breadcrumb }
  if (sanitized.data) {
    const data = stripSensitiveDataKeys(sanitized.data)
    for (const urlKey of ['url', 'to', 'from'] as const) {
      const value = data[urlKey]
      if (typeof value === 'string') data[urlKey] = stripQueryAndFragment(value)
    }
    sanitized.data = data
  }
  if (typeof sanitized.message === 'string') sanitized.message = redactText(sanitized.message)
  return sanitized
}

/**
 * beforeSend — applied to every event right before it would be sent.
 * Removes anything user-identifying or financial that could have reached
 * the event via the SDK's own request/breadcrumb instrumentation, on top
 * of `dataCollection`'s own restrictions in sentry.ts (defense-in-depth,
 * not the only layer).
 */
export function sanitizeEvent<E extends Event>(event: E): E {
  const sanitized: E = { ...event }
  // Defense-in-depth: this app never calls Sentry.setUser(), but make it
  // structurally impossible for a user to ever leave the browser regardless.
  delete sanitized.user
  delete sanitized.extra
  if (sanitized.request) {
    const request = { ...sanitized.request }
    delete request.cookies
    delete request.headers
    delete request.data
    delete request.query_string
    delete request.env
    if (typeof request.url === 'string') request.url = stripQueryAndFragment(request.url)
    sanitized.request = request
  }
  if (sanitized.exception?.values) {
    sanitized.exception = {
      ...sanitized.exception,
      values: sanitized.exception.values.map((value) => (typeof value.value === 'string' ? { ...value, value: redactText(value.value) } : value)),
    }
  }
  if (typeof sanitized.message === 'string') sanitized.message = redactText(sanitized.message)
  if (sanitized.breadcrumbs) sanitized.breadcrumbs = sanitized.breadcrumbs.map(sanitizeBreadcrumb)
  return sanitized
}
