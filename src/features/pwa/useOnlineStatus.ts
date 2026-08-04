import { useEffect, useState } from 'react'

/**
 * Etapa 9C — purely event-driven (`online`/`offline`, browser-native, fired
 * by the network stack itself), never polled. This is deliberately the
 * ONLY signal this hook reacts to: a failed fetch (auth error, a real
 * server 500, an expired session) must never be reported as "offline" —
 * that would misinform the user about what actually went wrong
 * (docs/pwa-architecture.md § 5.5's own "no false offline classification"
 * rule). Callers needing to react to a specific request's own failure
 * should keep using that request's real error, not this hook.
 */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true))

  useEffect(() => {
    const goOnline = () => setOnline(true)
    const goOffline = () => setOnline(false)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [])

  return online
}
