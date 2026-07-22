import { describe, expect, it } from 'vitest'
import { authErrorKey } from './authErrors'

describe('authErrorKey', () => {
  it('maps known codes to specific keys', () => {
    expect(authErrorKey({ code: 'invalid_credentials' })).toBe(
      'auth.errors.invalidCredentials',
    )
    expect(authErrorKey({ code: 'email_not_confirmed' })).toBe(
      'auth.errors.emailNotConfirmed',
    )
    expect(authErrorKey({ code: 'over_email_send_rate_limit' })).toBe(
      'auth.errors.rateLimited',
    )
  })

  it('never leaks user existence — unknown/other errors are generic', () => {
    expect(authErrorKey({ code: 'user_already_exists' })).toBe(
      'auth.errors.generic',
    )
    expect(authErrorKey({ code: 'user_not_found' })).toBe('auth.errors.generic')
    expect(authErrorKey(new Error('boom'))).toBe('auth.errors.generic')
    expect(authErrorKey(null)).toBe('auth.errors.generic')
  })
})
