import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RouteObject } from 'react-router-dom'

/**
 * Premium 1.0 Gate 4b — automated proof that every `/dev/*` harness route
 * (including the two added for accessibility scanning,
 * `/dev/app-shell/:context?` and `/dev/onboarding`) is absent from a real
 * production build. `src/app/routes.tsx` gates its entire dev-only block behind
 * `import.meta.env.DEV || import.meta.env.VITE_E2E === 'true'` at MODULE
 * LOAD TIME (a top-level `if`, not a per-render check) — a real
 * `vite build` sets `DEV: false` and never defines `VITE_E2E`, so this
 * suite forces that exact combination via `vi.stubEnv` + `vi.resetModules`
 * and re-imports the module fresh, rather than trusting the condition by
 * inspection alone.
 */

/**
 * Every route in this router is defined with its own absolute-style `path`
 * (e.g. `/dev/ui`, `/app`, `today` as a child of `/app`) rather than a
 * uniformly relative one, so this collects each route's own raw `path`
 * string as-is — no prefix concatenation — which is all that's needed to
 * check for a literal `/dev/` segment.
 */
function collectPaths(routes: RouteObject[]): string[] {
  return routes.flatMap((r) => {
    const own = r.path ? [r.path] : []
    return r.children ? [...own, ...collectPaths(r.children)] : own
  })
}

// Importing routes.tsx after resetModules intentionally transforms the whole
// route graph. A cold production-mode import is ~8s on the Windows CI-class
// workstation used for Gate 33, so Vitest's generic 5s ceiling tests machine
// speed rather than route isolation. Keep the headroom local to this file.
const ROUTER_IMPORT_TIMEOUT_MS = 15_000

describe('dev-only routes are excluded from a real production build', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('excludes every /dev/* route (including /dev/app-shell/:context? and /dev/onboarding) when DEV=false and VITE_E2E is unset', async () => {
    vi.stubEnv('DEV', false)
    vi.stubEnv('VITE_E2E', undefined)
    vi.resetModules()

    const { router } = await import('./routes')
    const paths = collectPaths(router.routes)
    const devPaths = paths.filter((p) => p.includes('/dev/'))

    expect(devPaths, `dev-only routes leaked into a DEV=false, no-VITE_E2E build: ${JSON.stringify(devPaths)}`).toEqual([])
  }, ROUTER_IMPORT_TIMEOUT_MS)

  it('sanity: the same routes ARE present when VITE_E2E=true (the mode Playwright a11y scans run under)', async () => {
    vi.stubEnv('DEV', false)
    vi.stubEnv('VITE_E2E', 'true')
    vi.resetModules()

    const { router } = await import('./routes')
    const paths = collectPaths(router.routes)

    expect(paths).toEqual(expect.arrayContaining(['/dev/app-shell/:context?', '/dev/onboarding']))
  }, ROUTER_IMPORT_TIMEOUT_MS)

  it('sanity: the same routes ARE present in a normal dev server (DEV=true)', async () => {
    vi.stubEnv('DEV', true)
    vi.stubEnv('VITE_E2E', undefined)
    vi.resetModules()

    const { router } = await import('./routes')
    const paths = collectPaths(router.routes)

    expect(paths).toEqual(expect.arrayContaining(['/dev/app-shell/:context?', '/dev/onboarding']))
  }, ROUTER_IMPORT_TIMEOUT_MS)
})
