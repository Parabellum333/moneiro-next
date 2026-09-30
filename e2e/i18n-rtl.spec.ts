import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'

/**
 * Etapa 5A.2 — the localization matrix: English and Romanian (the two real UI
 * languages) plus the dev-only pseudo-locales, one expanded LTR and one RTL.
 * Playwright's projects supply the six required viewports (320 / 390 / 430 /
 * 768 / 1366 / 1440), so every case below runs at each of them.
 *
 * What it proves: the document reports the right `lang`/`dir`, ~35% longer text
 * still fits (no accidental horizontal scroll, no controls overlapping or
 * pushed off-screen), no raw `ns:key` ever reaches the screen, dialogs stay
 * fully visible, keyboard navigation works, amounts stay readable in RTL, and
 * the pseudo-locales are never offered as real languages.
 */

const LOCALES = [
  { tag: 'en', dir: 'ltr', label: 'English' },
  { tag: 'ro', dir: 'ltr', label: 'Romanian' },
  { tag: 'qps', dir: 'ltr', label: 'pseudo-LTR' },
  { tag: 'qpr', dir: 'rtl', label: 'pseudo-RTL' },
] as const

const PAGES = [
  { name: 'sign-in', path: '/auth/sign-in' },
  { name: 'Money', path: '/dev/money' },
  { name: 'Plans', path: '/dev/plans' },
  { name: 'Documents', path: '/dev/documents' },
  // Gate 38 — the locale matrix now covers every top-level destination:
  // Reports, AI and Settings had EN/pseudo browser proof nowhere.
  { name: 'Reports', path: '/dev/reports' },
  { name: 'AI', path: '/dev/ai' },
  { name: 'Settings', path: '/dev/settings' },
  { name: 'Onboarding', path: '/dev/onboarding' },
  { name: 'Help', path: '/dev/help' },
] as const

const RAW_KEY =
  /\b(money|planning|debts|savings|receipts|reconciliation|documents|reports|ai|help|common|navigation|auth|onboarding|settings|errors|accessibility|dev):[a-zA-Z]/

async function visit(page: Page, path: string, tag: string) {
  await page.addInitScript((l) => localStorage.setItem('moneiro.language', l), tag)
  await page.goto(path)
  await expect(page.getByRole('heading').first()).toBeVisible()
}

/** True when the page scrolls sideways — the classic symptom of text that grew. */
function hasHorizontalScroll(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  )
}

/**
 * Interactive controls must be reachable: inside the viewport horizontally and
 * not covered by another element at their centre (which is what an overlap or a
 * mis-stacked overlay looks like). A control that sits inside a deliberately
 * scrollable strip — the Plans tab bar on a phone, for instance — is reachable
 * by scrolling that strip, so it is not a layout defect.
 */
function findObstructedControls(page: Page) {
  return page.evaluate(() => {
    const inScrollableStrip = (el: Element): boolean => {
      for (let node: Element | null = el.parentElement; node; node = node.parentElement) {
        const overflowX = getComputedStyle(node).overflowX
        if ((overflowX === 'auto' || overflowX === 'scroll') && node.scrollWidth > node.clientWidth + 1) return true
      }
      return false
    }

    const bad: string[] = []
    const controls = [...document.querySelectorAll('button, a[href], input, select')].slice(0, 40)
    for (const el of controls) {
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) continue // hidden — not a layout problem
      const describe = `${el.tagName.toLowerCase()}"${(el.textContent ?? '').trim().slice(0, 30)}"`
      if (r.left < -1 || r.right > document.documentElement.clientWidth + 1) {
        if (!inScrollableStrip(el)) {
          bad.push(`${describe} outside viewport [${Math.round(r.left)}…${Math.round(r.right)}]`)
        }
        continue
      }
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      if (hit && !el.contains(hit) && !hit.contains(el)) bad.push(`${describe} covered by ${hit.tagName.toLowerCase()}`)
    }
    return bad
  })
}

for (const locale of LOCALES) {
  for (const pageDef of PAGES) {
    test(`${pageDef.name} in ${locale.label}: correct lang/dir, no overflow, no raw keys`, async ({ page }, testInfo) => {
      await visit(page, pageDef.path, locale.tag)

      const html = await page.evaluate(() => ({
        lang: document.documentElement.lang,
        dir: document.documentElement.dir,
      }))
      expect(html.lang).toBe(locale.tag)
      expect(html.dir).toBe(locale.dir)

      const body = (await page.locator('body').innerText()).trim()
      expect(body.length).toBeGreaterThan(0)
      expect(body, `raw namespaced key on ${pageDef.name} (${locale.tag})`).not.toMatch(RAW_KEY)

      expect(
        await hasHorizontalScroll(page),
        `horizontal scroll on ${pageDef.name} (${locale.tag}) at ${testInfo.project.name}`,
      ).toBe(false)

      expect(
        await findObstructedControls(page),
        `unreachable controls on ${pageDef.name} (${locale.tag}) at ${testInfo.project.name}`,
      ).toEqual([])
    })
  }

  test(`dialogs stay usable and amounts stay readable in ${locale.label}`, async ({ page }, testInfo) => {
    await page.addInitScript((l) => localStorage.setItem('moneiro.language', l), locale.tag)
    await page.goto('/dev/savings-sim')
    await page.getByTestId('open-sim').click()

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()

    // The dialog fits the viewport vertically and the page does not scroll sideways.
    const fits = await page.evaluate(() => {
      const r = document.querySelector('[role="dialog"]')!.getBoundingClientRect()
      return r.top >= -1 && r.bottom <= window.innerHeight + 1 && r.left >= -1 && r.right <= window.innerWidth + 1
    })
    expect(fits, `dialog clipped at ${testInfo.project.name} (${locale.tag})`).toBe(true)
    expect(await hasHorizontalScroll(page)).toBe(false)

    // Amounts render as digits with their separators intact — bidi isolation must
    // never reverse or mangle a formatted value, in RTL as much as in LTR.
    const text = await dialog.innerText()
    expect(text).toMatch(/\d/)
    expect(text).toMatch(/10[.,]000|10[.,]0|10,000|10\.000|10000/)
    expect(text).not.toMatch(RAW_KEY)

    // Keyboard: focus lands inside the dialog and Tab keeps it there.
    await page.keyboard.press('Tab')
    const focusInside = await page.evaluate(() =>
      document.querySelector('[role="dialog"]')!.contains(document.activeElement),
    )
    expect(focusInside, 'focus escaped the dialog').toBe(true)
  })
}

test('the language selector never offers a pseudo-locale', async ({ page }) => {
  await page.goto('/auth/sign-in')
  const group = page.getByRole('group')
  await expect(group).toBeVisible()
  const labels = (await group.locator('button').allInnerTexts()).map((s) => s.trim().toLowerCase())
  expect(labels.sort()).toEqual(['en', 'ro'])
  for (const label of labels) expect(label).not.toContain('pseudo')
})

test('switching the language updates the UI and keeps direction left-to-right', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('moneiro.language', 'ro'))
  await page.goto('/auth/sign-in')
  const before = await page.locator('body').innerText()

  await page.getByRole('group').getByRole('button', { name: /^en$/i }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr')
  expect((await page.locator('body').innerText()) === before).toBe(false)
})

test('pseudo-RTL mirrors the layout and returns to LTR for a real language', async ({ page }) => {
  // No init script here: the language is set through localStorage between
  // reloads, so the revert is a genuine round-trip rather than a fixed value.
  await page.goto('/dev/money')
  await page.evaluate(() => localStorage.setItem('moneiro.language', 'qpr'))
  await page.reload()
  await expect(page.getByRole('heading').first()).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.locator('html')).toHaveAttribute('lang', 'qpr')
  // A right-to-left page lays its main content out from the right edge.
  expect(await page.evaluate(() => getComputedStyle(document.body).direction)).toBe('rtl')

  // Back to Romanian: direction must be restored, not left sticky.
  await page.evaluate(() => localStorage.setItem('moneiro.language', 'ro'))
  await page.reload()
  await expect(page.getByRole('heading').first()).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr')
  await expect(page.locator('html')).toHaveAttribute('lang', 'ro')
  expect(await page.evaluate(() => getComputedStyle(document.body).direction)).toBe('ltr')
})

test('expanded pseudo text keeps navigation working', async ({ page }) => {
  await visit(page, '/auth/sign-in', 'qps')
  // The links still resolve even with ~35% longer labels.
  const link = page.getByRole('link').first()
  await expect(link).toBeVisible()
  const href = await link.getAttribute('href')
  expect(href).toBeTruthy()
  await link.click()
  await expect(page).toHaveURL(new RegExp(`${href}$`))
  await expect(page.getByRole('heading').first()).toBeVisible()
})
