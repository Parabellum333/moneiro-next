import { describe, expect, it } from 'vitest'
import {
  forgotPasswordSchema,
  resetPasswordSchema,
  signInSchema,
  signUpSchema,
} from './validation'

describe('auth validation', () => {
  it('requires a valid email and a password on sign-in', () => {
    expect(signInSchema.safeParse({ email: '', password: '' }).success).toBe(false)
    expect(
      signInSchema.safeParse({ email: 'not-an-email', password: 'x' }).success,
    ).toBe(false)
    expect(
      signInSchema.safeParse({ email: 'a@b.co', password: 'x' }).success,
    ).toBe(true)
  })

  it('enforces password length and confirmation on sign-up', () => {
    const short = signUpSchema.safeParse({
      email: 'a@b.co',
      password: 'short',
      confirmPassword: 'short',
    })
    expect(short.success).toBe(false)

    const mismatch = signUpSchema.safeParse({
      email: 'a@b.co',
      password: 'Longenough1!',
      confirmPassword: 'Different1!',
    })
    expect(mismatch.success).toBe(false)
    if (!mismatch.success) {
      expect(mismatch.error.issues[0]?.message).toBe(
        'auth:validation.passwordMismatch',
      )
    }

    expect(
      signUpSchema.safeParse({
        email: 'a@b.co',
        password: 'Longenough1!',
        confirmPassword: 'Longenough1!',
      }).success,
    ).toBe(true)
  })

  it('rejects passwords longer than 72 characters', () => {
    const long = 'a'.repeat(73)
    expect(
      signUpSchema.safeParse({
        email: 'a@b.co',
        password: long,
        confirmPassword: long,
      }).success,
    ).toBe(false)
  })

  it('validates the forgot and reset schemas', () => {
    expect(forgotPasswordSchema.safeParse({ email: 'a@b.co' }).success).toBe(true)
    expect(
      resetPasswordSchema.safeParse({
        password: 'Longenough1!',
        confirmPassword: 'Longenough1!',
      }).success,
    ).toBe(true)
  })
})

describe('new-password complexity policy (5S.4b.1)', () => {
  const base = { email: 'a@b.co' }

  it('rejects a password under 8 characters, even with every class present', () => {
    const password = 'Aa1!aaa' // 7 characters
    expect(
      signUpSchema.safeParse({ ...base, password, confirmPassword: password }).success,
    ).toBe(false)
  })

  it('accepts a password of exactly 8 characters when every class is present', () => {
    const password = 'Aa1!aaaa' // 8 characters: lower, upper, digit, symbol
    expect(password).toHaveLength(8)
    expect(
      signUpSchema.safeParse({ ...base, password, confirmPassword: password }).success,
    ).toBe(true)
  })

  it('rejects a password over 72 characters, even with every class present', () => {
    const password = `Aa1!${'a'.repeat(69)}` // 73 characters, all classes present
    expect(password).toHaveLength(73)
    expect(
      signUpSchema.safeParse({ ...base, password, confirmPassword: password }).success,
    ).toBe(false)
  })

  it('rejects a password with no lowercase letter', () => {
    const password = 'AAAA111!'
    const result = signUpSchema.safeParse({ ...base, password, confirmPassword: password })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(
        result.error.issues.some((i) => i.message === 'auth:validation.passwordLowercase'),
      ).toBe(true)
    }
  })

  it('rejects a password with no uppercase letter', () => {
    const password = 'aaaa111!'
    const result = signUpSchema.safeParse({ ...base, password, confirmPassword: password })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(
        result.error.issues.some((i) => i.message === 'auth:validation.passwordUppercase'),
      ).toBe(true)
    }
  })

  it('rejects a password with no digit', () => {
    const password = 'Aaaaaaa!'
    const result = signUpSchema.safeParse({ ...base, password, confirmPassword: password })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(
        result.error.issues.some((i) => i.message === 'auth:validation.passwordDigit'),
      ).toBe(true)
    }
  })

  it('rejects a password with no symbol from the accepted Supabase set', () => {
    const password = 'Aaaaaaa1'
    const result = signUpSchema.safeParse({ ...base, password, confirmPassword: password })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(
        result.error.issues.some((i) => i.message === 'auth:validation.passwordSymbol'),
      ).toBe(true)
    }
  })

  it('rejects a password made entirely of spaces', () => {
    const password = '        ' // 8 spaces — no letter, digit, or accepted symbol
    expect(
      signUpSchema.safeParse({ ...base, password, confirmPassword: password }).success,
    ).toBe(false)
  })

  it('rejects a mismatched confirmation even when the password itself is valid', () => {
    const result = signUpSchema.safeParse({
      ...base,
      password: 'Aa1!aaaa',
      confirmPassword: 'Aa1!aaab',
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe('auth:validation.passwordMismatch')
    }
  })

  it('applies the identical policy to resetPasswordSchema', () => {
    const weak = 'aaaaaaaa'
    expect(
      resetPasswordSchema.safeParse({ password: weak, confirmPassword: weak }).success,
    ).toBe(false)
    const strong = 'Aa1!aaaa'
    expect(
      resetPasswordSchema.safeParse({ password: strong, confirmPassword: strong }).success,
    ).toBe(true)
  })

  it('does NOT apply the new-password complexity policy to signInSchema — existing users must still be able to sign in with an old-style password', () => {
    // Deliberately fails every new-password class check (no upper, no digit,
    // no symbol) — proves sign-in never runs the new policy.
    expect(
      signInSchema.safeParse({ email: 'a@b.co', password: 'alllowercaseandshort' }).success,
    ).toBe(true)
  })

  it('never trims the password — it is validated and preserved exactly as typed', () => {
    const padded = ' Aa1!aaaa' // a real leading space, otherwise a valid password
    const result = signUpSchema.safeParse({
      ...base,
      password: padded,
      confirmPassword: padded,
    })
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.password).toBe(padded)
  })
})
