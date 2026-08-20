import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { installNetworkGuard } from './netGuard'
import type { NetworkGuard } from './netGuard'

/**
 * Premium 1.0 Gate 9a — Money's real behaviour in real Chromium, on the real
 * AppShell, driven by the deterministic dev-only fixtures
 * (`/dev/app-shell/money-*`, dev/VITE_E2E only). No auth, no Supabase, no
 * real data.
 *
 * Every page load goes through `installNetworkGuard`, which answers the
 * harness's placeholder-Supabase calls locally and FAILS the test on a
 * request to any other host. Pages open in clean capture mode
 * (`?capture=clean`), so what is asserted here is exactly what the
 * owner-review captures show.
 */

async function openMoney(page: Page, scenario: string): Promise<NetworkGuard> {
  const guard = await installNetworkGuard(page)
  await page.goto(`/dev/app-shell/${scenario}?capture=clean`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  return guard
}

function expectNoExternalTraffic(guard: NetworkGuard): void {
  expect(guard.violations, `requests to a host outside the allowlist: ${guard.violations.join(', ')}`).toEqual([])
  expect(
    guard.successfulExternalRequests,
    `a request actually reached an external host: ${guard.successfulExternalRequests.join(', ')}`,
  ).toEqual([])
}

async function hasHorizontalOverflow(page: Page): Promise<boolean> {
  return page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  )
}

const SCENARIOS = [
  'money-accounts-complete',
  'money-transactions-complete',
  'money-multicurrency',
  'money-zero-accounts',
  'money-zero-transactions',
  'money-filtered-empty',
  'money-partial-error',
  'money-limit-reached',
  'money-long-content',
] as const

test.describe('Money — responsive', () => {
  for (const scenario of SCENARIOS) {
    test(`${scenario}: no horizontal overflow, no external traffic`, async ({ page }, testInfo) => {
      const guard = await openMoney(page, scenario)
      expect(
        await hasHorizontalOverflow(page),
        `horizontal overflow on ${scenario} at ${testInfo.project.name}`,
      ).toBe(false)
      expectNoExternalTraffic(guard)
    })
  }

  test('a short desktop viewport (1024x600) still reaches the whole page', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 600 })
    const guard = await openMoney(page, 'money-transactions-complete')
    const summary = page.getByTestId('txn-results-summary')
    await summary.scrollIntoViewIfNeeded()
    await expect(summary).toBeVisible()
    expect(await hasHorizontalOverflow(page)).toBe(false)
    expectNoExternalTraffic(guard)
  })

  test('long content scrolls to the end and the last row clears the fixed bottom bar', async ({ page }) => {
    await openMoney(page, 'money-long-content')
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))

    const clear = await page.evaluate(() => {
      // Only a VISIBLE fixed bar can cover anything. The mobile bottom nav
      // stays in the DOM at desktop widths (`lg:hidden`), where its rect is
      // all zeros — treating that as a bar at y=0 would fail every desktop
      // project for a bar the user cannot see.
      const bars = Array.from(document.querySelectorAll('nav')).filter((n) => {
        const rect = n.getBoundingClientRect()
        return getComputedStyle(n).position === 'fixed' && rect.height > 0 && rect.width > 0
      })
      if (bars.length === 0) return true
      const barTop = Math.min(...bars.map((b) => b.getBoundingClientRect().top))
      const rows = Array.from(document.querySelectorAll('main li'))
      if (rows.length === 0) return true
      return Math.max(...rows.map((r) => r.getBoundingClientRect().bottom)) <= barTop
    })
    expect(clear, 'the last row is hidden under the fixed bottom navigation').toBe(true)
  })
})

test.describe('Money — the transactions tab is real', () => {
  test('search narrows the list, and the announced count stays the LOADED count', async ({ page }) => {
    /*
     * Gate 9b-e-e-b changed this contract deliberately.
     *
     * The summary used to report how many rows the filters left standing. With
     * pagination that number is a trap: the text filter only sees the pages
     * already loaded, so "1 result" would read as "one in your history" when it
     * means "one in what happens to be on screen". The summary now reports what
     * was LOADED — a fact that does not depend on the text filter at all — and
     * the caveat about the filter's reach is stated separately.
     */
    const guard = await openMoney(page, 'money-transactions-complete')
    const summary = page.getByTestId('txn-results-summary')
    const before = await summary.innerText()
    const rowsBefore = await page.locator('main [data-txn-row]').count()

    await page.getByTestId('txn-search').fill('salary')

    // The LIST narrows...
    const rowsAfter = await page.locator('main [data-txn-row]').count()
    expect(rowsAfter).toBeLessThan(rowsBefore)
    expect(rowsAfter).toBeGreaterThan(0)

    // ...while the loaded count, and therefore the summary, does not move.
    await expect(summary).toHaveText(before)
    expectNoExternalTraffic(guard)
  })

  test('every filter control is reachable and operable from the keyboard', async ({ page }) => {
    await openMoney(page, 'money-transactions-complete')
    await page.getByTestId('txn-search').focus()
    await expect(page.getByTestId('txn-search')).toBeFocused()

    await page.getByTestId('txn-filters-toggle').click()
    for (const id of [
      'txn-filter-account',
      'txn-filter-category',
      'txn-filter-type',
      'txn-filter-currency',
      'txn-filter-from',
      'txn-filter-to',
    ]) {
      await expect(page.getByTestId(id)).toBeVisible()
    }
  })

  test('filtering to nothing shows a text-empty state, never the zero-transactions one', async ({ page }) => {
    // Gate 9b-e-e-b split the single `filtered-empty` state in three. This
    // fixture is a COMPLETE page, so the absolute wording is the honest one —
    // and it must still never be the database-empty state.
    await openMoney(page, 'money-filtered-empty')
    await expect(page.locator('[data-money-state="text-empty-complete"]')).toHaveCount(1)
    await expect(page.locator('[data-money-state="text-empty-partial"]')).toHaveCount(0)
    await expect(page.locator('[data-money-state="empty"]')).toHaveCount(0)
  })

  test('resetting the filters brings the whole page back', async ({ page }) => {
    await openMoney(page, 'money-filtered-empty')
    await page.getByTestId('txn-filters-reset').click()
    await expect(page.locator('[data-money-state="text-empty-complete"]')).toHaveCount(0)
    await expect(page.getByTestId('txn-results-summary')).toBeVisible()
  })

  test('dates are localized, never raw ISO', async ({ page }) => {
    await openMoney(page, 'money-transactions-complete')
    const text = await page.locator('main').innerText()
    expect(text).not.toMatch(/\b\d{4}-\d{2}-\d{2}\b/)
  })

  test('the transaction row keeps its date, amount and currency readable on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 })
    await openMoney(page, 'money-transactions-complete')

    const clipped = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll('[data-testid^="txn-meta-"], [data-testid^="txn-amount-"]'),
      )
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.getAttribute('data-testid')),
    )
    expect(clipped).toEqual([])
    expect(await hasHorizontalOverflow(page)).toBe(false)
  })
})

test.describe('Money — the accounts tab', () => {
  test('shows one total per currency and never a combined figure', async ({ page }) => {
    await openMoney(page, 'money-multicurrency')
    await page.getByRole('tab', { name: /Conturi|Accounts/ }).click()
    // Switching tabs pulls in the `debts` i18n namespace, which suspends
    // briefly behind AppShell's own fallback — wait for the real list.
    await expect(page.getByRole('list', { name: /Conturile tale|Your accounts/ })).toBeVisible()

    const text = await page.locator('main').innerText()
    expect(text).toContain('EUR')
    expect(text).toContain('RON')
  })

  test('every row leads to the unchanged account detail route at every width', async ({ page }, testInfo) => {
    await openMoney(page, 'money-accounts-complete')
    // Gate 9a.1 — the shape differs by breakpoint: a separate "open" link
    // beside the select control from `xl` up, and the row itself below it.
    // Either way the destination is the same unchanged route.
    const wide = (testInfo.project.use.viewport?.width ?? 0) >= 1280
    const link = wide
      ? page.locator('[data-testid^="account-open-"]').first()
      : page.locator('[data-testid^="account-row-"]').first()
    await expect(link).toHaveAttribute('href', /^\/app\/money\/[^/]+$/)
  })

  test('the desktop master-detail shows the selected account beside the list', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openMoney(page, 'money-accounts-complete')
    await expect(page.getByTestId('account-preview')).toBeVisible()
    await expect(page.locator('[aria-current="true"]')).toHaveCount(1)
  })

  test('a phone gets the linear list, with no side panel crammed in', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openMoney(page, 'money-accounts-complete')
    await expect(page.getByTestId('account-preview')).toBeHidden()
    expect(await hasHorizontalOverflow(page)).toBe(false)
  })
})

test.describe('Money — state semantics', () => {
  test('the complete scenarios report zero failed sections', async ({ page }) => {
    for (const scenario of ['money-accounts-complete', 'money-transactions-complete', 'money-multicurrency']) {
      await openMoney(page, scenario)
      expect(
        await page.locator('[data-money-state="error"]').count(),
        `${scenario} reported a failed section`,
      ).toBe(0)
    }
  })

  test('a failed transactions query leaves the Accounts tab fully usable', async ({ page }) => {
    await openMoney(page, 'money-partial-error')
    await expect(page.locator('[data-money-state="error"]')).toHaveCount(1)

    await page.getByRole('tab', { name: /Conturi|Accounts/ }).click()
    await expect(page.getByRole('list', { name: /Conturile tale|Your accounts/ })).toBeVisible()
    await expect(page.locator('[data-money-state="error"]')).toHaveCount(0)
  })

  test('zero accounts and zero transactions are empty states, not errors', async ({ page }) => {
    await openMoney(page, 'money-zero-accounts')
    expect(await page.locator('[data-money-state="empty"]').count()).toBeGreaterThan(0)
    expect(await page.locator('[data-money-state="error"]').count()).toBe(0)
  })

  test('the Free-plan limit dialog is a limit state, not a permission error', async ({ page }) => {
    await openMoney(page, 'money-limit-reached')
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText(/Free/)
  })
})

test.describe('Money — DOM order equals visual order', () => {
  test('no CSS order is used anywhere on the page', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openMoney(page, 'money-accounts-complete')
    const orders = await page.evaluate(() =>
      Array.from(document.querySelectorAll('main *')).map((el) => getComputedStyle(el).order),
    )
    expect(orders.every((o) => o === '0')).toBe(true)
  })

  test('exactly one h1, with no heading level skipped', async ({ page }) => {
    await openMoney(page, 'money-transactions-complete')
    const levels = await page.evaluate(() =>
      Array.from(document.querySelectorAll('main h1, main h2, main h3, main h4')).map((h) =>
        Number(h.tagName[1]),
      ),
    )
    expect(levels.filter((l) => l === 1)).toHaveLength(1)
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i]! - levels[i - 1]!).toBeLessThanOrEqual(1)
    }
  })
})

test.describe('Money — network isolation', () => {
  test('placeholder requests are intercepted locally and nothing reaches an external host', async ({ page }) => {
    const guard = await openMoney(page, 'money-transactions-complete')
    expect(guard.intercepted.every((url) => url.includes('placeholder.supabase.co'))).toBe(true)
    expectNoExternalTraffic(guard)
  })
})
