import { describe, expect, it, vi, beforeEach } from 'vitest'

const resendMock = vi.hoisted(() => vi.fn().mockResolvedValue({ error: null }))
vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({ auth: { resend: resendMock } }),
}))

import { authService } from './authService'

beforeEach(() => {
  resendMock.mockClear()
})

// Security Gate 5S.7b — `auth.resend({ type: 'signup' })` is the only Auth flow
// the installed SDK supports a `captchaToken` for that this app's
// `authService` was not yet passing it for (confirmed against
// node_modules/@supabase/auth-js/dist/module/lib/types.d.ts's `ResendParams`,
// which has `options.captchaToken?: string` for `type: 'signup'`).
describe('authService.resendVerification — CAPTCHA (5S.7b)', () => {
  it('omits captchaToken from the request when called without one (CAPTCHA disabled)', async () => {
    await authService.resendVerification('user@example.test')
    expect(resendMock).toHaveBeenCalledTimes(1)
    const call = resendMock.mock.calls[0]?.[0] as {
      options?: { captchaToken?: string }
    }
    expect(call.options?.captchaToken).toBeUndefined()
  })

  it('transmits a supplied captchaToken via options.captchaToken — the exact form the installed SDK expects', async () => {
    await authService.resendVerification(
      'user@example.test',
      'real-turnstile-token',
    )
    expect(resendMock).toHaveBeenCalledTimes(1)
    const call = resendMock.mock.calls[0]?.[0] as {
      options?: { captchaToken?: string }
    }
    expect(call.options?.captchaToken).toBe('real-turnstile-token')
  })
})
