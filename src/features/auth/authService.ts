import { getSupabaseClient } from '@/lib/supabase/client'

/** Absolute URL for an in-app path (used for email redirect links). */
function redirectTo(path: string): string {
  return `${window.location.origin}${path}`
}

export interface Credentials {
  email: string
  password: string
}

export interface AuthResult {
  /** Translation key for an error, or null on success. */
  errorKey: string | null
}

async function run(op: () => Promise<{ error: unknown }>): Promise<AuthResult> {
  try {
    const { error } = await op()
    if (error) {
      const { authErrorKey } = await import('./authErrors')
      return { errorKey: authErrorKey(error) }
    }
    return { errorKey: null }
  } catch (error) {
    const { authErrorKey } = await import('./authErrors')
    return { errorKey: authErrorKey(error) }
  }
}

export const authService = {
  signUp(
    { email, password }: Credentials,
    captchaToken?: string,
  ): Promise<AuthResult> {
    return run(() =>
      getSupabaseClient().auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: redirectTo('/auth/verify-email'),
          captchaToken,
        },
      }),
    )
  },

  signIn(
    { email, password }: Credentials,
    captchaToken?: string,
  ): Promise<AuthResult> {
    return run(() =>
      getSupabaseClient().auth.signInWithPassword({
        email,
        password,
        options: { captchaToken },
      }),
    )
  },

  requestPasswordReset(email: string, captchaToken?: string): Promise<AuthResult> {
    return run(() =>
      getSupabaseClient().auth.resetPasswordForEmail(email, {
        redirectTo: redirectTo('/auth/reset-password'),
        captchaToken,
      }),
    )
  },

  // `updateUser()` — used to finalize a password reset — has no `captchaToken`
  // option in the installed @supabase/supabase-js API (confirmed against
  // node_modules/@supabase/auth-js/dist/module/GoTrueClient.d.ts). CAPTCHA
  // cannot be wired into this flow; see docs/security.md.
  updatePassword(password: string): Promise<AuthResult> {
    return run(() => getSupabaseClient().auth.updateUser({ password }))
  },

  // Security Gate 5S.7b — `resend({ type: 'signup' })` is the only Auth flow
  // this app was still not sending a captchaToken for, even though the
  // installed SDK supports one for it (`ResendParams.options.captchaToken`,
  // confirmed against node_modules/@supabase/auth-js/dist/module/lib/
  // types.d.ts). `captchaToken` stays optional and undefined by default, so
  // this is a no-op change whenever CAPTCHA is disabled.
  resendVerification(email: string, captchaToken?: string): Promise<AuthResult> {
    return run(() =>
      getSupabaseClient().auth.resend({
        type: 'signup',
        email,
        options: {
          emailRedirectTo: redirectTo('/auth/verify-email'),
          captchaToken,
        },
      }),
    )
  },

  signOut(): Promise<AuthResult> {
    return run(() => getSupabaseClient().auth.signOut())
  },
}
