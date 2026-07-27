/**
 * Security Gate 5S.4c.2a — tab-scoped persistence for the password-recovery
 * grant that `ResetPasswordPage` gates on (`AuthProvider`'s `isRecovery`).
 *
 * `isRecovery` used to live only in React state, so it reset to `false` on
 * every reload — a real recovery session (already authenticated by Supabase)
 * would land back on the neutral "request a new link" panel after a refresh,
 * even though the session was still genuinely valid. This module lets that
 * grant survive a refresh in the SAME browser tab, without ever writing a
 * token, password, or link anywhere: it stores only a user id and an expiry
 * timestamp, in `sessionStorage` (cleared when the tab closes, never shared
 * with other tabs, never sent over the network).
 *
 * This is defense-in-depth for the client-side gate only. It does not, and
 * cannot, replace a server-side "secure password change" control — the
 * authority for whether `updateUser({ password })` is allowed to run is
 * always Supabase Auth's own session validity, not this marker. A forged or
 * replayed marker with no matching real session grants nothing: `AuthProvider`
 * only ever honors it alongside a session it independently obtained from
 * Supabase via `getSession()`/`onAuthStateChange`.
 */

const STORAGE_KEY = 'moneiro.auth.recovery'

/**
 * How long a recovery grant survives a refresh before it must be re-earned by
 * a fresh email link. Matches the 15-minute AAL1 session window already
 * configured on `moneiro-dev` (docs/security.md, 5S.4a) — long enough to read
 * and fill the form once, short enough that a grant left open in a shared or
 * abandoned tab does not linger indefinitely.
 */
export const RECOVERY_SESSION_TTL_MS = 15 * 60 * 1000

interface RecoveryMarker {
  userId: string
  expiresAt: number
}

function isRecoveryMarker(value: unknown): value is RecoveryMarker {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Record<string, unknown>).userId === 'string' &&
    typeof (value as Record<string, unknown>).expiresAt === 'number'
  )
}

function readMarker(): RecoveryMarker | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    return isRecoveryMarker(parsed) ? parsed : null
  } catch {
    // Malformed JSON, or sessionStorage unavailable (private-mode/disabled
    // storage) — treat as no grant. Fails safe.
    return null
  }
}

/**
 * Records that this tab just observed a genuine `PASSWORD_RECOVERY` auth
 * event for `userId`. Call this ONLY from that event handler — never
 * speculatively, and never from anything driven by a URL parameter alone.
 */
export function markRecoverySession(userId: string): void {
  try {
    const marker: RecoveryMarker = {
      userId,
      expiresAt: Date.now() + RECOVERY_SESSION_TTL_MS,
    }
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(marker))
  } catch {
    // sessionStorage unavailable — the current page load still has isRecovery
    // true from the live event; it just will not survive a refresh.
  }
}

/**
 * True only if a marker exists, belongs to exactly `userId`, and has not
 * expired. A marker for any other user — or none at all — never grants
 * recovery access, so a stale grant can never be reused across an account
 * switch in the same tab.
 */
export function hasValidRecoverySession(
  userId: string | null | undefined,
): boolean {
  if (!userId) return false
  const marker = readMarker()
  if (!marker) return false
  if (marker.userId !== userId) return false
  if (Date.now() >= marker.expiresAt) return false
  return true
}

/**
 * Ends the recovery grant. Called after a successful password change, on
 * sign-out, and whenever the active session no longer matches the marker
 * (expired, or a different user) — so nothing lingers to be reused.
 */
export function clearRecoverySession(): void {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // ignore — nothing to clean up if storage is unavailable
  }
}
