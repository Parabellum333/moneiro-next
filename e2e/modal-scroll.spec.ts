import { test, expect } from '@playwright/test'

/**
 * The shared Modal primitive (used by DebtPaymentModal and every long form) must
 * always be fully scrollable with its footer buttons reachable, while the page
 * behind stays locked. Exercised through the /dev/modal-scroll harness, which
 * renders the same primitive with a very tall form. Runs at every configured
 * breakpoint (1366×768, 768×1024, 430×932, 390×844, 320×700).
 */

async function openModal(page: import('@playwright/test').Page) {
  await page.goto('/dev/modal-scroll')
  const opener = page.getByTestId('open-modal')
  await opener.click()
  await expect(page.getByRole('dialog')).toBeVisible()
}

/** Body scroll must be locked while the modal is open. */
async function bodyLocked(page: import('@playwright/test').Page) {
  return page.evaluate(() => getComputedStyle(document.body).overflow === 'hidden')
}

test.describe('modal scrolling', () => {
  test('locks the page behind and keeps the modal within the viewport', async ({ page }) => {
    await openModal(page)
    expect(await bodyLocked(page)).toBe(true)

    // The dialog never exceeds the viewport height.
    const fits = await page.evaluate(() => {
      const r = document.querySelector('[role="dialog"]')!.getBoundingClientRect()
      return r.top >= -1 && r.bottom <= window.innerHeight + 1
    })
    expect(fits).toBe(true)
  })

  test('the modal body is the single scrollable region', async ({ page }) => {
    await openModal(page)
    const scrollable = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]')!
      const scroller = [...dialog.querySelectorAll('div')].find((d) => {
        const s = getComputedStyle(d)
        return s.overflowY === 'auto' && d.scrollHeight > d.clientHeight + 1
      })
      return Boolean(scroller)
    })
    expect(scrollable).toBe(true)
  })

  test('can scroll to the last field with the footer buttons still reachable', async ({ page }) => {
    await openModal(page)
    const save = page.getByTestId('save')
    // Footer stays visible before scrolling…
    await expect(save).toBeInViewport()

    const lastField = page.getByTestId('last-field')
    await lastField.scrollIntoViewIfNeeded()
    await expect(lastField).toBeInViewport()
    // …and after scrolling to the very bottom.
    await expect(save).toBeInViewport()
  })

  test('has no horizontal scroll', async ({ page }) => {
    await openModal(page)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    expect(overflow).toBe(false)
  })

  test('traps Tab focus inside the dialog', async ({ page }) => {
    await openModal(page)
    for (let i = 0; i < 5; i += 1) {
      await page.keyboard.press('Tab')
      const inside = await page.evaluate(() =>
        Boolean(document.activeElement?.closest('[role="dialog"]')),
      )
      expect(inside).toBe(true)
    }
  })

  test('closes with Escape and restores focus to the opener', async ({ page }) => {
    await page.goto('/dev/modal-scroll')
    const opener = page.getByTestId('open-modal')
    await opener.click()
    await expect(page.getByRole('dialog')).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
    const restored = await page.evaluate(
      () => document.activeElement?.getAttribute('data-testid') === 'open-modal',
    )
    expect(restored).toBe(true)
  })

  test('stays usable on a very short (landscape) viewport', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 360 })
    await openModal(page)
    await expect(page.getByTestId('save')).toBeInViewport()
    const scrollable = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]')!
      return [...dialog.querySelectorAll('div')].some((d) => {
        const s = getComputedStyle(d)
        return s.overflowY === 'auto' && d.scrollHeight > d.clientHeight + 1
      })
    })
    expect(scrollable).toBe(true)
  })
})
