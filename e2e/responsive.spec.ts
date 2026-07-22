import { test, expect } from '@playwright/test'

/**
 * Responsive smoke checks across the configured viewports. The key invariant is
 * that the layout never scrolls horizontally (notably at 320px) and that the
 * correct navigation surface is present for the breakpoint.
 */
test.describe('responsive shell', () => {
  test('renders Today with no horizontal overflow', async ({ page }, testInfo) => {
    await page.goto('/app/today')
    await expect(
      page.getByRole('heading', { level: 1 }),
    ).toBeVisible()

    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
    )
    expect(overflow, `no horizontal scroll on ${testInfo.project.name}`).toBe(
      false,
    )
  })

  test('shows sidebar on desktop and bottom bar on phone', async ({
    page,
  }, testInfo) => {
    await page.goto('/app/today')
    const width = testInfo.project.use.viewport?.width ?? 0

    const navs = page.getByRole('navigation')
    await expect(navs.first()).toBeVisible()

    if (width >= 768) {
      // Desktop/tablet: sidebar link is visible.
      await expect(
        page.getByRole('link', { name: /Rapoarte|Reports/ }),
      ).toBeVisible()
    } else {
      // Phone: the raised central Add control (exact label) is present.
      await expect(
        page.getByRole('button', { name: /^(Adaugă|Add)$/ }),
      ).toBeVisible()
    }
  })
})
