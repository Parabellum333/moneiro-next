import { test, expect } from '@playwright/test'

/**
 * Responsive smoke checks across the configured viewports. The key invariants:
 * the layout never scrolls horizontally (notably at 320px), the correct
 * navigation surface is present, and the fixed bottom bar never covers content.
 */
test.describe('responsive shell', () => {
  test('renders Today with no horizontal overflow', async ({ page }, testInfo) => {
    await page.goto('/app/today')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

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

    await expect(page.getByRole('navigation').first()).toBeVisible()

    if (width >= 1024) {
      // Desktop: the full sidebar exposes secondary destinations directly.
      await expect(
        page.getByRole('link', { name: /Rapoarte|Reports/ }),
      ).toBeVisible()
    } else {
      // Tablet and phone: compact header + bottom bar with the central Add.
      await expect(
        page.getByRole('button', { name: /^(Adaugă|Add)$/ }),
      ).toBeVisible()
    }
  })

  test('bottom navigation never covers the last content element', async ({
    page,
  }, testInfo) => {
    const width = testInfo.project.use.viewport?.width ?? 0
    test.skip(width >= 1024, 'bottom bar only exists below the desktop breakpoint')

    await page.goto('/app/today')
    // Scroll to the very bottom so the last card is in view.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))

    const gap = await page.evaluate(() => {
      const nav = document.querySelector('nav.fixed') as HTMLElement | null
      const main = document.getElementById('main-content')
      if (!nav || !main) return null
      const cards = main.querySelectorAll('*')
      const last = cards[cards.length - 1] as HTMLElement
      return nav.getBoundingClientRect().top - last.getBoundingClientRect().bottom
    })

    expect(gap, `last element must sit above the bar on ${testInfo.project.name}`)
      .not.toBeNull()
    expect(gap as number).toBeGreaterThanOrEqual(0)
  })
})
