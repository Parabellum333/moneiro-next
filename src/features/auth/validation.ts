import { z } from 'zod'

/**
 * Auth form schemas. Error messages are i18n keys, resolved to text by the form
 * via `t(error.message)`. The password max (72) matches bcrypt's byte limit.
 */
const email = z
  .string()
  .trim()
  .min(1, 'auth:validation.emailRequired')
  .email('auth:validation.emailInvalid')

const ASCII_LOWERCASE = /[a-z]/
const ASCII_UPPERCASE = /[A-Z]/
const ASCII_DIGIT = /[0-9]/
// Security Gate 5S.4b.1 — the exact symbol set Supabase Auth's
// `lower_upper_letters_digits_symbols` password_requirements option accepts,
// verified against https://supabase.com/docs/guides/auth/password-security
// (checked 2026-07-27): ! @ # $ % ^ & * ( ) _ + - = [ ] { } ; ' \ : " | < > ? , . / ` ~
// Not an approximation (e.g. "any non-word character") — that would also
// accept a bare space, which this set deliberately excludes.
const SUPABASE_SYMBOL = /[!@#$%^&*()_+\-=[\]{};':"\\|<>?,./`~]/

/**
 * New-password policy (sign-up, password reset). Matches the target remote
 * Supabase Auth policy for 5S.4b.2 (min 8, complexity) — ahead of the remote
 * setting itself, which is still minimum 6 with no complexity requirement
 * (see docs/security.md, 5S.4a). The value is validated exactly as typed —
 * no `.trim()` — since silently altering a user's password before it's
 * stored would be a correctness bug, not a convenience.
 */
const newPassword = z
  .string()
  .min(8, 'auth:validation.passwordMin')
  .max(72, 'auth:validation.passwordMax')
  .regex(ASCII_LOWERCASE, 'auth:validation.passwordLowercase')
  .regex(ASCII_UPPERCASE, 'auth:validation.passwordUppercase')
  .regex(ASCII_DIGIT, 'auth:validation.passwordDigit')
  .regex(SUPABASE_SYMBOL, 'auth:validation.passwordSymbol')

export const signInSchema = z.object({
  email,
  password: z.string().min(1, 'auth:validation.passwordRequired'),
})

export const signUpSchema = z
  .object({
    email,
    password: newPassword,
    confirmPassword: z.string().min(1, 'auth:validation.confirmRequired'),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'auth:validation.passwordMismatch',
  })

export const forgotPasswordSchema = z.object({ email })

export const resetPasswordSchema = z
  .object({
    password: newPassword,
    confirmPassword: z.string().min(1, 'auth:validation.confirmRequired'),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'auth:validation.passwordMismatch',
  })

export type SignInValues = z.infer<typeof signInSchema>
export type SignUpValues = z.infer<typeof signUpSchema>
export type ForgotPasswordValues = z.infer<typeof forgotPasswordSchema>
export type ResetPasswordValues = z.infer<typeof resetPasswordSchema>
