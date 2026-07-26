import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Input } from '@/components/ui'
import { AuthLayout } from '../components/AuthLayout'
import { PasswordInput } from '../components/PasswordInput'
import { authService } from '../authService'
import { guardNewPassword } from '../pwnedPasswords'
import { signUpSchema } from '../validation'
import type { SignUpValues } from '../validation'
import { tk } from '@/i18n/tk'

export function SignUpPage() {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'auth'])
  const navigate = useNavigate()
  const [formError, setFormError] = useState<string | null>(null)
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
    const pwned = await guardNewPassword(values.password)
    if (pwned.errorKey) {
      setFormError(pwned.errorKey)
      return
    }
    const { errorKey } = await authService.signUp({
      email: values.email,
      password: values.password,
    })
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
        <Button type="submit" fullWidth size="lg" loading={isSubmitting}>
          {t('auth:signUp.submit')}
        </Button>
      </form>
    </AuthLayout>
  )
}
