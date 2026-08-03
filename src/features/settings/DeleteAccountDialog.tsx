import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Alert, Button, Input, Modal, useToast } from '@/components/ui'
import { PasswordInput } from '@/features/auth/components/PasswordInput'
import { TurnstileWidget } from '@/features/auth/components/TurnstileWidget'
import type { TurnstileWidgetHandle } from '@/features/auth/components/TurnstileWidget'
import { useAuth } from '@/features/auth/AuthProvider'
import { captchaEnabled } from '@/lib/env'
import { deleteAccount, reauthenticate } from '@/features/accountDeletion/deleteAccountService'
import type { DeleteAccountReasonCode } from '@/features/accountDeletion/deleteAccountService'
import { tk } from '@/i18n/tk'

/**
 * Etapa 7C.2c — the real, destructive account-deletion confirmation dialog.
 * Everything this dialog does is a thin orchestration over already-existing,
 * already-tested pieces: `reauthenticate()`/`deleteAccount()`
 * (deleteAccountService.ts), the same `captchaEnabled`/`TurnstileWidget`
 * pattern SignInPage.tsx already uses, and `authService.signOut()` (via
 * useAuth) — reused as-is so the AuthProvider's own existing SIGNED_OUT
 * listener clears the entire React Query cache (Security Gate 5S.5a), no
 * second cache-clearing mechanism is introduced here.
 *
 * The password lives ONLY in this component's own local state, is sent to
 * exactly one place (`reauthenticate()` -> Supabase Auth's own
 * `signInWithPassword()`), and is cleared on every exit path: close, error,
 * success, and unmount.
 */

const CONFIRMATION_PHRASE = 'DELETE'

type Step = 'form' | 'submitting' | 'success'

type FormError =
  | { kind: 'reauth'; errorKey: string }
  | { kind: 'delete'; reason: DeleteAccountReasonCode }
  | { kind: 'captcha' }

interface DeleteAccountDialogProps {
  open: boolean
  onClose: () => void
  /** Fired whenever the backend's own recheck reports a blocking state (403/409) — the caller re-fetches eligibility so the Settings section reflects the real, current reason. */
  onBlocked: () => void
}

const BLOCKING_REASON_KEY: Partial<Record<DeleteAccountReasonCode, string>> = {
  not_owner: 'settings:deleteAccount.notOwnerMessage',
  multiple_members: 'settings:deleteAccount.multipleMembersMessage',
  active_subscription: 'settings:deleteAccount.activeSubscriptionMessage',
  inconsistent_billing: 'settings:deleteAccount.inconsistentBillingMessage',
  grace_period: 'settings:deleteAccount.dialog.errorGracePeriod',
  inconsistent_deletion_state: 'settings:deleteAccount.dialog.errorInconsistentState',
}

function isBlockingReason(reason: DeleteAccountReasonCode): boolean {
  return reason in BLOCKING_REASON_KEY
}

export function DeleteAccountDialog({ open, onClose, onBlocked }: DeleteAccountDialogProps) {
  const { t } = useTranslation(['common', 'settings', 'auth'])
  const { user, signOut } = useAuth()
  const { toast } = useToast()
  const navigate = useNavigate()
  const captchaRef = useRef<TurnstileWidgetHandle>(null)

  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [captchaToken, setCaptchaToken] = useState<string | null>(null)
  const [step, setStep] = useState<Step>('form')
  const [error, setError] = useState<FormError | null>(null)

  const clearPassword = () => setPassword('')

  useEffect(() => {
    // Belt-and-suspenders: the password never survives an unmount either,
    // even if some future caller stops rendering this dialog mid-flow
    // without going through handleClose below.
    return () => clearPassword()
  }, [])

  // Every field resets whenever the dialog is closed and later reopened —
  // never carries a stale password/phrase/error into a fresh attempt.
  useEffect(() => {
    if (!open) {
      setPassword('')
      setConfirmation('')
      setCaptchaToken(null)
      setStep('form')
      setError(null)
    }
  }, [open])

  const busy = step === 'submitting'
  const canSubmit = password.length > 0 && confirmation === CONFIRMATION_PHRASE && !busy

  const handleClose = () => {
    if (busy) return
    setPassword('')
    setConfirmation('')
    setError(null)
    onClose()
  }

  const handleSubmit = async () => {
    if (!canSubmit || !user?.email) return

    if (captchaEnabled && !captchaToken) {
      setError({ kind: 'captcha' })
      return
    }

    setStep('submitting')
    setError(null)

    const reauth = await reauthenticate(user.email, password, captchaEnabled ? (captchaToken ?? undefined) : undefined)
    if (captchaEnabled) captchaRef.current?.reset()
    clearPassword()

    if (reauth.status === 'error') {
      setError({ kind: 'reauth', errorKey: reauth.errorKey })
      setStep('form')
      return
    }

    const result = await deleteAccount(reauth.accessToken)

    if (result.status === 'error') {
      setError({ kind: 'delete', reason: result.reason })
      setStep('form')
      if (isBlockingReason(result.reason)) onBlocked()
      return
    }

    // Success — clear everything, then the real, existing sign-out/cache-
    // clearing/redirect sequence. Order matters: the toast is fired before
    // navigating away so it is already mounted (ToastProvider wraps the
    // whole app, above the router — it survives the navigation below), then
    // sign-out flips auth status to unauthenticated (ProtectedRoute would
    // already redirect away from any /app/* route on its own), then this
    // component explicitly replaces history so Back can never return to a
    // now-defunct authenticated page.
    setStep('success')
    setConfirmation('')
    toast({ message: t('settings:deleteAccount.dialog.successMessage'), tone: 'positive' })
    await signOut()
    navigate('/auth/sign-in', { replace: true })
  }

  const errorMessage = (): string | null => {
    if (!error) return null
    if (error.kind === 'captcha') return tk(t, 'auth:errors.captchaRequired')
    if (error.kind === 'reauth') return tk(t, error.errorKey)
    const key = BLOCKING_REASON_KEY[error.reason]
    if (key) return tk(t, key)
    if (error.reason === 'invalid_confirmation') return t('settings:deleteAccount.dialog.errorInvalidConfirmation')
    if (error.reason === 'reauth_required' || error.reason === 'session_invalid' || error.reason === 'missing_token' || error.reason === 'invalid_token') {
      return t('settings:deleteAccount.dialog.errorSessionInvalid')
    }
    return t('settings:deleteAccount.dialog.errorGeneric')
  }

  const message = errorMessage()

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={t('settings:deleteAccount.dialog.title')}
      closeLabel={t('common:close')}
      footer={
        <>
          <Button variant="secondary" onClick={handleClose} disabled={busy}>
            {t('common:cancel')}
          </Button>
          <Button
            variant="danger"
            onClick={() => void handleSubmit()}
            loading={busy}
            disabled={!canSubmit}
          >
            {busy ? t('settings:deleteAccount.dialog.submitting') : t('settings:deleteAccount.dialog.submit')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Alert tone="warning">{t('settings:deleteAccount.dialog.warning')}</Alert>
        {message && <Alert tone="danger">{message}</Alert>}
        <PasswordInput
          label={t('auth:fields.password')}
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={busy}
        />
        <Input
          label={t('settings:deleteAccount.dialog.confirmLabel')}
          hint={t('settings:deleteAccount.dialog.confirmHint')}
          placeholder={CONFIRMATION_PHRASE}
          value={confirmation}
          onChange={(e) => setConfirmation(e.target.value)}
          disabled={busy}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        {captchaEnabled && <TurnstileWidget ref={captchaRef} onToken={setCaptchaToken} />}
      </div>
    </Modal>
  )
}
