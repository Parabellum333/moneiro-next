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

const newPassword = z
  .string()
  .min(8, 'auth:validation.passwordMin')
  .max(72, 'auth:validation.passwordMax')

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
