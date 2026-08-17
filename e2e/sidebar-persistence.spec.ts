import { test, expect } from '@playwright/test'
import type { TestInfo } from '@playwright/test'

/**
 * Gate 7a.3 — real-Chromium proof that the desktop sidebar's footer
 * (Help/Logout) stays reachable on long pages. Root cause (confirmed by
 * direct reproduction before the fix): without a height constraint of its
 * own, `<aside>` stretched to match `<main>`'s full content height via
 * `align-items: stretch` on `AppShell`'s outer flex row — on a 1440px-tall
 * page at a 900px viewport, Help/Logout ended up at `top: 1340`/`top:
 * 1384`, both fully below the viewport, even at `scrollY: 0`. Fixed with
 * `sticky top-0 h-screen h-dvh` on `<aside>` (see Sidebar.tsx's own
 * comment for the full account).
 *
 * Uses the existing `/dev/app-shell/:context` harness (no new dev route),
 * whose fixture content is a genuinely long page (14-row list + 3 cards) —
 * tall enough to reproduce the original bug.
 */

const DESKTOP_PROJECT = 'desktop-1440'
const MOBILE_PROJECT = 'phone-390'
const TABLET_PROJECT = 'tablet-768'

function skipUnlessProject(testInfo: TestInfo, project: string): void {
  test.skip(testInfo.project.name !== project, `this spec's desktop assertions only make sense on ${project}`)
}

test.describe('Sidebar persistence on long pages — desktop (Gate 7a.3)', () => {
  test('at 1440x900, scrollY=0: Help/Logout are visible in the viewport, sidebar spans the full viewport height', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, DESKTOP_PROJECT)
    await page.goto('/dev/app-shell/today')
    await expect(page.getByText('(dev preview)')).toBeVisible()

    const helpLink = page.locator('aside a[href="/app/help"]')
    const logoutBtn = page.locator('aside button')
    await expect(helpLink).toBeInViewport()
    await expect(logoutBtn).toBeInViewport()

    const viewport = page.viewportSize()
    const asideBox = await page.locator('aside').boundingBox()
    expect(asideBox).not.toBeNull()
    expect(Math.round(asideBox!.y)).toBe(0)
    expect(Math.round(asideBox!.height)).toBe(viewport?.height ?? 0)

    const scrollY = await page.evaluate(() => window.scrollY)
    expect(scrollY).toBe(0)
  })

  test('after scrolling main content, the sidebar stays pinned in place, Help/Logout remain accessible, and the active route is unchanged', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, DESKTOP_PROJECT)
    await page.goto('/dev/app-shell/today')
    await expect(page.getByText('(dev preview)')).toBeVisible()

    const asideBefore = await page.locator('aside').boundingBox()

    await page.evaluate(() => window.scrollTo(0, 400))
    // A real, direct scroll assertion — not a timeout guess.
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)

    const asideAfter = await page.locator('aside').boundingBox()
    expect(Math.round(asideAfter!.y)).toBe(Math.round(asideBefore!.y))
    expect(Math.round(asideAfter!.height)).toBe(Math.round(asideBefore!.height))

    await expect(page.locator('aside a[href="/app/help"]')).toBeInViewport()
    await expect(page.locator('aside button')).toBeInViewport()

    // Main content genuinely moved (proof the fix doesn't lock body scroll).
    const mainTop = await page.locator('main').evaluate((el) => el.getBoundingClientRect().top)
    expect(mainTop).toBeLessThan(0)

    const active = page.locator('aside a[aria-current="page"]')
    await expect(active).toHaveAttribute('href', '/app/today')
  })

  test('at a short desktop viewport (1024x600), Help/Logout remain reachable — no permanent clipping, keyboard can still reach them', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, DESKTOP_PROJECT)
    await page.setViewportSize({ width: 1024, height: 600 })
    await page.goto('/dev/app-shell/today')
    await expect(page.getByText('(dev preview)')).toBeVisible()

    await expect(page.locator('aside a[href="/app/help"]')).toBeInViewport()
    await expect(page.locator('aside button')).toBeInViewport()

    // Keyboard reachability, not just a bounding-box check.
    await page.locator('aside a').first().focus()
    let reachedHelp = false
    for (let i = 0; i < 15 && !reachedHelp; i++) {
      const href = await page.evaluate(() => document.activeElement?.getAttribute('href'))
      if (href === '/app/help') reachedHelp = true
      else await page.keyboard.press('Tab')
    }
    expect(reachedHelp, 'keyboard Tab should reach the Help link').toBe(true)

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    expect(overflow, 'no horizontal overflow at a reduced desktop height').toBe(false)
  })
})

test.describe('Sidebar persistence — mobile/tablet regression (Gate 7a.3)', () => {
  test('mobile 390: zero change — desktop sidebar is hidden (not in the accessibility tree), header/bottom bar/FAB unaffected', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, MOBILE_PROJECT)
    await page.goto('/dev/app-shell/today')
    await expect(page.getByText('(dev preview)')).toBeVisible()

    await expect(page.locator('aside')).toBeHidden()
    // Scoped to role=banner: the fixture content's own PageHeader also
    // renders a <header> element, so a bare `header` locator is ambiguous.
    await expect(page.getByRole('banner')).toBeVisible()
    await expect(page.locator('nav[aria-label]').last()).toBeVisible()

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    expect(overflow).toBe(false)
  })

  test('tablet 768: zero change — mobile pattern still applies, desktop sidebar hidden', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, TABLET_PROJECT)
    await page.goto('/dev/app-shell/today')
    await expect(page.getByText('(dev preview)')).toBeVisible()

    await expect(page.locator('aside')).toBeHidden()
    await expect(page.locator('nav[aria-label]').last()).toBeVisible()
  })
})
