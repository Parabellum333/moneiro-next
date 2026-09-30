/**
 * AN-1 — local-only, opt-in usage diagnostics.
 *
 * Privacy contract (enforced structurally by `diagnosticsBoundary.test.ts`):
 *
 * - Aggregated COUNTS only: per-surface visit counters. No timestamps, no
 *   identifiers (user/household/device), no financial values, no free-form
 *   strings — the event set is the closed `DIAGNOSTIC_SURFACES` list below,
 *   so no call site can smuggle PII through it.
 * - On this DEVICE only (`localStorage`, `moneiro.diagnostics.*` keys).
 *   This module performs zero network I/O of any kind.
 * - OFF by default. `recordSurfaceVisit` is a no-op until the user enables
 *   it in Settings; `resetAll` deletes everything.
 * - Counts are approximate diagnostics, not analytics: React 18 StrictMode
 *   double-invokes mount effects in dev builds only, so dev counts may read
 *   2×. Production builds mount once per navigation.
 */

export const DIAGNOSTIC_SURFACES = [
  'today',
  'money',
  'plans',
  'documents',
  'reports',
  'ai',
  'settings',
  'help',
] as const

export type DiagnosticSurface = (typeof DIAGNOSTIC_SURFACES)[number]

const ENABLED_KEY = 'moneiro.diagnostics.enabled'
const VISITS_KEY = 'moneiro.diagnostics.visits.v1'

export interface DiagnosticsBackend {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

function browserBackend(): DiagnosticsBackend | null {
  try {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return null
    // Probe once: private-mode Safari and similar throw on access.
    window.localStorage.getItem(ENABLED_KEY)
    return window.localStorage
  } catch {
    return null
  }
}

function emptyCounts(): Record<DiagnosticSurface, number> {
  return { today: 0, money: 0, plans: 0, documents: 0, reports: 0, ai: 0, settings: 0, help: 0 }
}

function readCounts(backend: DiagnosticsBackend | null): Record<DiagnosticSurface, number> {
  const counts = emptyCounts()
  if (!backend) return counts
  try {
    const raw = backend.getItem(VISITS_KEY)
    if (!raw) return counts
    const parsed = JSON.parse(raw) as Partial<Record<string, unknown>>
    for (const surface of DIAGNOSTIC_SURFACES) {
      const value = parsed[surface]
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
        counts[surface] = Math.floor(value)
      }
    }
  } catch {
    // Corrupt payload reads as empty; it is overwritten on the next record.
  }
  return counts
}

export function isEnabled(backend: DiagnosticsBackend | null): boolean {
  if (!backend) return false
  try {
    return backend.getItem(ENABLED_KEY) === '1'
  } catch {
    return false
  }
}

export function setEnabled(backend: DiagnosticsBackend | null, enabled: boolean): void {
  if (!backend) return
  try {
    if (enabled) backend.setItem(ENABLED_KEY, '1')
    else backend.removeItem(ENABLED_KEY)
  } catch {
    // Storage denial fails closed: stays effectively disabled.
  }
}

/** Records one visit. No-op unless opted in; unknown surfaces are ignored. */
export function recordSurfaceVisit(
  backend: DiagnosticsBackend | null,
  surface: string,
): void {
  if (!backend || !isEnabled(backend)) return
  if (!(DIAGNOSTIC_SURFACES as readonly string[]).includes(surface)) return
  const counts = readCounts(backend)
  counts[surface as DiagnosticSurface] += 1
  try {
    const payload: Record<string, number> = {}
    for (const key of DIAGNOSTIC_SURFACES) payload[key] = counts[key]
    backend.setItem(VISITS_KEY, JSON.stringify(payload))
  } catch {
    // Quota denial drops this increment; the store stays consistent.
  }
}

export function getVisits(backend: DiagnosticsBackend | null): Record<DiagnosticSurface, number> {
  if (!isEnabled(backend)) return emptyCounts()
  return readCounts(backend)
}

/** Deletes every diagnostic value (both keys). Disabling is separate. */
export function resetAll(backend: DiagnosticsBackend | null): void {
  if (!backend) return
  try {
    backend.removeItem(ENABLED_KEY)
    backend.removeItem(VISITS_KEY)
  } catch {
    // Best effort; nothing to roll back.
  }
}

/** Maps an `/app/*` pathname to its surface, or null outside the shell. */
export function surfaceForPathname(pathname: string): DiagnosticSurface | null {
  if (pathname === '/app/today' || pathname.startsWith('/app/today/')) return 'today'
  if (pathname === '/app/money' || pathname.startsWith('/app/money/')) return 'money'
  if (pathname === '/app/plans' || pathname.startsWith('/app/plans/')) return 'plans'
  if (pathname === '/app/documents' || pathname.startsWith('/app/documents/')) return 'documents'
  if (pathname === '/app/reports' || pathname.startsWith('/app/reports/')) return 'reports'
  if (pathname === '/app/ai' || pathname.startsWith('/app/ai/')) return 'ai'
  if (pathname === '/app/settings' || pathname.startsWith('/app/settings/')) return 'settings'
  if (pathname === '/app/help' || pathname.startsWith('/app/help/')) return 'help'
  return null
}

/** The app-wide singleton backend (browser storage, or null where absent). */
export function defaultBackend(): DiagnosticsBackend | null {
  return browserBackend()
}
