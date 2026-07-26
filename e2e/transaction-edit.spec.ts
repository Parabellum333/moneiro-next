import { test, expect } from '@playwright/test'

/**
 * Micro-etapa 5B.1 (F-01) — the edit and archive controls in a real browser,
 * through the /dev/transaction-edit harness (no auth, in-memory rows).
 *
 * Checked at every configured breakpoint (320…1440) and in both real UI
 * languages plus pseudo-RTL: the row actions are reachable, the edit forms open
 * pre-filled, archiving always asks first, the dialog traps focus and can be
 * driven from the keyboard, and nothing overflows or leaks a raw i18n key.
 */
const RAW_KEY = /\b(money|common|navigation|errors|accessibility):[a-zA-Z]/

async function open(page: import('@playwright/test').Page, lang: string) {
  await page.addInitScript((l) => localStorage.setItem('moneiro.language', l), lang)
  await page.goto('/dev/transaction-edit')
  await expect(page.getByRole('heading').first()).toBeVisible()
}

function hasHorizontalScroll(page: import('@playwright/test').Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  )
}

for (const lang of ['ro', 'en'] as const) {
  test(`${lang.toUpperCase()}: rows expose edit + archive with no overflow and no raw keys`, async ({ page }, testInfo) => {
    await open(page, lang)

    // Both rows render their actions as real, named controls.
    await expect(page.getByTestId('txn-edit-txn-expense')).toBeVisible()
    await expect(page.getByTestId('txn-archive-txn-expense')).toBeVisible()
    await expect(page.getByTestId('txn-edit-txn-transfer')).toBeVisible()

    const body = (await page.locator('body').innerText()).trim()
    expect(body, `raw i18n key leaked (${lang})`).not.toMatch(RAW_KEY)
    expect(await hasHorizontalScroll(page), `horizontal scroll at ${testInfo.project.name}`).toBe(false)

    // Touch targets stay usable on a phone.
    const box = await page.getByTestId('txn-archive-txn-expense').boundingBox()
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)
  })

  test(`${lang.toUpperCase()}: archiving always asks first and can be cancelled`, async ({ page }, testInfo) => {
    await open(page, lang)
    await page.getByTestId('txn-archive-txn-expense').click()

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    expect(await dialog.innerText()).not.toMatch(RAW_KEY)

    // The dialog fits the viewport and the page still does not scroll sideways.
    const fits = await page.evaluate(() => {
      const r = document.querySelector('[role="dialog"]')!.getBoundingClientRect()
      return r.top >= -1 && r.bottom <= window.innerHeight + 1 && r.left >= -1 && r.right <= window.innerWidth + 1
    })
    expect(fits, `dialog clipped at ${testInfo.project.name}`).toBe(true)
    expect(await hasHorizontalScroll(page)).toBe(false)

    // Escape dismisses it without archiving.
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    // The row is still there — cancelling archives nothing.
    await expect(page.getByTestId('txn-archive-txn-expense')).toBeVisible()
  })

  test(`${lang.toUpperCase()}: editing opens the right form, pre-filled`, async ({ page }) => {
    await open(page, lang)

    // An expense opens the transaction form with its real values.
    await page.getByTestId('txn-edit-txn-expense').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('input').first()).toHaveValue('125.5000')
    expect(await dialog.innerText()).not.toMatch(RAW_KEY)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()

    // A transfer opens the transfer form instead, showing both legs.
    await page.getByTestId('txn-edit-txn-transfer').click()
    await expect(page.getByRole('dialog')).toBeVisible()
    const selects = page.getByRole('dialog').locator('select')
    expect(await selects.count()).toBeGreaterThanOrEqual(2)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()

    // An adjustment opens its own reduced form (F-01): the stored negative
    // amount is preserved exactly, and there is no income/expense toggle, no
    // category and no merchant field to misclassify it through.
    await page.getByTestId('txn-edit-txn-adjustment').click()
    const adjDialog = page.getByRole('dialog')
    await expect(adjDialog).toBeVisible()
    await expect(adjDialog.locator('input').first()).toHaveValue('-15.0000')
    expect(await adjDialog.getByRole('tablist').count()).toBe(0)
    expect(await adjDialog.locator('select').count()).toBe(0)
    expect(await adjDialog.innerText()).not.toMatch(RAW_KEY)
    await page.keyboard.press('Escape')
    await expect(adjDialog).toBeHidden()
  })
}

test('pseudo-RTL keeps the row actions reachable and the dialog inside the viewport', async ({ page }) => {
  await open(page, 'qpr')
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')

  await expect(page.getByTestId('txn-edit-txn-expense')).toBeVisible()
  expect(await hasHorizontalScroll(page)).toBe(false)

  await page.getByTestId('txn-archive-txn-expense').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  const fits = await page.evaluate(() => {
    const r = document.querySelector('[role="dialog"]')!.getBoundingClientRect()
    return r.left >= -1 && r.right <= window.innerWidth + 1
  })
  expect(fits).toBe(true)
  expect(await hasHorizontalScroll(page)).toBe(false)
})

test('the row actions and the archive dialog are keyboard operable', async ({ page }) => {
  await open(page, 'en')

  // The row actions are reachable by Tab alone and activate with Enter.
  const archiveButton = page.getByTestId('txn-archive-txn-expense')
  await page.getByTestId('txn-edit-txn-expense').focus()
  await page.keyboard.press('Tab')
  await expect(archiveButton).toBeFocused()
  await page.keyboard.press('Enter')

  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()

  // Micro-etapa 5B.2 — the shared Modal primitive moves focus into the dialog
  // on open by itself (no manual .focus() needed) and fully contains Tab.
  const startedInside = await page.evaluate(
    () => !!document.activeElement?.closest('[role="dialog"]'),
  )
  expect(startedInside).toBe(true)

  // Tab all the way around the dialog's own controls (Close, Cancel, Archive)
  // and confirm it never once reaches the row behind it.
  for (let i = 0; i < 6; i += 1) {
    await page.keyboard.press('Tab')
    const inside = await page.evaluate(
      () => !!document.activeElement?.closest('[role="dialog"]'),
    )
    expect(inside).toBe(true)
  }

  // Shift+Tab from wherever that landed must also stay inside.
  await page.keyboard.press('Shift+Tab')
  const stillInside = await page.evaluate(
    () => !!document.activeElement?.closest('[role="dialog"]'),
  )
  expect(stillInside).toBe(true)

  // Escape closes it without archiving — the row survives, and focus returns
  // to the control that opened the dialog.
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(archiveButton).toBeVisible()
  await expect(archiveButton).toBeFocused()
})
