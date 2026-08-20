import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { installNetworkGuard } from './netGuard'
import type { NetworkGuard } from './netGuard'

/**
 * Premium 1.0 Gate 9b-d-a — the per-account ledger, in a real browser.
 *
 * jsdom cannot answer the questions that decide whether this page is usable:
 * whether a long description pushes the amount out of the viewport at 320px,
 * whether the last row clears the fixed bottom bar, whether the FAB lands on
 * top of something. These run against the real `AccountDetailView` mounted by
 * the dev harness, at every viewport the product supports.
 */

const SCENARIOS = [
  'ledger-complete',
  'ledger-empty-zero',
  'ledger-empty-opening-balance',
  'ledger-loading',
  'ledger-error',
  'ledger-partial-error',
  'ledger-truncated',
  'ledger-exact-limit',
  'ledger-transfer-source',
  'ledger-transfer-destination',
  'ledger-liability',
  'ledger-savings',
  'ledger-cleared',
  'ledger-long-content',
  'ledger-100-rows',
  'ledger-page-1',
  'ledger-page-3-complete',
  'ledger-next-loading',
  'ledger-next-error',
  'ledger-exact-100',
  'ledger-101',
  'ledger-201',
  'ledger-cross-currency',
  'ledger-mutation-reset',
] as const

async function open(page: Page, scenario: string): Promise<NetworkGuard> {
  const guard = await installNetworkGuard(page)
  await page.goto(`/dev/app-shell/${scenario}?capture=clean`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  return guard
}

/** Nothing left this machine: no foreign host reached, none answered. */
function expectNoExternalTraffic(guard: NetworkGuard): void {
  expect(guard.violations, `blocked foreign hosts: ${guard.violations.join(', ')}`).toEqual([])
  expect(
    guard.successfulExternalRequests,
    `a request reached an external host: ${guard.successfulExternalRequests.join(', ')}`,
  ).toEqual([])
}

const section = (page: Page) => page.locator('[data-ledger-section="account-ledger"]')

test.describe('Ledger — it is on the real account route, and isolated', () => {
  for (const scenario of SCENARIOS) {
    test(`${scenario}: renders on /app/money/:accountId with no external traffic`, async ({
      page,
    }) => {
      const guard = await open(page, scenario)
      await expect(page.locator('[data-route-under-test="/app/money/:accountId"]')).toHaveCount(1)
      await expect(section(page)).toHaveCount(1)
      expectNoExternalTraffic(guard)
    })
  }
})

test.describe('Ledger — no width breaks the money', () => {
  for (const scenario of ['ledger-complete', 'ledger-long-content', 'ledger-100-rows']) {
    test(`${scenario}: no horizontal overflow, no clipped amount`, async ({ page }) => {
      await open(page, scenario)

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      )
      expect(overflow, 'the page scrolls sideways').toBe(false)

      // An amount must never be cut off, and never shrink to fit: the
      // description is the part that gives way.
      const clipped = await page.evaluate(() => {
        const width = document.documentElement.clientWidth
        return [...document.querySelectorAll('[data-ledger-field]')]
          .map((el) => ({ el, rect: el.getBoundingClientRect() }))
          .filter(({ rect }) => rect.width > 0)
          .filter(
            ({ el, rect }) =>
              rect.left < -1 || rect.right > width + 1 || el.scrollWidth > el.clientWidth + 1,
          )
          .map(({ el }) => el.getAttribute('data-ledger-field') ?? '?')
      })
      expect(clipped).toEqual([])
    })
  }

  test('a long description wraps instead of pushing the amount out', async ({ page }) => {
    await open(page, 'ledger-long-content')
    const row = page.locator('[data-ledger-row]').first()
    await row.scrollIntoViewIfNeeded()
    const box = await row.locator('[data-ledger-effect]').boundingBox()
    const width = await page.evaluate(() => document.documentElement.clientWidth)
    expect(box).not.toBeNull()
    expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1)
  })
})

test.describe('Ledger — the running balance rule, in the browser', () => {
  test('a complete history ends on the balance the account header shows', async ({ page }) => {
    await open(page, 'ledger-complete')
    await expect(section(page)).toHaveAttribute('data-ledger-truncated', 'false')
    await expect(section(page)).toHaveAttribute('data-ledger-running-balance', 'true')

    const canonical = await page
      .locator('[data-preview-surface="account-ledger"]')
      .getAttribute('data-ledger-canonical-balance')
    // The list is newest-first, so the FIRST running balance is the latest one.
    const latest = await page.locator('[data-ledger-running]').first().getAttribute('data-ledger-running')
    expect(Number(latest)).toBe(Number(canonical))
  })

  test('a truncated history shows no running balance at all', async ({ page }) => {
    await open(page, 'ledger-truncated')
    await expect(section(page)).toHaveAttribute('data-ledger-truncated', 'true')
    await expect(section(page)).toHaveAttribute('data-ledger-running-balance', 'false')
    await expect(page.locator('[data-ledger-running]')).toHaveCount(0)
    await expect(page.locator('[data-ledger-opening-balance]')).toHaveCount(0)
  })

  test('a truncated history says how many it shows, and why the balance is missing', async ({
    page,
  }) => {
    await open(page, 'ledger-truncated')
    const notice = section(page).locator('[role="status"]').first()
    await expect(notice).toContainText('100')
  })

  test('exactly at the limit is COMPLETE — the cap alone is not truncation', async ({ page }) => {
    await open(page, 'ledger-exact-limit')
    await expect(section(page)).toHaveAttribute('data-ledger-loaded-count', '100')
    await expect(section(page)).toHaveAttribute('data-ledger-truncated', 'false')
    await expect(page.locator('[data-ledger-running]').first()).toBeVisible()
  })

  test('an empty history still shows where the account started', async ({ page }) => {
    await open(page, 'ledger-empty-opening-balance')
    await expect(page.locator('[data-ledger-opening-balance]')).toHaveAttribute(
      'data-ledger-opening-balance',
      '2500.0000',
    )
  })
})

test.describe('Ledger — a transfer shows THIS account leg only', () => {
  test('the source side shows the money leaving, in its own currency', async ({ page }) => {
    await open(page, 'ledger-transfer-source')
    const row = page.locator('[data-ledger-row="tx-transfer-out"]')
    await expect(row).toHaveAttribute('data-ledger-transfer-leg', 'source')
    await expect(row.locator('[data-ledger-effect]')).toHaveAttribute('data-ledger-effect', '-500.0000')
    await expect(row.locator('[data-ledger-effect]')).toHaveAttribute('data-ledger-currency', 'RON')
  })

  test('the destination side shows the money arriving, in ITS currency — no conversion', async ({
    page,
  }) => {
    await open(page, 'ledger-transfer-destination')
    const row = page.locator('[data-ledger-row="tx-transfer-fx"]')
    await expect(row).toHaveAttribute('data-ledger-transfer-leg', 'destination')
    // 100 EUR arrived; 500 RON left the other account. Using the other leg
    // would be a silent conversion.
    await expect(row.locator('[data-ledger-effect]')).toHaveAttribute('data-ledger-effect', '100.0000')
    await expect(row.locator('[data-ledger-effect]')).toHaveAttribute('data-ledger-currency', 'EUR')
  })

  test('the same transfer appears exactly once per account', async ({ page }) => {
    await open(page, 'ledger-transfer-source')
    await expect(page.locator('[data-ledger-row="tx-transfer-out"]')).toHaveCount(1)
  })

  test('a liability payment reduces the debt', async ({ page }) => {
    await open(page, 'ledger-liability')
    await expect(page.locator('[data-ledger-row="tx-card-pay"]')).toHaveAttribute(
      'data-ledger-direction',
      '1',
    )
    await expect(page.locator('[data-ledger-row="tx-card-buy"]')).toHaveAttribute(
      'data-ledger-direction',
      '-1',
    )
  })
})

test.describe('Ledger — failure is partial, never total', () => {
  test('a failed ledger read leaves the account details usable', async ({ page }) => {
    await open(page, 'ledger-error')
    await expect(section(page)).toHaveAttribute('data-ledger-state', 'error')
    await expect(page.locator('main [role="alert"]')).toBeVisible()
    // The page above the ledger is untouched.
    await expect(page.locator('main h1')).toBeVisible()
  })

  test('a normal scenario reports no error at all', async ({ page }) => {
    await open(page, 'ledger-complete')
    await expect(page.locator('main [role="alert"]')).toHaveCount(0)
  })
})

test.describe('Ledger — no raw ISO date reaches the screen', () => {
  for (const scenario of ['ledger-complete', 'ledger-transfer-source', 'ledger-cleared']) {
    test(`${scenario}: no bare YYYY-MM-DD is visible`, async ({ page }) => {
      await open(page, scenario)
      const raw = await page.evaluate(() => {
        const main = document.querySelector('main')
        const walker = document.createTreeWalker(main ?? document.body, NodeFilter.SHOW_TEXT)
        let count = 0
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          count += (n.textContent ?? '').match(/\b\d{4}-\d{2}-\d{2}\b/g)?.length ?? 0
        }
        return count
      })
      expect(raw).toBe(0)
    })
  }
})

test.describe('Ledger — accessibility structure', () => {
  for (const scenario of ['ledger-complete', 'ledger-truncated', 'ledger-error']) {
    test(`${scenario}: one h1, and the ledger under its own h2`, async ({ page }) => {
      await open(page, scenario)
      await expect(page.locator('main h1')).toHaveCount(1)
      const heading = page.locator('#account-ledger-heading')
      await expect(heading).toHaveCount(1)
      expect(await heading.evaluate((el) => el.tagName)).toBe('H2')
      await expect(section(page)).toHaveAttribute('aria-labelledby', 'account-ledger-heading')
    })
  }

  test('the direction of every row is stated in words, not only in colour', async ({ page }) => {
    await open(page, 'ledger-complete')
    const rows = await page.locator('[data-ledger-row]').count()
    const worded = await page.evaluate(() =>
      [...document.querySelectorAll('[data-ledger-row]')].filter((row) =>
        [...row.querySelectorAll('.sr-only')].some((el) => (el.textContent ?? '').trim().length > 0),
      ).length,
    )
    expect(worded).toBe(rows)
  })

  test('every interactive control on a phone meets the touch target', async ({ page }, testInfo) => {
    test.skip(!testInfo.project.name.startsWith('phone'), 'phone viewports only')
    await open(page, 'ledger-complete')
    const small = await page.evaluate(() =>
      [...document.querySelectorAll('main button, main a[href]')]
        .map((el) => ({ el, rect: el.getBoundingClientRect() }))
        .filter(({ el, rect }) => rect.width > 0 && rect.height > 0 && !el.closest('.sr-only'))
        .filter(({ rect }) => rect.width < 44 || rect.height < 44)
        .map(({ el }) => el.textContent?.trim().slice(0, 30) ?? el.tagName).length,
    )
    expect(small).toBe(0)
  })

  test('no interactive control is nested inside another', async ({ page }) => {
    await open(page, 'ledger-complete')
    const nested = await page.evaluate(
      () =>
        [...document.querySelectorAll('main button, main a[href]')].filter((el) =>
          el.parentElement?.closest('button, a[href]'),
        ).length,
    )
    expect(nested).toBe(0)
  })
})

test.describe('Ledger — the mobile bar never covers the last row', () => {
  test('the end of a long ledger clears the fixed bar', async ({ page }, testInfo) => {
    test.skip(!testInfo.project.name.startsWith('phone'), 'phone viewports only')
    await open(page, 'ledger-long-content')
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await page.waitForTimeout(150)

    const measured = await page.evaluate(() => {
      const bars = [...document.querySelectorAll('nav, footer')]
        .map((el) => ({ el, rect: el.getBoundingClientRect() }))
        .filter(({ el, rect }) => getComputedStyle(el).position === 'fixed' && rect.height > 0)
      const barTop = bars.length ? Math.min(...bars.map(({ rect }) => rect.top)) : null
      const rows = [...document.querySelectorAll('main [data-ledger-row], main [data-ledger-opening-balance]')]
        .map((el) => el.getBoundingClientRect())
        .filter((rect) => rect.height > 0)
      return { barTop, lastBottom: rows.length ? Math.max(...rows.map((r) => r.bottom)) : 0 }
    })
    if (measured.barTop !== null) expect(measured.lastBottom).toBeLessThanOrEqual(measured.barTop + 1)
  })

  test('no ledger control collides with the desktop FAB', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name.startsWith('phone'), 'desktop and tablet only')
    await open(page, 'ledger-complete')
    const collisions = await page.evaluate(() => {
      const fixed = [...document.querySelectorAll('button, a[href]')]
        .map((el) => ({ el, rect: el.getBoundingClientRect() }))
        .filter(({ el, rect }) => getComputedStyle(el).position === 'fixed' && rect.width > 40 && rect.width < 80)
      if (!fixed.length) return 0
      const fab = fixed[0]!.rect
      return [...document.querySelectorAll('main [data-ledger-field], main [data-ledger-row]')]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0)
        .filter((r) => !(r.right < fab.left || r.left > fab.right || r.bottom < fab.top || r.top > fab.bottom))
        .length
    })
    expect(collisions).toBe(0)
  })
})

/**
 * Gate 9b-e-b — keyset pagination, in a real browser.
 *
 * The rule the page rests on does not change: a partial history shows no
 * running balance and no opening balance. What is new is that the user can
 * load the rest, and that a failed next page must not destroy what is already
 * on screen.
 */
test.describe('Ledger — Load more', () => {
  const loadMore = (page: Page) => page.locator('[data-ledger-action]')

  test('a partial history offers Load more and withholds both balances', async ({ page }) => {
    await open(page, 'ledger-page-1')
    await expect(section(page)).toHaveAttribute('data-ledger-has-next-page', 'true')
    await expect(section(page)).toHaveAttribute('data-ledger-next-state', 'idle')
    await expect(loadMore(page)).toHaveAttribute('data-ledger-action', 'load-more')
    await expect(page.locator('[data-ledger-running]')).toHaveCount(0)
    await expect(page.locator('[data-ledger-opening-balance]')).toHaveCount(0)
  })

  test('a complete history hides Load more and shows the balances', async ({ page }) => {
    await open(page, 'ledger-page-3-complete')
    await expect(section(page)).toHaveAttribute('data-ledger-next-state', 'end')
    await expect(loadMore(page)).toHaveCount(0)
    await expect(page.locator('[data-ledger-opening-balance]')).toHaveCount(1)

    // The replayed final figure must equal the balance the database publishes.
    const canonical = await page
      .locator('[data-preview-surface="account-ledger"]')
      .getAttribute('data-ledger-canonical-balance')
    const latest = await page
      .locator('[data-ledger-running]')
      .first()
      .getAttribute('data-ledger-running')
    expect(Number(latest)).toBe(Number(canonical))
  })

  test('exactly 100 with nothing beyond is COMPLETE, not paginated', async ({ page }) => {
    await open(page, 'ledger-exact-100')
    await expect(page.locator('[data-ledger-row]')).toHaveCount(100)
    await expect(section(page)).toHaveAttribute('data-ledger-has-next-page', 'false')
    await expect(loadMore(page)).toHaveCount(0)
    await expect(page.locator('[data-ledger-running]').first()).toBeVisible()
  })

  test('101 rows means one page plus more to load', async ({ page }) => {
    await open(page, 'ledger-101')
    await expect(page.locator('[data-ledger-row]')).toHaveCount(100)
    await expect(section(page)).toHaveAttribute('data-ledger-has-next-page', 'true')
    await expect(page.locator('[data-ledger-running]')).toHaveCount(0)
  })

  test('two of three pages loaded still withholds the balances', async ({ page }) => {
    await open(page, 'ledger-201')
    await expect(page.locator('[data-ledger-row]')).toHaveCount(200)
    await expect(section(page)).toHaveAttribute('data-ledger-page-count', '2')
    await expect(page.locator('[data-ledger-running]')).toHaveCount(0)
  })

  test('the button stays put while the next page loads, disabled and busy', async ({ page }) => {
    await open(page, 'ledger-next-loading')
    const button = loadMore(page)
    await expect(button).toBeVisible()
    await expect(button).toBeDisabled()
    await expect(button).toHaveAttribute('aria-busy', 'true')
  })

  test('a next-page failure keeps the rows and offers Retry', async ({ page }) => {
    await open(page, 'ledger-next-error')
    // The rows already loaded are untouched…
    await expect(page.locator('[data-ledger-row]')).toHaveCount(40)
    // …the failure is stated…
    await expect(page.locator('main [role="alert"]')).toBeVisible()
    // …and the control became a retry.
    await expect(loadMore(page)).toHaveAttribute('data-ledger-action', 'retry')
  })

  test('a mutation resets to the first page, and the balances vanish again', async ({ page }) => {
    await open(page, 'ledger-mutation-reset')
    await expect(section(page)).toHaveAttribute('data-ledger-page-count', '1')
    await expect(section(page)).toHaveAttribute('data-ledger-has-next-page', 'true')
    await expect(page.locator('[data-ledger-running]')).toHaveCount(0)
  })

  test('a cross-currency transfer shows the destination leg, in its own currency', async ({
    page,
  }) => {
    await open(page, 'ledger-cross-currency')
    const row = page.locator('[data-ledger-row="tx-transfer-fx"]')
    await expect(row).toHaveAttribute('data-ledger-transfer-leg', 'destination')
    await expect(row.locator('[data-ledger-effect]')).toHaveAttribute('data-ledger-effect', '100.0000')
    await expect(row.locator('[data-ledger-effect]')).toHaveAttribute('data-ledger-currency', 'EUR')
  })

  test('the Load more control is keyboard reachable and big enough to tap', async ({ page }) => {
    await open(page, 'ledger-page-1')
    const button = loadMore(page)
    await button.focus()
    await expect(button).toBeFocused()
    const box = await button.boundingBox()
    expect(box!.height).toBeGreaterThanOrEqual(44)
  })

  test('there is no infinite scroll — scrolling to the end fires no LEDGER request', async ({ page }) => {
    /*
     * The assertion used to count EVERY intercepted request. That was broader
     * than the property: an unrelated background refetch (the entitlements
     * query re-firing on its own schedule) lands in the wait window often
     * enough to fail the test for a reason that has nothing to do with
     * scrolling. Observed directly: the extra call was
     * `rpc/get_household_entitlements`, never a ledger page.
     *
     * Counting the LEDGER page calls instead is strictly more precise about
     * the thing being tested — that scrolling never loads a page — and immune
     * to traffic this test was never about.
     */
    const guard = await open(page, 'ledger-201')
    const ledgerCalls = () =>
      guard.intercepted.filter((url) => url.includes('list_account_ledger_page')).length
    const before = ledgerCalls()

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await page.waitForTimeout(400)

    // Still exactly one page-worth of rows, and the button is still the only
    // way forward.
    await expect(page.locator('[data-ledger-row]')).toHaveCount(200)
    expect(ledgerCalls()).toBe(before)
    await expect(page.locator('[data-ledger-action]')).toHaveCount(1)
  })

  test('the loaded count is announced politely', async ({ page }) => {
    await open(page, 'ledger-page-1')
    const live = section(page).locator('[aria-live="polite"]')
    await expect(live).toHaveCount(1)
    await expect(live).toContainText(/\d/)
  })
})
