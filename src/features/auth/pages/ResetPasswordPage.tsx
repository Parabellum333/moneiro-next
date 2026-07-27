import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useTranslation } from 'react-i18next'
import { Alert, Button } from '@/components/ui'
import { FullScreenLoader } from '@/components/routing/FullScreenLoader'
import { AuthLayout } from '../components/AuthLayout'
import { PasswordInput } from '../components/PasswordInput'
import { authService } from '../authService'
import { useAuth } from '../AuthProvider'
import { guardNewPassword } from '../pwnedPasswords'
import { resetPasswordSchema } from '../validation'
import type { ResetPasswordValues } from '../validation'
import { tk } from '@/i18n/tk'

export function ResetPasswordPage() {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'auth'])
  const navigate = useNavigate()
  const { status } = useAuth()
  const [formError, setFormError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: '', confirmPassword: '' },
  })

  const onSubmit = async (values: ResetPasswordValues) => {
    setFormError(null)
    const pwned = await guardNewPassword(values.password)
    if (pwned.errorKey) {
      setFormError(pwned.errorKey)
      return
    }
    const { errorKey } = await authService.updatePassword(values.password)
    if (errorKey) {
      setFormError(errorKey)
      return
    }
    navigate('/app/today', { replace: true })
  }

  // Wait for the recovery session (from the email link) to be restored.
  if (status === 'loading') return <FullScreenLoader />

  if (status === 'unauthenticated') {
    return (
      <AuthLayout
        title={t('auth:reset.title')}
        footer={
          <Link
            to="/auth/forgot-password"
            className="font-medium text-primary hover:underline"
          >
            {t('auth:reset.requestNew')}
          </Link>
        }
      >
        <Alert tone="warning" title={t('auth:reset.expiredTitle')}>
          {t('auth:reset.expiredBody')}
        </Alert>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title={t('auth:reset.title')} subtitle={t('auth:reset.subtitle')}>
      <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
        {formError && <Alert tone="danger">{tk(t, formError)}</Alert>}
        <PasswordInput
          label={t('auth:fields.newPassword')}
          autoComplete="new-password"
          autoFocus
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
        <Button type="submit" fullWidth size="lg" loading={isSubmitting}>
          {t('auth:reset.submit')}
        </Button>
      </form>
    </AuthLayout>
  )
}
