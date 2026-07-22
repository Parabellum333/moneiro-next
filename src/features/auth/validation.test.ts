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
      password: 'longenough1',
      confirmPassword: 'different1',
    })
    expect(mismatch.success).toBe(false)
    if (!mismatch.success) {
      expect(mismatch.error.issues[0]?.message).toBe(
        'auth.validation.passwordMismatch',
      )
    }

    expect(
      signUpSchema.safeParse({
        email: 'a@b.co',
        password: 'longenough1',
        confirmPassword: 'longenough1',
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
        password: 'longenough1',
        confirmPassword: 'longenough1',
      }).success,
    ).toBe(true)
  })
})
