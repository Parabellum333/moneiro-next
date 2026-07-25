import { useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { MailCheck } from 'lucide-react'
import { Alert, Button } from '@/components/ui'
import { AuthLayout } from '../components/AuthLayout'
import { authService } from '../authService'
import { useAuth } from '../AuthProvider'
import { tk } from '@/i18n/tk'

interface VerifyState {
  email?: string
}

export function VerifyEmailPage() {
  const { t } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'auth'])
  const { status } = useAuth()
  const location = useLocation()
  const email = (location.state as VerifyState | null)?.email
  const [notice, setNotice] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

  // Arriving via the confirmation link establishes a session — go to the app.
  if (status === 'authenticated') return <Navigate to="/app/today" replace />

  const resend = async () => {
    if (!email || sending) return
    setSending(true)
    setNotice(null)
    const { errorKey } = await authService.resendVerification(email)
    setNotice(errorKey ?? 'auth:verify.resent')
    setSending(false)
  }

  return (
    <AuthLayout
      title={t('auth:verify.title')}
      footer={
        <Link to="/auth/sign-in" className="font-medium text-primary hover:underline">
          {t('auth:verify.backToSignIn')}
        </Link>
      }
    >
      <div className="flex flex-col gap-4">
        <span className="inline-flex h-12 w-12 items-center justify-center self-center rounded-lg bg-primary-soft text-primary">
          <MailCheck className="h-6 w-6" aria-hidden="true" />
        </span>
        <p className="text-center text-base text-ink-muted">{t('auth:verify.body')}</p>
        {notice && <Alert tone="info">{tk(t, notice)}</Alert>}
        {email && (
          <Button variant="secondary" fullWidth onClick={resend} loading={sending}>
            {t('auth:verify.resend')}
          </Button>
        )}
      </div>
    </AuthLayout>
  )
}
