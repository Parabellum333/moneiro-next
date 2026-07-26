import { forwardRef, useEffect, useImperativeHandle, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert } from '@/components/ui'
import { turnstileSiteKey } from '@/lib/env'
import { tk } from '@/i18n/tk'
import { loadTurnstileScript } from './turnstileLoader'

/**
 * Security Gate 5S.3a — frontend-only Cloudflare Turnstile integration.
 * Direct script + explicit-render API (no React wrapper library): loads the
 * official Turnstile script at most once per page load (see
 * ./turnstileLoader), renders one widget into this component's own
 * container, and hands the resulting token to the parent via `onToken`. The
 * token lives only in the parent's React state — this component never
 * persists it anywhere (no storage, no URL, no logs).
 *
 * CAPTCHA is not yet enabled on Supabase remote (see docs/security.md) — this
 * component exists so the frontend is ready before that switch is flipped.
 */

export interface TurnstileWidgetHandle {
  /** Clears the current token and re-challenges — call after every Auth attempt. */
  reset: () => void
}

interface TurnstileWidgetProps {
  onToken: (token: string | null) => void
}

type Status = 'loading' | 'ready' | 'expired' | 'error'

export const TurnstileWidget = forwardRef<TurnstileWidgetHandle, TurnstileWidgetProps>(
  function TurnstileWidget({ onToken }, ref) {
    const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'auth'])
    const containerId = useId()
    const containerRef = useRef<HTMLDivElement>(null)
    const widgetIdRef = useRef<string | null>(null)
    const configError = !turnstileSiteKey
    const [status, setStatus] = useState<Status>(configError ? 'error' : 'loading')

    useImperativeHandle(
      ref,
      () => ({
        reset: () => {
          if (widgetIdRef.current && window.turnstile) {
            window.turnstile.reset(widgetIdRef.current)
          }
          onToken(null)
          if (!configError) setStatus('ready')
        },
      }),
      [onToken, configError],
    )

    useEffect(() => {
      if (configError) return
      let cancelled = false
      const container = containerRef.current
      loadTurnstileScript()
        .then(() => {
          if (cancelled || !container || !window.turnstile) return
          const widgetId = window.turnstile.render(container, {
            sitekey: turnstileSiteKey!,
            callback: (token) => {
              setStatus('ready')
              onToken(token)
            },
            'error-callback': () => {
              onToken(null)
              setStatus('error')
            },
            'expired-callback': () => {
              onToken(null)
              setStatus('expired')
              if (window.turnstile) window.turnstile.reset(widgetId)
            },
            theme: 'auto',
          })
          widgetIdRef.current = widgetId
          setStatus((s) => (s === 'loading' ? 'ready' : s))
        })
        .catch(() => {
          if (!cancelled) setStatus('error')
        })
      return () => {
        cancelled = true
        if (widgetIdRef.current && window.turnstile) {
          window.turnstile.remove(widgetIdRef.current)
          widgetIdRef.current = null
        }
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [configError])

    if (configError) {
      return <Alert tone="danger">{tk(t, 'auth:errors.captchaConfigError')}</Alert>
    }

    return (
      <div className="flex flex-col gap-2">
        {status === 'error' && (
          <Alert tone="danger">{tk(t, 'auth:errors.captchaUnavailable')}</Alert>
        )}
        {status === 'expired' && (
          <Alert tone="warning">{tk(t, 'auth:errors.captchaExpired')}</Alert>
        )}
        <div ref={containerRef} id={containerId} data-testid="turnstile-container" />
      </div>
    )
  },
)
