import { OfflineBanner } from './OfflineBanner'
import { UpdateBanner } from './UpdateBanner'

/**
 * Etapa 9C — the app's global, always-mounted PWA chrome: connectivity and
 * update-available banners. Deliberately excludes the install CTA (that's
 * placed deliberately by its own callers — Settings, the public footer —
 * never force-mounted everywhere, per docs/pwa-architecture.md § 5.7's own
 * "no aggressive prompting" rule).
 */
export function PwaUxRoot() {
  return (
    <>
      <OfflineBanner />
      <UpdateBanner />
    </>
  )
}
