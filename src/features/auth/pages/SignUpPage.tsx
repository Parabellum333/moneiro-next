import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Input } from '@/components/ui'
import { AuthLayout } from '../components/AuthLayout'
import { PasswordInput } from '../components/PasswordInput'
import { TurnstileWidget } from '../components/TurnstileWidget'
import type { TurnstileWidgetHandle } from '../components/TurnstileWidget'
import { authService } from '../authService'
import { guardNewPassword } from '../pwnedPasswords'
import { signUpSchema } from '../validation'
import type { SignUpValues } from '../validation'
import { tk } from '@/i18n/tk'
import { captchaEnabled } from '@/lib/env'

export function SignUpPage() {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'auth'])
  const navigate = useNavigate()
  const [formError, setFormError] = useState<string | null>(null)
  const [captchaToken, setCaptchaToken] = useState<string | null>(null)
  const captchaRef = useRef<TurnstileWidgetHandle>(null)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignUpValues>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { email: '', password: '', confirmPassword: '' },
  })

  const onSubmit = async (values: SignUpValues) => {
    setFormError(null)
    if (captchaEnabled && !captchaToken) {
      setFormError('auth:errors.captchaRequired')
      return
    }
    const pwned = await guardNewPassword(values.password)
    if (pwned.errorKey) {
      setFormError(pwned.errorKey)
      return
    }
    const { errorKey } = await authService.signUp(
      { email: values.email, password: values.password },
      captchaEnabled ? (captchaToken ?? undefined) : undefined,
    )
    if (captchaEnabled) captchaRef.current?.reset()
    if (errorKey) {
      setFormError(errorKey)
      return
    }
    // Never reveal whether the address already exists: always route to the
    // neutral "check your email" screen.
    navigate('/auth/verify-email', { state: { email: values.email } })
  }

  return (
    <AuthLayout
      title={t('auth:signUp.title')}
      subtitle={t('auth:signUp.subtitle')}
      footer={
        <span>
          {t('auth:signUp.haveAccount')}{' '}
          <Link to="/auth/sign-in" className="font-medium text-primary hover:underline">
            {t('auth:signUp.signInLink')}
          </Link>
        </span>
      }
    >
      <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
        {formError && <Alert tone="danger">{tk(t, formError)}</Alert>}
        <Input
          label={t('auth:fields.email')}
          type="email"
          autoComplete="email"
          autoFocus
          error={errors.email ? tk(t, errors.email.message ?? '') : undefined}
          {...register('email')}
        />
        <PasswordInput
          label={t('auth:fields.password')}
          autoComplete="new-password"
          hint={t('auth:validation.passwordRequirements')}
          error={errors.password ? tk(t, errors.password.message ?? '') : undefined}
          {...register('password')}
        />
        <PasswordInput
          label={t('auth:fields.confirmPassword')}
          autoComplete="new-password"
          error={
            errors.confirmPassword
              ? tk(t, errors.confirmPassword.message ?? '')
              : undefined
          }
          {...register('confirmPassword')}
        />
        {captchaEnabled && <TurnstileWidget ref={captchaRef} onToken={setCaptchaToken} />}
        <Button type="submit" fullWidth size="lg" loading={isSubmitting}>
          {t('auth:signUp.submit')}
        </Button>
      </form>
    </AuthLayout>
  )
}
