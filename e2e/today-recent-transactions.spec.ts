import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { installNetworkGuard } from './netGuard'
import type { NetworkGuard } from './netGuard'

/**
 * Premium 1.0 Gate 9b-e-f-b — Today's recent transactions, bounded 6+1, in a
 * real browser.
 *
 * The read contract itself (limit 6, no cursor, no filters, sentinel dropped)
 * is proved against a mocked PostgREST boundary in
 * `todayTransactionsService.test.ts`, and the RPC's own guarantees — total
 * order, one row per transfer, no cross-household leak — in
 * `supabase/tests/transactions_keyset_pagination.test.sql`.
 *
 * What only a real browser can answer is whether the changed action ("View all
 * transactions", a longer label than "View accounts") still fits beside the
 * heading at 320px, and whether the surface really stayed a fixed summary
 * rather than growing a second Load more.
 */

const SCENARIOS = [
  'today-recent-few',
  'today-recent-exact',
  'today-recent-more',
  'today-recent-transfer',
  'today-recent-long-text',
  'today-recent-error',
  'today-complete',
  'today-multicurrency',
  'today-empty',
  'today-loading',
  'today-partial-error',
  'today-long',
] as const

const RAW_ISO = /\d{4}-\d{2}-\d{2}/
const RECENT = /Tranzacții recente|Recent transactions/
const ACTION = /View all transactions|Vezi toate tranzacțiile/

async function open(page: Page, scenario: string): Promise<NetworkGuard> {
  const guard = await installNetworkGuard(page)
  await page.goto(`/dev/app-shell/${scenario}?capture=clean`)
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

/** Rows inside the recent-transactions section only, never the whole page. */
function recentRows(page: Page) {
  return page.getByRole('region', { name: RECENT }).locator('[data-txn-row]')
}

test.describe('Today recent transactions — every scenario is clean', () => {
  for (const scenario of SCENARIOS) {
    test(`${scenario}: no overflow, no clipping, no raw ISO, no external traffic`, async ({
      page,
    }) => {
      const guard = await open(page, scenario)

      const measured = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth
        const section = [...document.querySelectorAll('main section')].find((s) =>
          /Tranzacții recente|Recent transactions/.test(s.querySelector('h2')?.textContent ?? ''),
        )
        const cells = section ? [...section.querySelectorAll('a, dd, td, [data-txn-cell]')] : []
        const clipped = cells
          .map((el) => ({ el, r: el.getBoundingClientRect() }))
          .filter(({ r }) => r.width > 0 && r.height > 0)
          .filter(({ el, r }) => r.left < -1 || r.right > vw + 1 || el.scrollWidth > el.clientWidth + 1)
          .length
        return {
          clipped,
          overflow: document.documentElement.scrollWidth > vw,
          text: section instanceof HTMLElement ? section.innerText : '',
        }
      })

      expect(measured.overflow, `horizontal overflow in ${scenario}`).toBe(false)
      expect(measured.clipped, `clipped cells in ${scenario}`).toBe(0)
      expect(measured.text, `a raw ISO date is visible in ${scenario}`).not.toMatch(RAW_ISO)
      expectNoExternalTraffic(guard)
    })
  }
})

test.describe('Today recent transactions — the display cap', () => {
  test('never renders more than six rows, in any populated scenario', async ({ page }) => {
    for (const scenario of [
      'today-complete',
      'today-multicurrency',
      'today-recent-more',
      'today-recent-exact',
      'today-recent-transfer',
      'today-recent-long-text',
      'today-long',
    ]) {
      await open(page, scenario)
      const count = await recentRows(page).count()
      expect(count, `${scenario} rendered ${count} rows`).toBeLessThanOrEqual(6)
      expect(count, `${scenario} rendered nothing`).toBeGreaterThan(0)
    }
  })

  test('renders fewer than the cap without inventing rows', async ({ page }) => {
    await open(page, 'today-recent-few')
    await expect(recentRows(page)).toHaveCount(3)
  })

  test('every rendered row id is unique — a transfer is one row, never one per leg', async ({
    page,
  }) => {
    for (const scenario of ['today-recent-transfer', 'today-multicurrency']) {
      await open(page, scenario)
      const ids = await recentRows(page).evaluateAll((els) =>
        els.map((el) => el.getAttribute('data-txn-row')),
      )
      expect(ids.length).toBeGreaterThan(0)
      expect(new Set(ids).size, `${scenario} rendered a duplicate row`).toBe(ids.length)
    }
  })

  test('no row renders as blank text', async ({ page }) => {
    await open(page, 'today-recent-more')
    const texts = await recentRows(page).evaluateAll((els) =>
      els.map((el) => (el instanceof HTMLElement ? el.innerText.trim() : '')),
    )
    expect(texts.length).toBe(6)
    for (const text of texts) expect(text.length).toBeGreaterThan(0)
  })
})

test.describe('Today recent transactions — the truncation note is measured', () => {
  test('exactly six rows with nothing older shows NO note', async ({ page }) => {
    await open(page, 'today-recent-exact')
    await expect(recentRows(page)).toHaveCount(6)
    await expect(page.getByTestId('today-recent-truncated')).toHaveCount(0)
  })

  test('six rows with a sentinel behind them DOES show the note', async ({ page }) => {
    await open(page, 'today-recent-more')
    await expect(recentRows(page)).toHaveCount(6)
    await expect(page.getByTestId('today-recent-truncated')).toBeVisible()
  })

  test('fewer than the cap shows no note', async ({ page }) => {
    await open(page, 'today-recent-few')
    await expect(page.getByTestId('today-recent-truncated')).toHaveCount(0)
  })

  test('the note states no total', async ({ page }) => {
    await open(page, 'today-recent-more')
    const text = (await page.getByTestId('today-recent-truncated').textContent()) ?? ''
    // It may name how many are SHOWN (6); it must not claim a household total.
    expect(text).not.toMatch(/\b(1\d\d|[1-9]\d{2,})\b/)
  })
})

test.describe('Today recent transactions — it is a summary, not a second list', () => {
  test('offers no Load more control even when older rows exist', async ({ page }) => {
    await open(page, 'today-recent-more')
    const section = page.getByRole('region', { name: RECENT })
    await expect(section.locator('[data-txn-action]')).toHaveCount(0)
    await expect(section.getByRole('button', { name: /load more|încarcă mai/i })).toHaveCount(0)
  })

  test('scrolling to the end fires no transaction request — there is no infinite scroll', async ({
    page,
  }) => {
    const guard = await open(page, 'today-recent-more')
    const pageCalls = () =>
      guard.intercepted.filter((url) => url.includes('list_transactions_page')).length
    const before = pageCalls()

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await page.waitForTimeout(400)

    expect(pageCalls()).toBe(before)
  })
})

test.describe('Today recent transactions — the onward action', () => {
  test('names the destination and points at the Money transactions tab', async ({ page }) => {
    await open(page, 'today-complete')
    const section = page.getByRole('region', { name: RECENT })
    const link = section.getByRole('link', { name: ACTION })
    await expect(link).toBeVisible()
    await expect(link).toHaveAttribute('href', '/app/money?tab=transactions')
  })

  test('is not the same destination as the net-worth action', async ({ page }) => {
    await open(page, 'today-complete')
    const recent = page
      .getByRole('region', { name: RECENT })
      .getByRole('link', { name: ACTION })
    const netWorth = page
      .getByRole('region', { name: /Averea ta netă|Your net worth/ })
      .getByRole('link')
      .first()
    expect(await recent.getAttribute('href')).not.toBe(await netWorth.getAttribute('href'))
  })

  test.describe('at every viewport the label fits beside the heading', () => {
    for (const width of [320, 390, 768, 1280]) {
      test(`${width}px: no clipping, no overflow, 44px touch target`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 })
        await open(page, 'today-recent-more')

        const link = page.getByRole('region', { name: RECENT }).getByRole('link', { name: ACTION })
        await link.scrollIntoViewIfNeeded()
        await expect(link).toBeVisible()

        const box = (await link.boundingBox())!
        expect(box.height, 'touch target').toBeGreaterThanOrEqual(44)
        expect(box.x).toBeGreaterThanOrEqual(-1)
        expect(box.x + box.width).toBeLessThanOrEqual(width + 1)

        const clipped = await link.evaluate((el) => el.scrollWidth > el.clientWidth + 1)
        expect(clipped, `the label is clipped at ${width}px`).toBe(false)

        const text = (await link.textContent())?.trim() ?? ''
        expect(text.length).toBeGreaterThan(0)
        expect(text).not.toContain('…')

        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
          ),
        ).toBe(false)
      })
    }
  })

  test('is reachable by keyboard', async ({ page }) => {
    await open(page, 'today-complete')
    const link = page.getByRole('region', { name: RECENT }).getByRole('link', { name: ACTION })
    await link.focus()
    await expect(link).toBeFocused()
  })
})

test.describe('Today recent transactions — states stay distinct', () => {
  test('a failed section says so, and does not read as an empty household', async ({ page }) => {
    await open(page, 'today-recent-error')
    const failed = await page
      .locator('[data-today-state="error"]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('data-today-section')))
    expect(failed).toEqual(['recent'])
    await expect(page.getByRole('button', { name: /Retry|Reîncearcă/ })).toBeVisible()
    await expect(page.locator('[data-today-state="empty"][data-today-section="recent"]')).toHaveCount(0)
    // The rest of the dashboard is untouched by this section's failure.
    await expect(page.getByRole('region', { name: /Averea ta netă|Your net worth/ })).toBeVisible()
    await expect(page.getByRole('region', { name: /Scurtături|Shortcuts/ })).toBeVisible()
  })

  test('an empty household shows the empty state, not an error', async ({ page }) => {
    await open(page, 'today-empty')
    await expect(page.locator('[data-today-state="empty"][data-today-section="recent"]')).toHaveCount(1)
    await expect(page.locator('[data-today-state="error"][data-today-section="recent"]')).toHaveCount(0)
    await expect(page.getByTestId('today-recent-truncated')).toHaveCount(0)
  })

  test('a pending query shows a placeholder, not an empty state', async ({ page }) => {
    await open(page, 'today-loading')
    await expect(page.locator('[data-today-state="loading"][data-today-section="recent"]')).toHaveCount(1)
    await expect(page.locator('[data-today-state="empty"][data-today-section="recent"]')).toHaveCount(0)
  })
})

test.describe('Today recent transactions — currencies are never mixed', () => {
  test('each row keeps its own currency and nothing is summed', async ({ page }) => {
    await open(page, 'today-multicurrency')
    const text = (await page.getByRole('region', { name: RECENT }).innerText()) ?? ''
    expect(text).toMatch(/€|EUR/)
    expect(text).toMatch(/RON|lei/i)
    // No total line: the section reports rows, never an aggregate.
    expect(text).not.toMatch(/Total/i)
  })
})

test.describe('Today recent transactions — no console errors', () => {
  test('the populated and truncated scenarios log nothing to the console', async ({ page }) => {
    const errors: string[] = []
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    page.on('pageerror', (err) => errors.push(err.message))

    for (const scenario of ['today-recent-more', 'today-recent-exact', 'today-recent-transfer']) {
      await open(page, scenario)
    }
    expect(errors, errors.join('\n')).toEqual([])
  })
})
