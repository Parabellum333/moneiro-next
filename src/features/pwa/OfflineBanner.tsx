import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WifiOff } from 'lucide-react'
import { Portal } from '@/components/ui'
import { useOnlineStatus } from './useOnlineStatus'

const BACK_ONLINE_DISPLAY_MS = 4000

/**
 * Etapa 9C — honest connectivity state only (docs/pwa-architecture.md
 * § 5.5): reacts exclusively to the browser's own `online`/`offline`
 * events (via useOnlineStatus), never to a request's own failure — an auth
 * error or a real server error is never relabeled "offline" here. A single
 * `role="status"` region (never a second, competing one) whose text swaps
 * in place, so assistive tech announces exactly one thing per transition.
 */
export function OfflineBanner() {
  const { t } = useTranslation('pwa')
  const online = useOnlineStatus()
  const [showBackOnline, setShowBackOnline] = useState(false)
  const wasOffline = useRef(false)

  useEffect(() => {
    if (!online) {
      wasOffline.current = true
      setShowBackOnline(false)
      return
    }
    if (!wasOffline.current) return
    wasOffline.current = false
    setShowBackOnline(true)
    const id = window.setTimeout(() => setShowBackOnline(false), BACK_ONLINE_DISPLAY_MS)
    return () => window.clearTimeout(id)
  }, [online])

  if (online && !showBackOnline) return null

  return (
    <Portal>
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 top-0 z-[55] flex justify-center p-4"
      >
        <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-border bg-surface px-4 py-2 shadow-pop">
          {!online && <WifiOff className="h-4 w-4 shrink-0 text-ink-subtle" aria-hidden="true" />}
          <p className="text-sm text-ink">{online ? t('offline.backOnline') : t('offline.message')}</p>
        </div>
      </div>
    </Portal>
  )
}
