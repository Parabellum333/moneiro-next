import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Portal } from '@/components/ui'
import { applyPwaUpdate, subscribePwaRegistration, type PwaRegistrationState } from './registerServiceWorker'

/**
 * Etapa 9C — the update-notify UI Etapa 9B's own registerServiceWorker.ts
 * doc comment reserved for this etapa. `needRefresh` means a new service
 * worker is already fully installed and waiting — nothing here ever
 * applies it without an explicit click (docs/pwa-architecture.md § 5.6).
 */
export function UpdateBanner() {
  const { t } = useTranslation('pwa')
  const [state, setState] = useState<PwaRegistrationState>({
    needRefresh: false,
    offlineReady: false,
    registerError: null,
  })
  const [dismissed, setDismissed] = useState(false)
  const [status, setStatus] = useState<'idle' | 'updating' | 'error'>('idle')
  // `updateSW(true)` (inside applyPwaUpdate) reloads the page itself once the
  // new worker takes control — this ref only guards against a second click
  // firing a second, redundant update/reload while the first is in flight.
  const inFlight = useRef(false)

  useEffect(() => subscribePwaRegistration(setState), [])

  if (!state.needRefresh || dismissed) return null

  const onUpdateNow = () => {
    if (inFlight.current) return
    inFlight.current = true
    setStatus('updating')
    applyPwaUpdate()
      .catch(() => {
        // A real failure (not a false "success") — let the user retry rather
        // than silently pretending the update applied.
        inFlight.current = false
        setStatus('error')
      })
  }

  return (
    <Portal>
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[55] flex justify-center p-4 sm:justify-end"
      >
        <div className="pointer-events-auto flex w-full max-w-sm flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-pop">
          <p className="text-sm text-ink">{t('update.available')}</p>
          {status === 'error' && <p className="text-sm text-danger">{t('update.error')}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="md" onClick={() => setDismissed(true)} disabled={status === 'updating'}>
              {t('update.later')}
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={onUpdateNow}
              loading={status === 'updating'}
              disabled={status === 'updating'}
            >
              {status === 'updating' ? t('update.updating') : t('update.updateNow')}
            </Button>
          </div>
        </div>
      </div>
    </Portal>
  )
}
