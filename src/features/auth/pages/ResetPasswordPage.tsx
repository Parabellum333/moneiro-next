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
  const { t } = useTranslation([
    'common',
    'navigation',
    'errors',
    'accessibility',
    'auth',
  ])
  const navigate = useNavigate()
  const { status, isRecovery, completeRecovery } = useAuth()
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
    // Security Gate 5S.4c.2a — the password is now changed; end the recovery
    // grant so a later visit to this route (e.g. the browser back button)
    // never shows the form again for the same recovery session.
    completeRecovery()
    navigate('/app/today', { replace: true })
  }

  // Wait for the recovery session (from the email link) to be restored.
  if (status === 'loading') return <FullScreenLoader />

  // Security Gate 5S.4c.2 / 5S.4c.2a — the form finalizes a password change via
  // `updateUser({ password })`, which acts on WHATEVER session is currently
  // active. It must therefore be reachable ONLY from a genuine password-recovery
  // session (the `PASSWORD_RECOVERY` event, tracked as `isRecovery` in
  // AuthProvider and backed by a tab-scoped marker — see recoverySession.ts —
  // so the grant also survives a refresh in this same tab) — never from an
  // ordinary signed-in session that merely navigated here, and never when
  // signed out. Both of those get the neutral "request a new link" panel
  // instead of the form. This client-side gate is defense-in-depth: the real
  // authority is always Supabase Auth's own session, independently re-checked
  // on every load; it does not replace a server-side secure-password-change
  // control.
  //
  // This branch deliberately does NOT navigate away: a real recovery session
  // briefly renders here as plain `authenticated` before its `PASSWORD_RECOVERY`
  // event lands (auth-js dispatches it on a `setTimeout(…, 0)`, after
  // `getSession()` has already resolved). Redirecting on that transient frame
  // would abort the legitimate recovery flow; showing a non-navigating panel
  // that re-renders into the form once `isRecovery` flips true is safe.
  if (!isRecovery) {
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
      <form
        noValidate
        onSubmit={handleSubmit(onSubmit)}
        className="flex flex-col gap-4"
      >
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
