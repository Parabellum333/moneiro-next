import { Navigate, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { ReactNode } from 'react'
import { Alert, Button } from '@/components/ui'
import { useDisplayMode } from './useDisplayMode'
import { advancedToolRouteFor } from './displayMode'

/**
 * Premium 1.0 Gate 12-b — § 7's rule for an Advanced route reached in Simple.
 *
 * OWNER APPROVED at Gate 3a and reconfirmed for this gate:
 *
 *  * an Advanced TOOL route redirects to its parent section, with `replace`
 *    so Back does not bounce the reader straight into the redirect again;
 *  * the parent explains why, in non-blaming words, and offers ONE tap that
 *    switches the mode for good — not a trip through Settings;
 *  * no auto-return in V1, because returning safely means proving nothing
 *    unauthorized renders mid-transition, and that proof does not exist yet;
 *  * a detail page for the reader's OWN record never redirects — see
 *    `AdvancedRecordNotice`.
 *
 * This guard is a DISPLAY rule and nothing else. It runs inside
 * `ProtectedRoute`, so authentication, onboarding, RLS and every entitlement
 * check still happen exactly as they did before — a redirect here can no more
 * grant access than it can revoke it.
 */

/** Where a redirect parks its explanation, so the parent can render it. */
const REASON_KEY = 'advancedRouteReason'

export function AdvancedRouteGuard({ children }: { children: ReactNode }) {
  const location = useLocation()
  const { isSimple } = useDisplayMode()
  const route = advancedToolRouteFor(location.pathname)

  if (!isSimple || !route) return <>{children}</>

  return (
    <Navigate
      to={route.parent}
      replace
      state={{ [REASON_KEY]: route.capability }}
    />
  )
}

/**
 * The message the parent section shows after such a redirect.
 *
 * Deliberately worded and styled UNLIKE any Pro upsell: this is a free,
 * instant, reversible display choice, and making it look like a paywall would
 * teach people that half the app is locked when none of it is.
 */
export function AdvancedRedirectNotice({ reason: forced }: { reason?: string } = {}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'settings'])
  const location = useLocation()
  const { setMode, isSimple } = useDisplayMode()
  const state = location.state as Record<string, unknown> | null
  const reason = forced ?? state?.[REASON_KEY]

  if (!reason || !isSimple) return null

  return (
    <div data-advanced-redirect-notice={String(reason)}>
      <Alert tone="info" title={t('settings:displayMode.advancedFeature')}>
        <div className="flex flex-col items-start gap-3">
          <span>{t('settings:displayMode.reassurance')}</span>
          <Button
            variant="secondary"
            onClick={() => setMode('advanced')}
            data-advanced-switch=""
          >
            {t('settings:displayMode.switchToAdvanced')}
          </Button>
        </div>
      </Alert>
    </div>
  )
}

/**
 * § 7's justified exception, rendered on the reader's OWN record.
 *
 * All five approved conditions hold where this is used: hiding the page would
 * put the reader's own data out of reach; it exposes no unauthorized function
 * (the Advanced actions are simply not rendered); the reason is visible; the
 * page keeps its normal back link; and the behaviour is covered by tests.
 */
export function AdvancedRecordNotice() {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'settings'])
  const { setMode } = useDisplayMode()

  return (
    <div data-advanced-record-notice="">
      <Alert tone="info" title={t('settings:displayMode.advancedFeature')}>
        <div className="flex flex-col items-start gap-3">
          <span>{t('settings:displayMode.readOnlyInSimple')}</span>
          <Button
            variant="secondary"
            onClick={() => setMode('advanced')}
            data-advanced-switch=""
          >
            {t('settings:displayMode.switchToAdvanced')}
          </Button>
        </div>
      </Alert>
    </div>
  )
}
