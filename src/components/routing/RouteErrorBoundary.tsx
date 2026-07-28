import { useEffect, useRef } from 'react'
import { useNavigate, useRouteError, isRouteErrorResponse } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'

/** Matches the browser's own wording for a failed dynamic `import()` (chunk load). */
const CHUNK_LOAD_ERROR_PATTERN =
  /dynamically imported module|importing a module script failed|loading chunk/i

function isChunkLoadError(error: unknown): boolean {
  if (isRouteErrorResponse(error)) return false
  const message = error instanceof Error ? error.message : String(error)
  return CHUNK_LOAD_ERROR_PATTERN.test(message)
}

/**
 * Security Gate 5S.6a — replaces React Router's own default error screen
 * (which renders "Unexpected Application Error!" plus the raw error message
 * and, in dev, the raw stack trace directly into the DOM — confirmed by
 * reading react-router's own fallback implementation, not assumed) with a
 * calm, localized, accessible state. Wired as the top-level `errorElement`
 * in src/app/routes.tsx, so it covers every route — public, Auth,
 * onboarding, and `/app` — via React Router's normal error bubbling: an
 * uncaught error in any descendant route reaches the nearest ancestor
 * `errorElement`, and this is the only one in the tree.
 *
 * The caught error is intentionally never logged (no `console.*`) or
 * rendered here — it may carry request/response details, including
 * financial data, from whatever failed. Server-side observability and
 * reporting are a separate, later operational stage (see docs/security.md).
 */
export function RouteErrorBoundary() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const error = useRouteError()
  const { status } = useAuth()
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  const handleRetry = () => {
    if (isChunkLoadError(error)) {
      // A stale/missing build asset needs a real network fetch of a fresh
      // index.html + asset manifest — an in-app (client-only) retry cannot
      // fix this, so a controlled full reload is the correct, one-time fix.
      window.location.reload()
      return
    }
    // Re-navigating to the current entry clears React Router's error state
    // for this route and re-attempts rendering it — no page reload, no lost
    // Supabase session, no automatic retry loop (only runs on this explicit
    // click).
    void navigate(0)
  }

  const goSafe = () => {
    void navigate(status === 'authenticated' ? '/app/today' : '/auth/sign-in', {
      replace: true,
    })
  }

  return (
    <div
      role="alert"
      className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center justify-center gap-4 px-4 text-center"
    >
      <h2
        ref={headingRef}
        tabIndex={-1}
        className="text-lg font-semibold text-ink outline-none"
      >
        {t('errors:routeErrorTitle')}
      </h2>
      <p className="text-sm text-ink-muted">{t('errors:routeErrorBody')}</p>
      <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:justify-center">
        <Button onClick={handleRetry}>{t('errors:retry')}</Button>
        <Button variant="secondary" onClick={goSafe}>
          {status === 'authenticated' ? t('errors:goHome') : t('errors:goToSignIn')}
        </Button>
      </div>
    </div>
  )
}
