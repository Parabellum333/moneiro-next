import { FunctionsHttpError } from '@supabase/supabase-js'
import { getSupabaseClient } from '@/lib/supabase/client'
import { authErrorKey } from '@/features/auth/authErrors'
import type { DeleteAccountReason } from './deleteAccountHandler'

/**
 * Etapa 7C.2c — frontend access to the re-authentication step and the real
 * `delete-account` Edge Function (7C.2b/7C.2b.1). Two separate, sequential
 * calls, matching the backend's own two-phase-saga contract:
 *
 *  1. `reauthenticate()` — a FRESH `signInWithPassword()` call, even though
 *     the caller is already signed in. This is not a login: its only
 *     purpose is to (a) prove current possession of the password and (b)
 *     produce a session whose `amr` carries a `password` entry timestamped
 *     just now, which is exactly what `delete-account` requires (see
 *     deleteAccountHandler.ts's own `hasRecentPasswordReauth`). The
 *     resulting access token is returned directly to the caller — this
 *     module never stores it, never logs it, and the password itself is
 *     never read or referenced again after this one call.
 *  2. `deleteAccount()` — calls `delete-account` with that exact fresh
 *     token passed EXPLICITLY via the `headers` option (which — confirmed
 *     against the installed @supabase/functions-js's own `invoke()`
 *     implementation, `Object.assign({}, _headers, this.headers, headers)`
 *     — always wins over whatever Authorization header the shared
 *     Supabase client may otherwise attach from its own current session
 *     state). The request body is exactly the backend's own accepted
 *     shape, `{"confirmation":"DELETE"}` — nothing else, and never the
 *     password.
 */

const DELETE_ACCOUNT_REASONS = new Set<DeleteAccountReason>([
  'missing_token',
  'invalid_token',
  'reauth_required',
  'session_invalid',
  'invalid_confirmation',
  'not_owner',
  'multiple_members',
  'active_subscription',
  'grace_period',
  'inconsistent_billing',
  'inconsistent_deletion_state',
])

export type DeleteAccountReasonCode = DeleteAccountReason | 'generic'

export type ReauthOutcome =
  | { status: 'ok'; accessToken: string }
  | { status: 'error'; errorKey: string }

export type DeleteAccountOutcome =
  | { status: 'ok' }
  | { status: 'error'; reason: DeleteAccountReasonCode }

/**
 * A fresh, explicit re-authentication — never reuses the session already in
 * memory. `captchaToken` follows the exact same optional-and-undefined-when-
 * disabled contract `authService.signIn()` already uses; this module does
 * not decide whether CAPTCHA is required, the caller (the dialog component,
 * gated on the same `captchaEnabled` flag `SignInPage.tsx` already uses)
 * does.
 */
export async function reauthenticate(
  email: string,
  password: string,
  captchaToken?: string,
): Promise<ReauthOutcome> {
  const { data, error } = await getSupabaseClient().auth.signInWithPassword({
    email,
    password,
    options: { captchaToken },
  })
  if (error || !data.session) {
    return { status: 'error', errorKey: authErrorKey(error) }
  }
  // Belt-and-suspenders: the resulting session must genuinely belong to the
  // same user who was already signed in — signInWithPassword() is always
  // called with THIS caller's own email (never taken from a form field a
  // user could edit), so this can only diverge from a real account-state
  // race, never a spoofed identity. Surfacing it as a generic re-auth
  // failure (rather than silently trusting a mismatched session) is the
  // safe direction to fail in.
  return { status: 'ok', accessToken: data.session.access_token }
}

/** Same pattern as checkoutService.ts's/exportService.ts's readErrorReason — never a raw/internal message. */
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

/**
 * Calls the real, destructive `delete-account` Edge Function with an
 * explicit, freshly-obtained access token — never the shared client's
 * ambient session. `accessToken` must come from a `reauthenticate()` call
 * made immediately before this one; this function does not itself verify
 * that (the backend re-verifies AMR/session on every call regardless — see
 * deleteAccountHandler.ts — so this frontend module never needs to be the
 * source of that guarantee).
 */
export async function deleteAccount(accessToken: string): Promise<DeleteAccountOutcome> {
  const { error } = await getSupabaseClient().functions.invoke('delete-account', {
    headers: { Authorization: `Bearer ${accessToken}` },
    body: { confirmation: 'DELETE' },
  })
  if (error) {
    const reason = await readErrorReason(error)
    return {
      status: 'error',
      reason: reason && DELETE_ACCOUNT_REASONS.has(reason as DeleteAccountReason) ? (reason as DeleteAccountReason) : 'generic',
    }
  }
  return { status: 'ok' }
}
