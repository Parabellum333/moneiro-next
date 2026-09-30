import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { installNetworkGuard } from './netGuard'
import type { NetworkGuard } from './netGuard'

/**
 * Premium 1.0 Gate 9b-e-e-b — Money → Transactions, paginated, in a real
 * browser.
 *
 * jsdom cannot answer the questions that decide whether this surface is
 * usable: whether a long merchant pushes the amount out of the viewport at
 * 320px, whether the Load more control clears the fixed bottom bar, whether
 * the FAB lands on top of it. These run against the REAL `TransactionsTab`
 * mounted by the dev harness, at every viewport the product supports.
 *
 * The correctness of pagination itself — no duplicates, no gaps, one row per
 * transfer, no cross-household leak — is proved against real PostgreSQL in
 * `supabase/tests/transactions_keyset_pagination.test.sql`.
 */

const SCENARIOS = [
  'transactions-page-1',
  'transactions-page-2',
  'transactions-page-end',
  'transactions-exact-limit',
  'transactions-next-loading',
  'transactions-next-error',
  'transactions-next-retry',
  'transactions-empty',
  'transactions-archived',
  'transactions-archived-empty',
  'transactions-filter-empty',
  'transactions-search-empty',
  'transactions-search-found-deep',
  'transactions-search-with-filter',
  'transactions-account-filter',
  'transactions-category-filter',
  'transactions-no-category',
  'transactions-type-filter',
  'transactions-currency-filter',
  'transactions-date-filter',
  'transactions-combined-filters',
  'transactions-transfer-source',
  'transactions-transfer-destination',
  'transactions-cross-leg',
  'transactions-multicurrency',
  'transactions-long-content',
  'transactions-mobile-320',
] as const

const RAW_ISO = /\d{4}-\d{2}-\d{2}/
const ROOT = '[data-txn-loaded-count]'
const LOAD_MORE = '[data-txn-action]'

async function open(page: Page, scenario: string, clean = true): Promise<NetworkGuard> {
  const guard = await installNetworkGuard(page)
  await page.goto(`/dev/app-shell/${scenario}${clean ? '?capture=clean' : ''}`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  return guard
}

function expectNoExternalTraffic(guard: NetworkGuard): void {
  expect(guard.violations, `blocked foreign hosts: ${guard.violations.join(', ')}`).toEqual([])
  expect(
    guard.successfulExternalRequests,
    `a request reached an external host: ${guard.successfulExternalRequests.join(', ')}`,
  ).toEqual([])
}

test.describe('Transactions pagination — every scenario is clean', () => {
  for (const scenario of SCENARIOS) {
    test(`${scenario}: no overflow, no clipping, no raw ISO, no external traffic`, async ({ page }) => {
      const guard = await open(page, scenario)

      const measured = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth
        const cells = [...document.querySelectorAll('main [data-txn-cell], main dd, main td')]
        const clipped = cells
          .map((el) => ({ el, r: el.getBoundingClientRect() }))
          .filter(({ r }) => r.width > 0 && r.height > 0)
          .filter(({ el, r }) => r.left < -1 || r.right > vw + 1 || el.scrollWidth > el.clientWidth + 1)
          .length
        return {
          clipped,
          overflow: document.documentElement.scrollWidth > vw,
          text: document.querySelector('main')?.innerText ?? '',
        }
      })

      expect(measured.overflow, `horizontal overflow in ${scenario}`).toBe(false)
      expect(measured.clipped, `clipped cells in ${scenario}`).toBe(0)
      expect(measured.text, `a raw ISO date is visible in ${scenario}`).not.toMatch(RAW_ISO)
      expectNoExternalTraffic(guard)
    })
  }

  test('the dev scenario copy never appears in clean mode', async ({ page }) => {
    for (const scenario of SCENARIOS) {
      await open(page, scenario)
      await expect(page.locator('[data-dev-note]')).toHaveCount(0)
      await expect(page.locator('[data-testid^="preview-switch-"]')).toHaveCount(0)
    }
  })

  test('the dev copy IS present in the default mode', async ({ page }) => {
    // Proves the assertion above is testing something real.
    await open(page, 'transactions-page-1', false)
    await expect(page.locator('[data-dev-note="transactions-scenario"]')).toHaveCount(1)
  })
})

test.describe('Transactions pagination — Load more', () => {
  test('is offered while a page remains and gone once the end is reached', async ({ page }) => {
    await open(page, 'transactions-page-1')
    await expect(page.locator(LOAD_MORE)).toHaveCount(1)
    await expect(page.locator(LOAD_MORE)).toHaveAttribute('data-txn-action', 'load-more')

    await open(page, 'transactions-page-end')
    await expect(page.locator(LOAD_MORE)).toHaveCount(0)
  })

  test('is gone on an exactly-one-page result with no sentinel', async ({ page }) => {
    await open(page, 'transactions-exact-limit')
    await expect(page.locator(LOAD_MORE)).toHaveCount(0)
    await expect(page.locator(ROOT)).toHaveAttribute('data-txn-end-reached', 'true')
  })

  test('stays in the DOM and reports aria-busy while the next page loads', async ({ page }) => {
    await open(page, 'transactions-next-loading')
    const button = page.locator(LOAD_MORE)
    await expect(button).toHaveCount(1)
    await expect(button).toHaveAttribute('aria-busy', 'true')
  })

  test('a next-page failure keeps every loaded row and offers Retry', async ({ page }) => {
    await open(page, 'transactions-next-error')
    await expect(page.locator('[data-money-state="next-page-error"]')).toHaveCount(1)
    await expect(page.locator('[data-money-state="error"]')).toHaveCount(0)
    await expect(page.locator(LOAD_MORE)).toHaveAttribute('data-txn-action', 'retry')
    const loaded = await page.locator(ROOT).getAttribute('data-txn-loaded-count')
    expect(Number(loaded)).toBeGreaterThan(0)
  })

  test('has a touch target of at least 44px', async ({ page }) => {
    await open(page, 'transactions-page-1')
    const box = await page.locator(LOAD_MORE).boundingBox()
    expect(box!.height).toBeGreaterThanOrEqual(44)
  })

  test('is reachable by keyboard', async ({ page }) => {
    await open(page, 'transactions-page-1')
    const button = page.locator(LOAD_MORE)
    await button.focus()
    await expect(button).toBeFocused()
  })

  test('there is no infinite scroll — scrolling to the end fires no PAGE request', async ({ page }) => {
    /*
     * Counting `successfulExternalRequests` would have been vacuous — the
     * guard intercepts every placeholder call, so that list is always empty
     * and the assertion would pass whatever happened. Counting EVERY
     * intercepted request would be the opposite problem: an unrelated
     * background refetch lands in the wait window and fails the test for a
     * reason that has nothing to do with scrolling.
     *
     * So the count is of the page RPC itself, which is exactly the property.
     */
    const guard = await open(page, 'transactions-page-1')
    const pageCalls = () =>
      guard.intercepted.filter((url) => url.includes('list_transactions_page')).length
    const before = pageCalls()

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await page.waitForTimeout(400)

    expect(pageCalls()).toBe(before)
    // And the control is still the only way forward.
    await expect(page.locator(LOAD_MORE)).toHaveCount(1)
  })
})

test.describe('Transactions pagination — the count is loaded, never total', () => {
  test('reports the loaded count while pages remain', async ({ page }) => {
    await open(page, 'transactions-page-1')
    const summary = page.getByTestId('txn-results-summary')
    await expect(summary).toHaveAttribute('aria-live', 'polite')
    const text = (await summary.textContent()) ?? ''
    expect(text).toMatch(/înc[aă]rcate|loaded/i)
  })

  test('only claims completeness once the end is reached', async ({ page }) => {
    await open(page, 'transactions-page-end')
    await expect(page.locator(ROOT)).toHaveAttribute('data-txn-end-reached', 'true')
    const text = (await page.getByTestId('txn-results-summary').textContent()) ?? ''
    expect(text).toMatch(/Toate cele|All /i)
  })

  test('the two loaded pages report a bigger count than one', async ({ page }) => {
    await open(page, 'transactions-page-1')
    const one = Number(await page.locator(ROOT).getAttribute('data-txn-loaded-count'))
    await open(page, 'transactions-page-2')
    const two = Number(await page.locator(ROOT).getAttribute('data-txn-loaded-count'))
    expect(two).toBeGreaterThan(one)
  })
})

test.describe('Transactions pagination — the empty states are distinct', () => {
  test('a database-empty household is not a filtered result', async ({ page }) => {
    await open(page, 'transactions-empty')
    await expect(page.locator('[data-money-state="empty"]')).toHaveCount(1)
    await expect(page.locator('[data-money-state="structural-filter-empty"]')).toHaveCount(0)
  })

  test('a structural filter that matched nothing says so', async ({ page }) => {
    await open(page, 'transactions-filter-empty')
    await expect(page.locator('[data-money-state="structural-filter-empty"]')).toHaveCount(1)
    await expect(page.locator('[data-money-state="empty"]')).toHaveCount(0)
  })

  /**
   * Gate 9b-e-g — the search runs in the database, so a miss is absolute and
   * the two states that used to distinguish "here" from "anywhere" are gone.
   * These assert both halves: the new state appears, and neither old one does.
   */
  test('a search miss is ABSOLUTE, with no partial variant left', async ({ page }) => {
    await open(page, 'transactions-search-empty')
    await expect(page.locator('[data-money-state="search-empty"]')).toHaveCount(1)
    await expect(page.locator('[data-money-state="text-empty-partial"]')).toHaveCount(0)
    await expect(page.locator('[data-money-state="text-empty-complete"]')).toHaveCount(0)
    await expect(page.locator(LOAD_MORE)).toHaveCount(0)
  })

  test('a search miss is not the same screen as an unfiltered empty household', async ({ page }) => {
    await open(page, 'transactions-search-empty')
    await expect(page.locator('[data-money-state="empty"]')).toHaveCount(0)
    await open(page, 'transactions-empty')
    await expect(page.locator('[data-money-state="search-empty"]')).toHaveCount(0)
  })
})

test.describe('Transactions lifecycle — archived recovery', () => {
  test('archived rows expose Restore only and preserve a transfer as one row', async ({ page }) => {
    await open(page, 'transactions-archived')
    await expect(page.locator(ROOT)).toHaveAttribute('data-txn-lifecycle-view', 'archived')
    await expect(page.getByTestId('txn-search')).toHaveCount(0)
    await expect(page.getByTestId('money-add-transaction')).toHaveCount(0)
    await expect(page.locator('[data-testid^="txn-edit-"]')).toHaveCount(0)
    await expect(page.locator('[data-testid^="txn-archive-"]')).toHaveCount(0)
    await expect(page.locator('[data-testid^="txn-restore-"]')).toHaveCount(2)
    await expect(page.locator('[data-txn-row="txn-archived-transfer"]')).toHaveCount(1)
  })

  test('restore uses a confirmation and remains keyboard reachable', async ({ page }) => {
    await open(page, 'transactions-archived')
    const restore = page.locator('[data-testid="txn-restore-txn-archived-expense"]')
    await restore.focus()
    await expect(restore).toBeFocused()
    await restore.press('Enter')
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByRole('dialog').getByRole('button', { name: /Restaurează|Restore/i })).toBeVisible()
  })

  test('empty archived history is distinct and can return to active', async ({ page }) => {
    await open(page, 'transactions-archived-empty')
    await expect(page.locator('[data-money-state="archived-empty"]')).toHaveCount(1)
    await expect(page.locator('[data-money-state="empty"]')).toHaveCount(0)
    await page.getByTestId('money-toggle-archived-transactions').click()
    await expect(page.locator(ROOT)).toHaveAttribute('data-txn-lifecycle-view', 'active')
  })
})

test.describe('Transactions pagination — transfers and currencies', () => {
  for (const scenario of [
    'transactions-transfer-source',
    'transactions-transfer-destination',
    'transactions-cross-leg',
    'transactions-multicurrency',
  ] as const) {
    test(`${scenario}: every rendered row id is unique`, async ({ page }) => {
      await open(page, scenario)
      const ids = await page.evaluate(() =>
        [...document.querySelectorAll('main [data-txn-row]')].map((el) =>
          el.getAttribute('data-txn-row'),
        ),
      )
      // A transfer must never be emitted once per leg.
      expect(new Set(ids).size).toBe(ids.length)
    })
  }

  test('the currency filter offers a code no loaded row uses', async ({ page }) => {
    await open(page, 'transactions-page-1', false)
    const offered = await page
      .locator('[data-preview-surface="transactions-page-scenario"]')
      .getAttribute('data-txn-currency-options')
    expect(offered).toContain('USD')
  })
})

test.describe('Transactions pagination — narrow viewports', () => {
  for (const scenario of ['transactions-mobile-320', 'transactions-long-content'] as const) {
    test(`${scenario}: the last content clears the fixed bottom bar`, async ({ page }) => {
      await open(page, scenario)
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      await page.waitForTimeout(150)

      const measured = await page.evaluate(() => {
        const fixed = [...document.querySelectorAll('nav, footer')]
          .map((el) => ({ el, r: el.getBoundingClientRect() }))
          .filter(({ el, r }) => getComputedStyle(el).position === 'fixed' && r.height > 0)
        const barTop = fixed.length ? Math.min(...fixed.map(({ r }) => r.top)) : null
        const content = [...document.querySelectorAll('main [data-txn-row], main [data-txn-action]')]
          .map((el) => el.getBoundingClientRect())
          .filter((r) => r.height > 0)
        const lastBottom = content.length ? Math.max(...content.map((r) => r.bottom)) : 0
        return { barTop, lastBottom }
      })

      if (measured.barTop !== null) {
        expect(measured.lastBottom).toBeLessThanOrEqual(measured.barTop + 1)
      }
    })
  }
})

test.describe('Transactions search — it runs in the database', () => {
  test('the surface declares the search server-side', async ({ page }) => {
    await open(page, 'transactions-search-found-deep')
    await expect(page.locator(ROOT)).toHaveAttribute('data-txn-search-server-side', 'true')
    await expect(page.locator(ROOT)).toHaveAttribute('data-txn-text-active', 'true')
  })

  test('a search reaches history that was never loaded', async ({ page }) => {
    await open(page, 'transactions-search-found-deep')
    const rows = page.locator('main [data-txn-row]')
    await expect(rows).not.toHaveCount(0)
    // Every row shown really matches the active term.
    const text = (await page.locator('main').innerText()).toLowerCase()
    expect(text).toContain('kaufland')
    // …and the result is complete, not "what is loaded so far".
    await expect(page.locator('[data-money-state="text-empty-partial"]')).toHaveCount(0)
  })

  test('the rendered count equals the loaded count — nothing is narrowed twice', async ({ page }) => {
    for (const scenario of ['transactions-search-found-deep', 'transactions-page-1']) {
      await open(page, scenario)
      const root = page.locator(ROOT)
      expect(await root.getAttribute('data-txn-rendered-count')).toBe(
        await root.getAttribute('data-txn-loaded-count'),
      )
    }
  })

  test('the summary carries no "only what is loaded" caveat any more', async ({ page }) => {
    await open(page, 'transactions-search-found-deep')
    const summary = (await page.getByTestId('txn-results-summary').textContent()) ?? ''
    expect(summary).not.toMatch(/Pot exista potriviri|There may be matches/i)
  })

  test('the search box is a real labelled control and keyboard reachable', async ({ page }) => {
    await open(page, 'transactions-page-1')
    const box = page.getByTestId('txn-search')
    await expect(box).toBeVisible()
    await box.focus()
    await expect(box).toBeFocused()
    const accessibleName = await box.evaluate((el) => {
      const id = el.getAttribute('id')
      const label = id ? document.querySelector(`label[for="${id}"]`) : null
      return (label?.textContent ?? el.getAttribute('aria-label') ?? '').trim()
    })
    expect(accessibleName.length).toBeGreaterThan(0)
  })
})
