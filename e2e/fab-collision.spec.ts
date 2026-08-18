import { test, expect } from '@playwright/test'
import { installNetworkGuard } from './netGuard'
import { describeIntersections, measureFabCollisions } from './fabCollision'

/**
 * Premium 1.0 Gate 9a.1, Finding C — the desktop FAB must never sit on top of
 * a real control.
 *
 * Before this gate it did: an audit of the same four surfaces at the same
 * three viewports found 24 intersections, including transaction Archive
 * buttons and Today's shortcut links. `AppShell` now reserves a right gutter
 * for the FAB (`--fab-gutter`), and these tests measure the geometry rather
 * than assuming it.
 *
 * Runs on every configured project. Below `lg` the FAB is not rendered at all
 * (the bottom bar's centre button is the Add action), so those projects
 * assert the absence instead — which is itself the contract.
 */

const SURFACES = [
  { name: 'Today', scenario: 'today-complete' },
  { name: 'Today (long)', scenario: 'today-long' },
  { name: 'Money accounts', scenario: 'money-accounts-complete' },
  { name: 'Money transactions', scenario: 'money-transactions-complete' },
  { name: 'Money long content', scenario: 'money-long-content' },
] as const

/** The viewports the gate brief names, checked explicitly regardless of the
 *  Playwright project this spec happens to run under. */
const DESKTOP_VIEWPORTS = [
  { width: 1024, height: 600 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
] as const

for (const viewport of DESKTOP_VIEWPORTS) {
  test.describe(`FAB exclusion zone — ${viewport.width}x${viewport.height}`, () => {
    for (const surface of SURFACES) {
      test(`${surface.name}: the FAB covers no control, at the top or at the end of the page`, async ({ page }) => {
        await page.setViewportSize(viewport)
        await installNetworkGuard(page)
        await page.goto(`/dev/app-shell/${surface.scenario}?capture=clean`)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

        for (const position of ['top', 'end'] as const) {
          if (position === 'end') {
            await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
            await page.waitForTimeout(150)
          }

          const geometry = await measureFabCollisions(page)
          expect(geometry.fabRect, 'the desktop FAB should render at this width').not.toBeNull()
          expect(
            geometry.measuredControls,
            'the scan found no controls at all — it would pass vacuously',
          ).toBeGreaterThan(0)
          expect(
            geometry.intersections,
            `FAB covers ${geometry.intersections.length} control(s) on ${surface.name} at ${viewport.width}x${viewport.height} (${position}): ${describeIntersections(geometry)}`,
          ).toEqual([])
        }
      })
    }
  })
}

test.describe('FAB exclusion zone — the gutter is real', () => {
  test('content stops before the FAB lane at every desktop width', async ({ page }) => {
    await installNetworkGuard(page)
    for (const viewport of DESKTOP_VIEWPORTS) {
      await page.setViewportSize(viewport)
      await page.goto('/dev/app-shell/money-transactions-complete?capture=clean')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

      const measured = await page.evaluate(() => {
        const main = document.querySelector('main')!
        const style = getComputedStyle(main)
        const rect = main.getBoundingClientRect()
        return {
          contentRight: Math.round(rect.right - parseFloat(style.paddingRight)),
          contentWidth: Math.round(
            rect.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
          ),
          paddingRight: Math.round(parseFloat(style.paddingRight)),
        }
      })
      const geometry = await measureFabCollisions(page)

      expect(
        measured.contentRight,
        `content reaches into the FAB lane at ${viewport.width}px`,
      ).toBeLessThanOrEqual(geometry.fabRect!.left)
      // The gutter must not make the page unusable at the smallest desktop.
      expect(
        measured.contentWidth,
        `content is too narrow at ${viewport.width}px`,
      ).toBeGreaterThan(560)
      expect(measured.paddingRight).toBeGreaterThanOrEqual(104)
    }
  })
})

test.describe('FAB exclusion zone — mobile is untouched', () => {
  test('no desktop FAB is rendered below lg, so nothing is reserved there', async ({ page }) => {
    await installNetworkGuard(page)
    for (const width of [320, 390, 768]) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto('/dev/app-shell/money-transactions-complete?capture=clean')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

      const geometry = await measureFabCollisions(page)
      expect(geometry.fabRect, `a desktop FAB rendered at ${width}px`).toBeNull()

      const paddingRight = await page.evaluate(() =>
        Math.round(parseFloat(getComputedStyle(document.querySelector('main')!).paddingRight)),
      )
      expect(paddingRight, `a FAB gutter was reserved at ${width}px`).toBeLessThan(104)
    }
  })

  test('the mobile bottom bar still owns the Add action', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await installNetworkGuard(page)
    await page.goto('/dev/app-shell/money-transactions-complete?capture=clean')
    const bottomNav = page.locator('nav').last()
    await expect(bottomNav).toBeVisible()
    await expect(bottomNav.locator('button')).not.toHaveCount(0)
  })
})
