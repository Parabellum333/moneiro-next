import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { defaultBackend, recordSurfaceVisit, surfaceForPathname } from './diagnosticsStore'

/**
 * AN-1 — records one surface visit per `/app/*` navigation. Mounted once in
 * `AppShell` (the layout route that persists across in-app navigation), so
 * every destination is covered without touching seven page components.
 * No-op unless the user opted in (see `diagnosticsStore`).
 */
export function useDiagnosticsVisit(): void {
  const { pathname } = useLocation()

  useEffect(() => {
    const surface = surfaceForPathname(pathname)
    if (surface) recordSurfaceVisit(defaultBackend(), surface)
  }, [pathname])
}
