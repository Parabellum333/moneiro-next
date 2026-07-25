import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Input } from '@/components/ui'
import { AuthLayout } from '../components/AuthLayout'
import { authService } from '../authService'
import { forgotPasswordSchema } from '../validation'
import type { ForgotPasswordValues } from '../validation'
import { tk } from '@/i18n/tk'

export function ForgotPasswordPage() {
  const { t } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'auth'])
  const [sent, setSent] = useState(false)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  })

  const onSubmit = async (values: ForgotPasswordValues) => {
    // Always show the same neutral confirmation — never reveal whether the
    // address is registered.
    await authService.requestPasswordReset(values.email)
    setSent(true)
  }

  return (
    <AuthLayout
      title={t('auth:forgot.title')}
      subtitle={sent ? undefined : t('auth:forgot.subtitle')}
      footer={
        <Link to="/auth/sign-in" className="font-medium text-primary hover:underline">
          {t('auth:verify.backToSignIn')}
        </Link>
      }
    >
      {sent ? (
        <Alert tone="info" title={t('auth:forgot.sentTitle')}>
          {t('auth:forgot.sentBody')}
        </Alert>
      ) : (
        <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
          <Input
            label={t('auth:fields.email')}
            type="email"
            autoComplete="email"
            autoFocus
            error={errors.email ? tk(t, errors.email.message ?? '') : undefined}
            {...register('email')}
          />
          <Button type="submit" fullWidth size="lg" loading={isSubmitting}>
            {t('auth:forgot.submit')}
          </Button>
        </form>
      )}
    </AuthLayout>
  )
}
