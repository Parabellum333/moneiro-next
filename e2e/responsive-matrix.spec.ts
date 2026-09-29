import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

/**
 * Premium 1.0 Gate 36 — the responsive matrix: every top-level surface,
 * reachable without auth, at every configured breakpoint (320–1440).
 *
 * Per-surface experience specs already assert overflow where they own a
 * surface; this file closes the remaining gaps in one durable place:
 * public pages, auth pages, the 404 fallback, and the /dev harnesses for
 * Money/Plans/Documents/Reports/AI/Settings/Help/Onboarding. Three
 * orthogonal proofs per surface:
 *
 * 1. No horizontal overflow at any of the 6 projects.
 * 2. 200% reflow (viewport halved, WCAG 1.4.10-style zoom emulation) with no
 *    sideways scroll, on desktop/tablet projects for the core surfaces.
 * 3. Touch targets: every visible `button` on phone-320 meets the repo's own
 *    44px bar (`min-h-touch`/`min-w-touch` design tokens). Links and inputs
 *    are out of scope here — inline text is not a touch target, and the
 *    24px WCAG floor stays covered by the axe scans at the C-1 checkpoint.
 *
 * Screenshots land in `screenshots/matrix/` (gitignored, reviewed outside
 * the repository) for the 320 and 1440 projects.
 */

const OVERFLOW_SURFACES = [
  '/',
  '/pricing',
  '/security',
  '/contact',
  '/privacy',
  '/terms',
  '/refund',
  '/auth/sign-in',
  '/auth/sign-up',
  '/auth/forgot-password',
  '/gate-36-page-that-does-not-exist',
  '/dev/money',
  '/dev/plans',
  '/dev/documents',
  '/dev/reports',
  '/dev/ai',
  '/dev/settings',
  '/dev/help',
  '/dev/onboarding',
] as const

const REFLOW_SURFACES = [
  '/',
  '/auth/sign-in',
  '/dev/money',
  '/dev/plans',
  '/dev/documents',
  '/dev/reports',
  '/dev/ai',
  '/dev/settings',
  '/dev/help',
] as const

const REFLOW_PROJECTS = ['desktop-1440', 'desktop-1366', 'tablet-768'] as const

const TOUCH_SURFACES = [
  '/auth/sign-in',
  '/dev/money',
  '/dev/plans',
  '/dev/documents',
  '/dev/reports',
  '/dev/ai',
  '/dev/settings',
  '/dev/help',
] as const

function slug(path: string): string {
  return path === '/' ? 'home' : path.replace(/^\//, '').replace(/[^a-z0-9]+/gi, '-')
}

async function settle(page: Page): Promise<void> {
  // Layout (webfonts, skeletons resolving to content) must settle before any
  // geometric assertion, or the matrix measures a half-painted frame.
  await page.locator('main, [role="main"], #root').first().waitFor({ timeout: 15000 })
  await page.waitForTimeout(400)
}

async function hasHorizontalOverflow(page: Page): Promise<boolean> {
  return page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  )
}

test.describe('Gate 36 responsive matrix — no horizontal overflow', () => {
  for (const path of OVERFLOW_SURFACES) {
    test(`${path}: no sideways scroll at any breakpoint`, async ({ page }, testInfo) => {
      await page.goto(path)
      await settle(page)
      expect(await hasHorizontalOverflow(page), `sideways scroll on ${path} at ${testInfo.project.name}`).toBe(false)
      if (testInfo.project.name === 'phone-320' || testInfo.project.name === 'desktop-1440') {
        await page.screenshot({ path: `screenshots/matrix/${slug(path)}-${testInfo.project.name}.png` })
      }
    })
  }
})

test.describe('Gate 36 responsive matrix — 200% reflow', () => {
  for (const path of REFLOW_SURFACES) {
    for (const project of REFLOW_PROJECTS) {
      test(`${path}: 200% zoom reflows without sideways scroll [${project}]`, async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== project, 'this case owns its project')
        await page.goto(path)
        await settle(page)
        const size = page.viewportSize()!
        await page.setViewportSize({
          width: Math.max(320, Math.round(size.width / 2)),
          height: Math.max(400, Math.round(size.height / 2)),
        })
        await page.waitForTimeout(400)
        expect(await hasHorizontalOverflow(page), `200% reflow scrolls sideways on ${path} at ${project}`).toBe(false)
      })
    }
  }
})

test.describe('Gate 36 responsive matrix — touch targets', () => {
  for (const path of TOUCH_SURFACES) {
    test(`${path}: every visible button meets the 44px bar on phone-320`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'phone-320', 'touch sweep runs once, on the smallest phone')
      await page.goto(path)
      await settle(page)
      const small = await page.locator('button:visible').evaluateAll((els) =>
        els
          .map((el) => {
            const r = el.getBoundingClientRect()
            return { text: (el.textContent ?? '').trim().slice(0, 40), w: Math.round(r.width), h: Math.round(r.height) }
          })
          .filter(({ w, h }) => w < 44 || h < 44),
      )
      expect(small, `sub-44px buttons on ${path}: ${JSON.stringify(small)}`).toEqual([])
    })
  }
})
