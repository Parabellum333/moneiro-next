import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Input } from '@/components/ui'
import { AuthLayout } from '../components/AuthLayout'
import { PasswordInput } from '../components/PasswordInput'
import { authService } from '../authService'
import { signInSchema } from '../validation'
import type { SignInValues } from '../validation'
import { tk } from '@/i18n/tk'

export function SignInPage() {
  const { t } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'auth'])
  const [formError, setFormError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignInValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: '', password: '' },
  })

  const onSubmit = async (values: SignInValues) => {
    setFormError(null)
    const { errorKey } = await authService.signIn(values)
    if (errorKey) setFormError(errorKey)
    // On success the auth listener flips status and the route guard redirects.
  }

  return (
    <AuthLayout
      title={t('auth:signIn.title')}
      subtitle={t('auth:signIn.subtitle')}
      footer={
        <span>
          {t('auth:signIn.noAccount')}{' '}
          <Link to="/auth/sign-up" className="font-medium text-primary hover:underline">
            {t('auth:signIn.signUpLink')}
          </Link>
        </span>
      }
    >
      <form
        noValidate
        onSubmit={handleSubmit(onSubmit)}
        className="flex flex-col gap-4"
      >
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
          autoComplete="current-password"
          error={errors.password ? tk(t, errors.password.message ?? '') : undefined}
          {...register('password')}
        />
        <div className="text-end">
          <Link
            to="/auth/forgot-password"
            className="text-sm font-medium text-primary hover:underline"
          >
            {t('auth:signIn.forgotLink')}
          </Link>
        </div>
        <Button type="submit" fullWidth size="lg" loading={isSubmitting}>
          {t('auth:signIn.submit')}
        </Button>
      </form>
    </AuthLayout>
  )
}
