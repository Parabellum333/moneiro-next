import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FunctionsHttpError } from '@supabase/supabase-js'
import { deleteAccount, reauthenticate } from './deleteAccountService'

/**
 * Etapa 7C.2c — unit tests for the frontend re-authentication/delete-account
 * client. Same shape as checkoutService.test.ts: `getSupabaseClient()` is the
 * only I/O boundary, mocked here so nothing reaches a real network or
 * Supabase project. The security-critical claims under test are: (1) the
 * password only ever reaches `signInWithPassword`, never `functions.invoke`;
 * (2) `deleteAccount` always sends the access token explicitly via `headers`,
 * never relying on the shared client's ambient session.
 */

const mockSignInWithPassword = vi.fn()
const mockInvoke = vi.fn()
vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({
    auth: { signInWithPassword: mockSignInWithPassword },
    functions: { invoke: mockInvoke },
  }),
}))

function httpError(body: unknown): FunctionsHttpError {
  return new FunctionsHttpError({ json: async () => body })
}

function malformedHttpError(): FunctionsHttpError {
  return new FunctionsHttpError({
    json: async () => {
      throw new Error('not json')
    },
  })
}

beforeEach(() => {
  mockSignInWithPassword.mockReset()
  mockInvoke.mockReset()
})

describe('reauthenticate', () => {
  it('calls signInWithPassword with exactly email/password, and returns the fresh access token', async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: { session: { access_token: 'fresh-token-123' } },
      error: null,
    })
    const result = await reauthenticate('user@example.test', 'CorrectHorseBattery1')
    expect(mockSignInWithPassword).toHaveBeenCalledWith({
      email: 'user@example.test',
      password: 'CorrectHorseBattery1',
      options: { captchaToken: undefined },
    })
    expect(mockSignInWithPassword).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ status: 'ok', accessToken: 'fresh-token-123' })
  })

  it('passes captchaToken through when provided', async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: { session: { access_token: 'fresh-token-123' } },
      error: null,
    })
    await reauthenticate('user@example.test', 'CorrectHorseBattery1', 'captcha-tok')
    expect(mockSignInWithPassword).toHaveBeenCalledWith({
      email: 'user@example.test',
      password: 'CorrectHorseBattery1',
      options: { captchaToken: 'captcha-tok' },
    })
  })

  it('maps a wrong password to the same invalid_credentials key authService.signIn uses', async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: { session: null },
      error: { code: 'invalid_credentials', message: 'bad' },
    })
    const result = await reauthenticate('user@example.test', 'WrongPassword1')
    expect(result).toEqual({ status: 'error', errorKey: 'auth:errors.invalidCredentials' })
  })

  it('treats an error-free but session-less response as an error too (never returns ok without a token)', async () => {
    mockSignInWithPassword.mockResolvedValue({ data: { session: null }, error: null })
    const result = await reauthenticate('user@example.test', 'CorrectHorseBattery1')
    expect(result.status).toBe('error')
  })

  it('never calls functions.invoke — reauthenticate only ever touches Supabase Auth', async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: { session: { access_token: 'fresh-token-123' } },
      error: null,
    })
    await reauthenticate('user@example.test', 'CorrectHorseBattery1')
    expect(mockInvoke).not.toHaveBeenCalled()
  })
})

describe('deleteAccount', () => {
  it('calls delete-account with the explicit Authorization header and exactly {confirmation: "DELETE"} — never the password', async () => {
    mockInvoke.mockResolvedValue({ data: { ok: true }, error: null })
    const result = await deleteAccount('fresh-token-123')
    expect(mockInvoke).toHaveBeenCalledWith('delete-account', {
      headers: { Authorization: 'Bearer fresh-token-123' },
      body: { confirmation: 'DELETE' },
    })
    expect(mockInvoke).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ status: 'ok' })
  })

  it('never includes a password field in the request body or headers', async () => {
    mockInvoke.mockResolvedValue({ data: { ok: true }, error: null })
    await deleteAccount('fresh-token-123')
    const options = mockInvoke.mock.calls[0]?.[1] as { headers: Record<string, string>; body: Record<string, unknown> }
    expect(JSON.stringify(options)).not.toMatch(/password/i)
  })

  it.each([
    'reauth_required',
    'session_invalid',
    'missing_token',
    'invalid_token',
    'invalid_confirmation',
    'not_owner',
    'multiple_members',
    'active_subscription',
    'grace_period',
    'inconsistent_billing',
    'inconsistent_deletion_state',
  ] as const)('maps a "%s" backend reason through unchanged', async (reason) => {
    mockInvoke.mockResolvedValue({ data: null, error: httpError({ error: reason }) })
    const result = await deleteAccount('fresh-token-123')
    expect(result).toEqual({ status: 'error', reason })
  })

  it('falls back to "generic" for a reason the backend contract never documents (e.g. generic_failure)', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: httpError({ error: 'generic_failure' }) })
    const result = await deleteAccount('fresh-token-123')
    expect(result).toEqual({ status: 'error', reason: 'generic' })
  })

  it('falls back to "generic" for a non-JSON error body', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: malformedHttpError() })
    const result = await deleteAccount('fresh-token-123')
    expect(result).toEqual({ status: 'error', reason: 'generic' })
  })

  it('falls back to "generic" for a network/relay failure (not a FunctionsHttpError at all)', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: new Error('network down') })
    const result = await deleteAccount('fresh-token-123')
    expect(result).toEqual({ status: 'error', reason: 'generic' })
  })
})
