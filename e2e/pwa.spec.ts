import { test, expect } from '@playwright/test'

/**
 * Etapa 9C — real-browser proof against a real `npm run build && npm run
 * preview` (this suite's own webServer, § 1.16), driven exclusively through
 * Playwright CLI — never Claude Browser. Complements
 * src/features/pwa/pwaBuild.test.ts's static analysis of the built
 * `dist/sw.js` with what can only be proven live: the service worker
 * actually reaching `activated`, and Cache Storage's real, empirical
 * contents after real navigation.
 *
 * Explicitly NOT attempted here (documented limitation, not silently
 * skipped): triggering a real `beforeinstallprompt`/native install dialog.
 * Chromium only fires it under its own, non-deterministic installability
 * heuristics that cannot be forced from a test — install UX correctness is
 * covered by the real unit/component suite
 * (src/features/pwa/InstallAppButton.test.tsx), and real native-dialog
 * behavior requires manual verification on a real device (see
 * docs/pwa-architecture.md § 10 / docs/security.md's 9C entry). Likewise,
 * the full update flow (a second, differing build installing as "waiting")
 * requires two distinct deployed builds — out of scope for a single-build
 * suite; this file only proves no update banner appears spuriously against
 * a single, unchanged build.
 */

const NEVER_CACHE_PATTERNS = [/supabase/i, /pwnedpasswords/i, /challenges\.cloudflare/i, /lemonsqueezy|lemon-squeezy|pay\.moneiro/i]

async function cacheStorageReport(page: import('@playwright/test').Page) {
  return page.evaluate(async () => {
    const names = await caches.keys()
    const out: Record<string, { url: string; method: string; hasAuthHeader: boolean }[]> = {}
    for (const name of names) {
      const cache = await caches.open(name)
      const requests = await cache.keys()
      out[name] = requests.map((r) => ({
        url: r.url,
        method: r.method,
        hasAuthHeader: r.headers.has('authorization'),
      }))
    }
    return out
  })
}

test.describe('manifest', () => {
  test('manifest.webmanifest is accessible and correct', async ({ request }) => {
    const response = await request.get('/manifest.webmanifest')
    expect(response.status()).toBe(200)
    const manifest = await response.json()
    expect(manifest.name).toBe('Moneiro — Personal Finance Manager')
    expect(manifest.display).toBe('standalone')
    expect(manifest.icons).toHaveLength(4)
  })
})

test.describe('service worker', () => {
  test('registers and reaches activated', async ({ page }) => {
    await page.goto('/')
    const activeState = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready
      for (let i = 0; i < 30 && reg.active?.state !== 'activated'; i++) {
        await new Promise((r) => setTimeout(r, 100))
      }
      return reg.active?.state ?? null
    })
    expect(activeState).toBe('activated')
  })
})

test.describe('navigation', () => {
  test('the public app boots and renders real content', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('body')).toContainText(/Moneiro/)
  })

  test('/app/today unauthenticated redirects to sign-in', async ({ page }) => {
    await page.goto('/app/today')
    await expect(page).toHaveURL(/\/auth\/sign-in/)
  })
})

test.describe('offline UX', () => {
  test('shows the offline banner while offline, and clears it on reconnect', async ({ page, context }) => {
    // This suite's own locale is 'ro-RO' (playwright.config.ts) — pin the UI
    // language deterministically via the app's own detection mechanism
    // (moneiro.language in localStorage) rather than writing a regex that
    // has to match either language's translated copy.
    await page.addInitScript(() => window.localStorage.setItem('moneiro.language', 'en'))
    await page.goto('/')
    // Let the lazy `public` i18n namespace chunk finish fetching before going
    // offline — toggling offline mid-fetch would fail that one-shot request
    // and leave the page showing raw i18n keys for the rest of the test,
    // unrelated to (and masking) what this test actually verifies.
    await page.waitForLoadState('networkidle')

    await context.setOffline(true)
    await expect(page.getByText('You’re offline. Financial data and account actions need a connection.')).toBeVisible()

    await context.setOffline(false)
    await expect(page.getByText('You’re back online.')).toBeVisible()
    await expect(page.getByText('You’re back online.')).toBeHidden({ timeout: 6000 })
  })

  test('an offline reload of a deep link still serves the app shell with the offline banner', async ({
    page,
    context,
  }) => {
    // Gate 39 — the deterministic fallback boundary: the service worker serves
    // the precached shell (all app chunks are precached build outputs, so no
    // lazy-chunk fetch can fail), and the app itself reports the honest
    // connectivity state instead of the browser's offline dinosaur page.
    await page.addInitScript(() => window.localStorage.setItem('moneiro.language', 'en'))
    await page.goto('/pricing')
    await page.waitForLoadState('networkidle')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

    // The worker installs asynchronously (precache download) and, with
    // `registerType: 'prompt'` (no clientsClaim), only controls pages loaded
    // after activation. Both must settle before offline means anything.
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready
      for (let i = 0; i < 100 && reg.active?.state !== 'activated'; i++) {
        await new Promise((r) => setTimeout(r, 100))
      }
      if (reg.active?.state !== 'activated') throw new Error('SW never activated')
    })
    await page.reload()
    await page.waitForLoadState('networkidle')
    await page.evaluate(async () => {
      for (let i = 0; i < 100 && !navigator.serviceWorker.controller; i++) {
        await new Promise((r) => setTimeout(r, 100))
      }
      if (!navigator.serviceWorker.controller) throw new Error('SW never took control')
    })

    await context.setOffline(true)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(
      page.getByText('You’re offline. Financial data and account actions need a connection.'),
    ).toBeVisible()

    await context.setOffline(false)
  })
})

test.describe('update UX — baseline only (see file header for the documented limitation)', () => {
  test('no update banner appears spuriously on a normal, unchanged load', async ({ page }) => {
    await page.goto('/')
    await page.waitForTimeout(1000)
    await expect(page.getByText(/new version of Moneiro/i)).toHaveCount(0)
  })
})

test.describe('Cache Storage — the never-cache policy, proven live', () => {
  test('contains zero entries from any denylisted origin (Supabase/HIBP/Turnstile/Lemon Squeezy)', async ({ page }) => {
    await page.goto('/')
    await page.evaluate(async () => navigator.serviceWorker.ready)
    const report = await cacheStorageReport(page)
    const allUrls = Object.values(report).flatMap((entries) => entries.map((e) => e.url))
    for (const pattern of NEVER_CACHE_PATTERNS) {
      const offenders = allUrls.filter((u) => pattern.test(u))
      expect(offenders, `cache contains a ${pattern} URL`).toEqual([])
    }
  })

  test('contains zero non-GET cached requests', async ({ page }) => {
    await page.goto('/')
    await page.evaluate(async () => navigator.serviceWorker.ready)
    const report = await cacheStorageReport(page)
    const nonGet = Object.values(report)
      .flat()
      .filter((e) => e.method !== 'GET')
    expect(nonGet).toEqual([])
  })

  test('contains zero cached requests carrying an Authorization header', async ({ page }) => {
    await page.goto('/')
    await page.evaluate(async () => navigator.serviceWorker.ready)
    const report = await cacheStorageReport(page)
    const withAuth = Object.values(report)
      .flat()
      .filter((e) => e.hasAuthHeader)
    expect(withAuth).toEqual([])
  })

  test('every non-precache runtime cache contains only the approved Tesseract CDN origins', async ({ page }) => {
    await page.goto('/')
    await page.evaluate(async () => navigator.serviceWorker.ready)
    const report = await cacheStorageReport(page)
    for (const [cacheName, entries] of Object.entries(report)) {
      if (cacheName.startsWith('workbox-precache')) continue
      for (const entry of entries) {
        const allowed = entry.url.includes('cdn.jsdelivr.net/npm/tesseract') || entry.url.includes('tessdata.projectnaptha.com')
        expect(allowed, `unexpected runtime-cached URL in "${cacheName}": ${entry.url}`).toBe(true)
      }
    }
  })
})
