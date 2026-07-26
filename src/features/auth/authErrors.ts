import type { AuthError } from '@supabase/supabase-js'

/**
 * Maps a Supabase auth error to a translation key under `auth:errors`.
 * Deliberately generic: it never reveals whether an email address exists.
 */
export function authErrorKey(error: unknown): string {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as AuthError).code)
      : ''

  switch (code) {
    case 'invalid_credentials':
    case 'invalid_grant':
      return 'auth:errors.invalidCredentials'
    case 'email_not_confirmed':
      return 'auth:errors.emailNotConfirmed'
    case 'weak_password':
      return 'auth:errors.weakPassword'
    case 'captcha_failed':
      return 'auth:errors.captchaFailed'
    case 'same_password':
      return 'auth:errors.samePassword'
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'auth:errors.rateLimited'
    case 'session_expired':
    case 'flow_state_expired':
      return 'auth:errors.linkExpired'
    default:
      return 'auth:errors.generic'
  }
}
