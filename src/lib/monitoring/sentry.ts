import type * as SentryReact from '@sentry/react'
import { sentryDsn, sentryEnabled } from '@/lib/env'
import { sanitizeBreadcrumb, sanitizeEvent } from './redact'

/**
 * Etapa 11B.1 — telemetry-off-by-default error monitoring (Decision log #7:
 * Sentry Developer Free, 0 USD/month). This etapa authorizes only local,
 * inert scaffolding: no Sentry project/org exists, no DSN is configured
 * anywhere in this repository, and nothing here ever makes a network
 * request as shipped. Remote activation (a real DSN, a CSP connect-src
 * update, and a real send-and-verify test) is a separate, later,
 * explicitly-approved etapa. Full data model: docs/security.md.
 *
 * `@sentry/react` is dynamically imported — never a static top-level import
 * — so the SDK's own code (tens of KB) is only ever fetched in the one case
 * this etapa ships with zero of: monitoring explicitly enabled with a real
 * DSN outside test mode. Every other environment (which, in this etapa, is
 * every environment) pays no bundle cost for it at all.
 */

let initialized = false
let sentryModule: typeof SentryReact | null = null

/**
 * Pure gating decision, kept separate from initMonitoring() so it is
 * directly unit-testable without fighting `import.meta.env`'s mutability
 * in a test runner. `mode === 'test'` is an unconditional kill switch — no
 * flag or DSN can override it — matching Vitest's own default of always
 * setting `MODE` to `'test'`.
 */
export function shouldInitializeMonitoring(mode: string, enabled: boolean, dsn: string | null): boolean {
  if (mode === 'test') return false
  return enabled && Boolean(dsn)
}

/**
 * Called once from src/main.tsx, before rendering, and never awaited there
 * — this function's own async/dynamic-import nature already means it can
 * never block the synchronous render call that follows it. Safe to call
 * unconditionally in every environment:
 * - `shouldInitializeMonitoring()` above decides whether to proceed at all
 *   (and, in every case, decides BEFORE the dynamic import is requested).
 * - A thrown error (a malformed DSN, or the import itself failing — e.g. an
 *   ad blocker) is caught here and never reaches the caller.
 */
export async function initMonitoring(): Promise<void> {
  if (!shouldInitializeMonitoring(import.meta.env.MODE, sentryEnabled, sentryDsn) || !sentryDsn) return
  try {
    const Sentry = await import('@sentry/react')
    Sentry.init({
      dsn: sentryDsn,
      environment: import.meta.env.MODE,
      // No `release` in this etapa — a build-time version stamp requires
      // its own CI wiring, deferred to the remote-activation etapa
      // alongside source maps (never uploaded here either).
      tracesSampleRate: 0,
      // Drop BrowserSession (a default integration that reports on every
      // page load/route change, not just on errors) — this integration's
      // one job is error monitoring, not usage/session analytics. No
      // tracing/replay/profiling/feedback integration is ever added.
      integrations: (defaults) => defaults.filter((integration) => integration.name !== 'BrowserSession'),
      // Every dataCollection key set explicitly: an omitted key falls back
      // to the SDK's own (more permissive) default, not to "disabled" —
      // see this project's own code-read of resolveDataCollectionOptions().
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: { request: false, response: false },
        httpBodies: [],
        urlQueryParams: false,
        graphQL: { document: false, variables: false },
        genAI: { inputs: false, outputs: false },
        databaseQueryData: false,
        stackFrameVariables: false,
        frameContextLines: 0,
      },
      beforeSend: (event) => sanitizeEvent(event),
      beforeBreadcrumb: (breadcrumb) => sanitizeBreadcrumb(breadcrumb),
    })
    sentryModule = Sentry
    initialized = true
  } catch {
    sentryModule = null
    initialized = false
  }
}

/** Exposed for tests and for callers that need to branch on monitoring state; capture* functions below never require this check themselves. */
export function isMonitoringInitialized(): boolean {
  return initialized
}

/**
 * Reports a genuinely unexpected error (see RouteErrorBoundary.tsx, the
 * app's single top-level error boundary). A no-op whenever monitoring never
 * initialized — including the (normal, expected) window between
 * `initMonitoring()` being called and its dynamic import resolving. Never
 * throws — a reporting failure must never become a second, user-visible
 * error on top of the one already being handled.
 */
export function captureUnexpectedError(error: unknown): void {
  if (!initialized || !sentryModule) return
  try {
    sentryModule.captureException(error)
  } catch {
    // swallow — see doc comment above
  }
}
