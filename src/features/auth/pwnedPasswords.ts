/**
 * F-03 — MITIGATED ON FREE (see docs/security.md). Supabase's native leaked-
 * password protection needs the Pro plan; this is a temporary, free,
 * application-level compensating control using the HaveIBeenPwned Pwned
 * Passwords range API (k-anonymity): only the first 5 hex characters of the
 * candidate password's SHA-1 hash ever leave the browser. The password, its
 * full hash, its suffix, the response body and the check result are never
 * persisted, logged, or sent anywhere else.
 *
 * https://haveibeenpwned.com/API/v3#SearchingPwnedPasswordsByRange
 */

const DEFAULT_BASE_URL = 'https://api.pwnedpasswords.com/range'
/** Blocks the submit button for at most this long before failing safe (closed). */
const DEFAULT_TIMEOUT_MS = 8000

export interface PwnedPasswordsConfig {
  baseUrl?: string
  timeoutMs?: number
}

export type PwnedCheckStatus = 'safe' | 'pwned' | 'unavailable'

export interface PwnedCheckResult {
  status: PwnedCheckStatus
}

async function sha1Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input)
  const digest = await crypto.subtle.digest('SHA-1', bytes)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
}

const RANGE_LINE = /^([0-9A-Fa-f]{35}):(\d+)$/

/**
 * Parses a Pwned Passwords range body (CRLF or LF separated) into a suffix ->
 * count map, dropping padding entries (count 0). Returns null when the body
 * has no line matching the protocol's shape at all — treated as an invalid
 * response by the caller, never silently as "safe".
 */
function parseRangeResponse(body: string): Map<string, number> | null {
  const lines = body.split(/\r\n|\n/)
  const counts = new Map<string, number>()
  let validLines = 0
  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue
    const match = RANGE_LINE.exec(line)
    if (!match) continue
    validLines++
    const suffix = match[1]!.toUpperCase()
    const count = Number(match[2])
    if (count > 0) counts.set(suffix, count)
  }
  return validLines > 0 ? counts : null
}

/**
 * Checks a candidate password against Pwned Passwords. GET-only, no API key
 * (the service is free and keyless), `Add-Padding: true` so the response size
 * doesn't leak which prefix was queried, no credentials, no referrer. Any
 * non-2xx status, timeout, network error, or a body that doesn't parse as a
 * valid range response resolves to `unavailable` — never silently `safe`.
 */
export async function checkPasswordPwned(
  password: string,
  config: PwnedPasswordsConfig = {},
): Promise<PwnedCheckResult> {
  const baseUrl = config.baseUrl ?? DEFAULT_BASE_URL
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS

  const hash = await sha1Hex(password)
  const prefix = hash.slice(0, 5)
  const suffix = hash.slice(5)

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(`${baseUrl}/${prefix}`, {
      method: 'GET',
      headers: { 'Add-Padding': 'true' },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    })
    if (!response.ok) return { status: 'unavailable' }
    const body = await response.text()
    const counts = parseRangeResponse(body)
    if (!counts) return { status: 'unavailable' }
    return { status: counts.has(suffix) ? 'pwned' : 'safe' }
  } catch {
    return { status: 'unavailable' }
  } finally {
    clearTimeout(timer)
  }
}

function pwnedCheckErrorKey(result: PwnedCheckResult): string | null {
  switch (result.status) {
    case 'pwned':
      return 'auth:errors.passwordPwned'
    case 'unavailable':
      return 'auth:errors.passwordCheckUnavailable'
    case 'safe':
      return null
  }
}

/**
 * Single reusable gate for every flow that establishes a new password
 * (sign-up, reset). Mirrors `AuthResult` so callers compose it exactly like an
 * `authService` call: a non-null `errorKey` means "do not call Auth".
 * Deliberately NOT used for sign-in with an existing password.
 */
export async function guardNewPassword(
  password: string,
  config?: PwnedPasswordsConfig,
): Promise<{ errorKey: string | null }> {
  const result = await checkPasswordPwned(password, config)
  return { errorKey: pwnedCheckErrorKey(result) }
}
