import { useRef, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { MailCheck } from 'lucide-react'
import { Alert, Button } from '@/components/ui'
import { AuthLayout } from '../components/AuthLayout'
import { TurnstileWidget } from '../components/TurnstileWidget'
import type { TurnstileWidgetHandle } from '../components/TurnstileWidget'
import { authService } from '../authService'
import { useAuth } from '../AuthProvider'
import { tk } from '@/i18n/tk'
import { captchaEnabled } from '@/lib/env'

interface VerifyState {
  email?: string
}

export function VerifyEmailPage() {
  const { t } = useTranslation([
    'common',
    'navigation',
    'errors',
    'accessibility',
    'auth',
  ])
  const { status } = useAuth()
  const location = useLocation()
  const email = (location.state as VerifyState | null)?.email
  const [notice, setNotice] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [captchaToken, setCaptchaToken] = useState<string | null>(null)
  const captchaRef = useRef<TurnstileWidgetHandle>(null)

  // Arriving via the confirmation link establishes a session — go to the app.
  if (status === 'authenticated') return <Navigate to="/app/today" replace />

  // Security Gate 5S.7b — same fail-closed gate as SignUpPage/ForgotPasswordPage:
  // with CAPTCHA enabled, a resend is refused client-side (and reset never
  // runs, since no request was made) until a fresh token is solved.
  const resend = async () => {
    if (!email || sending) return
    if (captchaEnabled && !captchaToken) {
      setNotice('auth:errors.captchaRequired')
      return
    }
    setSending(true)
    setNotice(null)
    const { errorKey } = await authService.resendVerification(
      email,
      captchaEnabled ? (captchaToken ?? undefined) : undefined,
    )
    // Turnstile tokens are single-use — reset after every real attempt,
    // success or failure, so the next resend always requires a fresh solve.
    if (captchaEnabled) captchaRef.current?.reset()
    setNotice(errorKey ?? 'auth:verify.resent')
    setSending(false)
  }

  return (
    <AuthLayout
      title={t('auth:verify.title')}
      footer={
        <Link
          to="/auth/sign-in"
          className="font-medium text-primary hover:underline"
        >
          {t('auth:verify.backToSignIn')}
        </Link>
      }
    >
      <div className="flex flex-col gap-4">
        <span className="inline-flex h-12 w-12 items-center justify-center self-center rounded-lg bg-primary-soft text-primary">
          <MailCheck className="h-6 w-6" aria-hidden="true" />
        </span>
        <p className="text-center text-base text-ink-muted">
          {t('auth:verify.body')}
        </p>
        {notice && <Alert tone="info">{tk(t, notice)}</Alert>}
        {email && (
          <>
            {captchaEnabled && (
              <TurnstileWidget ref={captchaRef} onToken={setCaptchaToken} />
            )}
            <Button
              variant="secondary"
              fullWidth
              onClick={resend}
              loading={sending}
            >
              {t('auth:verify.resend')}
            </Button>
          </>
        )}
      </div>
    </AuthLayout>
  )
}
