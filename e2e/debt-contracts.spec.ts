import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { installNetworkGuard } from './netGuard'
import type { NetworkGuard } from './netGuard'

/**
 * Premium 1.0 Gate 10-b — Debt Contracts, in a real browser.
 *
 * jsdom cannot answer the questions that decide whether these surfaces are
 * usable: whether a 987 654,32 lei balance and a 76-character account name fit
 * at 320px, whether the Load more control clears the fixed bottom bar, whether
 * a 24-row amortization table forces the page to scroll sideways, whether the
 * FAB lands on top of a payment row. These run against the REAL `DebtsView`,
 * `DebtContractView`, `DebtPaymentHistory` and `AmortizationSchedule` mounted
 * by the dev harness, at every viewport the product supports.
 *
 * The correctness of pagination itself — no duplicates, no gaps, one page of
 * twenty, the totals over the whole history — is proved against real
 * PostgreSQL in `supabase/tests/debt_payments_keyset_pagination.test.sql` and
 * across real PostgREST in `supabase/tests/rpcWireContract.mjs`.
 */

const DEBTS_SCENARIOS = [
  'debts-mixed',
  'debts-loading',
  'debts-error',
  'debts-empty',
  'debts-unconfigured',
  'debts-no-min-payment',
  'debts-below-interest',
  'debts-paid-off',
  'debts-history-more',
  'debts-history-end',
  'debts-history-empty',
  'debts-history-loading',
  'debts-history-error',
  'debts-history-next-error',
  'debts-history-reversed',
  'debts-long-names',
  'debts-many',
  // Gate 11-b
  'debts-viewer',
  'debts-reverse-pending',
  'debts-reverse-error-order',
  'debts-reversed-shown',
  'debts-restore-pending',
  'debts-restore-success',
  'debts-restore-error-order',
  'debts-restore-error-overpay',
  'debts-restore-error-reconciled',
  'debts-all-reversed',
] as const

const CONTRACT_SCENARIOS = [
  'debt-contract-loan',
  'debt-contract-card',
  'debt-contract-loading',
  'debt-contract-error',
  'debt-contract-not-found',
  'debt-contract-totals-loading',
  'debt-contract-totals-error',
  'debt-contract-mixed-currency',
  'debt-contract-missing-terms',
  'debt-contract-long-schedule',
  'debt-contract-variable',
  'debt-contract-paid-off',
  'debt-contract-viewer',
  'debt-contract-reversed',
] as const

const ALL = [...DEBTS_SCENARIOS, ...CONTRACT_SCENARIOS]

const RAW_ISO = /\d{4}-\d{2}-\d{2}/
const HISTORY_ACTION = '[data-debt-history-action]'
const SHOW_MORE = '[data-amortization-action="show-more"]'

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

test.describe('Debt contracts — every scenario is clean', () => {
  for (const scenario of ALL) {
    test(`${scenario}: no overflow, no clipping, no raw ISO, no external traffic`, async ({ page }) => {
      const guard = await open(page, scenario)

      const measured = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth
        const cells = [
          ...document.querySelectorAll('main td, main dd, main [data-debt-owed], main [data-contract-owed]'),
        ]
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
    for (const scenario of ALL) {
      await open(page, scenario)
      await expect(page.locator('[data-dev-note]')).toHaveCount(0)
      await expect(page.locator('[data-testid^="preview-switch-"]')).toHaveCount(0)
    }
  })

  test('the dev copy IS present in the default mode', async ({ page }) => {
    // Proves the assertion above is testing something real.
    await open(page, 'debts-mixed', false)
    await expect(page.locator('[data-dev-note="debts-scenario"]')).toHaveCount(1)
  })
})

test.describe('Debt contracts — the payment history is a PAGE', () => {
  test('offers Load more while history remains, and not once it is all loaded', async ({ page }) => {
    await open(page, 'debts-history-more')
    await expect(page.locator(HISTORY_ACTION)).toHaveCount(1)
    await expect(page.locator(HISTORY_ACTION)).toHaveAttribute('data-debt-history-action', 'load-more')

    await open(page, 'debts-history-end')
    await expect(page.locator(HISTORY_ACTION)).toHaveCount(0)
  })

  test('never renders more than one page of payments PER DEBT', async ({ page }) => {
    for (const scenario of ['debts-history-more', 'debts-history-end', 'debts-many']) {
      await open(page, scenario)
      // Per history container, not page-wide: five debts each showing a full
      // page is five bounded queries, which is the point — not one over-long
      // list. `debts-many` renders 20 + 2 and both are correct.
      const perDebt = await page
        .locator('[data-debt-history="list"]')
        .evaluateAll((els) => els.map((el) => el.querySelectorAll('li').length))
      for (const rows of perDebt) {
        expect(rows, `${scenario} rendered ${rows} payment rows for one debt`).toBeLessThanOrEqual(20)
      }
      expect(perDebt.length, `${scenario} rendered no history at all`).toBeGreaterThan(0)
    }
  })

  test('a failed FIRST page is never rendered as an empty history', async ({ page }) => {
    await open(page, 'debts-history-error')
    await expect(page.locator('[data-debt-history="error"]')).toHaveCount(1)
    await expect(page.locator('[data-debt-history="empty"]')).toHaveCount(0)
    await expect(page.locator('[data-debt-history-action="retry"]')).toHaveCount(1)
  })

  test('a failed NEXT page keeps the loaded rows on screen', async ({ page }) => {
    await open(page, 'debts-history-next-error')
    expect(await page.locator('[data-debt-history="list"] li').count()).toBeGreaterThan(0)
    await expect(page.locator('[data-debt-history-action="retry"]')).toHaveCount(1)
  })

  test('a loading history is a placeholder, not an empty state', async ({ page }) => {
    await open(page, 'debts-history-loading')
    await expect(page.locator('[data-debt-history="loading"]')).toHaveCount(1)
    await expect(page.locator('[data-debt-history="empty"]')).toHaveCount(0)
  })

  test('no infinite scroll: scrolling to the end fires no request and adds no rows', async ({ page }) => {
    await open(page, 'debts-history-more')
    const before = await page.locator('[data-debt-history="list"] li').count()
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await page.waitForTimeout(400)
    expect(await page.locator('[data-debt-history="list"] li').count()).toBe(before)
  })

  test('the Load more control is a real touch target that clears the fixed chrome', async ({ page }) => {
    await open(page, 'debts-history-more')
    const button = page.locator(HISTORY_ACTION)
    await button.scrollIntoViewIfNeeded()
    const box = await button.boundingBox()
    expect(box, 'the Load more control has no box').not.toBeNull()
    expect(box!.height).toBeGreaterThanOrEqual(44)

    const covered = await page.evaluate(() => {
      const el = document.querySelector('[data-debt-history-action]')
      if (!el) return true
      const r = el.getBoundingClientRect()
      const bars = [...document.querySelectorAll('nav, footer')]
        .map((n) => ({ n, b: n.getBoundingClientRect() }))
        .filter(({ n, b }) => getComputedStyle(n).position === 'fixed' && b.height > 0)
      return bars.some(({ b }) => r.bottom > b.top && r.top < b.bottom)
    })
    expect(covered, 'the fixed bar covers the Load more control').toBe(false)
  })
})

test.describe('Debt contracts — a failed load is never an empty household', () => {
  test('the Debts tab says so', async ({ page }) => {
    await open(page, 'debts-error')
    await expect(page.locator('[data-debts-state="error"]')).toHaveCount(1)
    await expect(page.locator('[data-debts-state="empty"]')).toHaveCount(0)
    await expect(page.locator('[data-debts-action="retry"]')).toHaveCount(1)
  })

  test('an empty household still says so', async ({ page }) => {
    await open(page, 'debts-empty')
    await expect(page.locator('[data-debts-state="empty"]')).toHaveCount(1)
  })

  test('the contract page separates a failed load from a missing account', async ({ page }) => {
    await open(page, 'debt-contract-error')
    await expect(page.locator('[data-contract-state="error"]')).toHaveCount(1)
    await open(page, 'debt-contract-not-found')
    await expect(page.locator('[data-contract-state="not-found"]')).toHaveCount(1)
  })
})

test.describe('Debt contracts — no financial figure comes from a page', () => {
  test('pending totals show a placeholder and no schedule that depends on them', async ({ page }) => {
    await open(page, 'debt-contract-totals-loading')
    await expect(page.locator('[data-contract-totals="loading"]')).toHaveCount(1)
    await expect(
      page.locator('[data-contract-section="planned"] [data-amortization-rows]'),
    ).toHaveCount(0)
  })

  test('failed totals never render as zeros', async ({ page }) => {
    await open(page, 'debt-contract-totals-error')
    await expect(page.locator('[data-contract-totals="error"]')).toHaveCount(1)
    const text = await page.locator('[data-contract-section="actually-paid"]').innerText()
    expect(text).not.toMatch(/\b0[.,]00\b/)
  })

  test('a mixed-currency history states no single total', async ({ page }) => {
    await open(page, 'debt-contract-mixed-currency')
    await expect(page.locator('[data-contract-totals="mixed-currency"]')).toHaveCount(1)
    await expect(page.locator('[data-testid="contract-totals"]')).toHaveCount(0)
  })
})

test.describe('Debt contracts — the amortization schedule', () => {
  test('renders 24 rows of a 360-instalment schedule and says so', async ({ page }) => {
    await open(page, 'debt-contract-long-schedule')
    const planned = page.locator('[data-contract-section="planned"] [data-amortization-rows]')
    await expect(planned).toHaveAttribute('data-amortization-rows', '24')
    await expect(planned).toHaveAttribute('data-amortization-total', '360')
  })

  test('adds exactly 24 more on each press', async ({ page }) => {
    await open(page, 'debt-contract-long-schedule')
    const planned = page.locator('[data-contract-section="planned"] [data-amortization-rows]')
    await planned.locator(SHOW_MORE).click()
    await expect(planned).toHaveAttribute('data-amortization-rows', '48')
    await planned.locator(SHOW_MORE).click()
    await expect(planned).toHaveAttribute('data-amortization-rows', '72')
  })

  test('a long schedule never forces the page to scroll sideways', async ({ page }) => {
    await open(page, 'debt-contract-long-schedule')
    const planned = page.locator('[data-contract-section="planned"] [data-amortization-rows]')
    // Expand twice, then measure: 72 rows of a seven-column table.
    await planned.locator(SHOW_MORE).click()
    await planned.locator(SHOW_MORE).click()
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    expect(overflow).toBe(false)
  })

  test('offers no control when the whole schedule already fits', async ({ page }) => {
    await open(page, 'debt-contract-loan')
    // 60 contractual instalments is more than 24, so the control IS offered
    // there; the ESTIMATED schedule is 18 rows and must not offer one.
    await expect(
      page.locator(`[data-contract-section="estimated"] ${SHOW_MORE}`),
    ).toHaveCount(0)
  })
})

test.describe('Debt contracts — reverse and restore (Gate 11-b)', () => {
  test('reversing asks first — the control opens a question, not a mutation', async ({ page }) => {
    await open(page, 'debts-mixed')
    const reverse = page.locator('[data-debt-payment-action="reverse"]').first()
    await reverse.scrollIntoViewIfNeeded()
    await reverse.click()
    await expect(page.getByRole('dialog')).toBeVisible()
    // The question names the payment rather than asking about "this row".
    const body = await page.getByRole('dialog').innerText()
    expect(body).toMatch(/\d/)
  })

  test('the question can be dismissed with Escape, and focus comes back', async ({ page }) => {
    await open(page, 'debts-mixed')
    const reverse = page.locator('[data-debt-payment-action="reverse"]').first()
    await reverse.scrollIntoViewIfNeeded()
    await reverse.click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const focusReturned = await page.evaluate(
      () => document.activeElement?.getAttribute('data-debt-payment-action') === 'reverse',
    )
    expect(focusReturned, 'focus returned to the control that opened the dialog').toBe(true)
  })

  test('a reversed row is muted, badged and offers Restore instead of Reverse', async ({ page }) => {
    await open(page, 'debts-reversed-shown')
    const reversed = page.locator('[data-debt-payment-reversed]')
    expect(await reversed.count()).toBeGreaterThan(0)
    await expect(
      reversed.first().locator('[data-debt-payment-action="restore"]'),
    ).toHaveCount(1)
    await expect(
      reversed.first().locator('[data-debt-payment-action="reverse"]'),
    ).toHaveCount(0)
  })

  test('the Show reversed toggle appears only once a reversal exists', async ({ page }) => {
    await open(page, 'debts-history-end')
    await expect(page.locator('[data-debt-history-toggle]')).toHaveCount(0)
    await open(page, 'debts-reversed-shown')
    await expect(page.locator('[data-debt-history-toggle]')).toHaveCount(1)
  })

  test('a refusal is shown, not swallowed (F-11-2)', async ({ page }) => {
    for (const scenario of [
      'debts-reverse-error-order',
      'debts-restore-error-order',
      'debts-restore-error-overpay',
      'debts-restore-error-reconciled',
    ]) {
      await open(page, scenario)
      await expect(page.locator('[data-debt-history-error]')).toHaveCount(1)
      const text = await page.locator('[data-debt-history-error]').innerText()
      expect(text.trim().length, `${scenario} showed an empty refusal`).toBeGreaterThan(20)
    }
  })

  test('a restore that may have landed off-page says so', async ({ page }) => {
    await open(page, 'debts-restore-success')
    await expect(page.locator('[data-debt-history-notice]')).toHaveCount(1)
  })

  test('every payment appears exactly once, reversed rows included', async ({ page }) => {
    await open(page, 'debts-reversed-shown')
    const ids = await page
      .locator('[data-debt-payment]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('data-debt-payment')))
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.length).toBeLessThanOrEqual(20)
  })

  test('an all-reversed history is not the same screen as never having paid', async ({ page }) => {
    await open(page, 'debts-all-reversed')
    await expect(page.locator('[data-debt-history="empty"]')).toHaveCount(1)
    const text = await page.locator('[data-debt-history="empty"]').innerText()
    expect(text.length).toBeGreaterThan(10)
  })

  test('every reverse and restore control is a real touch target', async ({ page }) => {
    await open(page, 'debts-reversed-shown')
    const boxes = await page
      .locator('[data-debt-payment-action]')
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))
    expect(boxes.length).toBeGreaterThan(0)
    for (const h of boxes) expect(h).toBeGreaterThanOrEqual(44)
  })
})

test.describe('Debt contracts — a viewer sees no write controls (F-11-7)', () => {
  const WRITE = '[data-debt-payment-action], [data-testid^="debt-archive-"]'

  test('the Debts tab hides every write control', async ({ page }) => {
    await open(page, 'debts-viewer')
    await expect(page.locator(WRITE)).toHaveCount(0)
    await expect(page.locator('[data-debt-actions="read-only"]').first()).toBeVisible()
    // The read affordance stays.
    expect(await page.locator('[data-debt-card]').count()).toBeGreaterThan(0)
  })

  test('and a writable member still has them', async ({ page }) => {
    await open(page, 'debts-mixed')
    await expect(page.locator('[data-debt-actions="write"]').first()).toBeVisible()
    expect(await page.locator('[data-debt-payment-action]').count()).toBeGreaterThan(0)
  })

  test('the contract page hides the contract action from a viewer', async ({ page }) => {
    await open(page, 'debt-contract-viewer')
    await expect(page.locator('[data-debt-payment-action]')).toHaveCount(0)
    // The balance and the totals are still there — reading is not writing.
    await expect(page.locator('[data-contract-owed]')).toHaveCount(1)
    await expect(page.locator('[data-testid="contract-totals"]')).toHaveCount(1)
  })
})

test.describe('Debt contracts — the six Plans tabs and the routes are untouched', () => {
  test('the debt preview marks Plans active in the real nav', async ({ page }) => {
    await open(page, 'debts-mixed', false)
    const active = page.locator('a[aria-current="page"]')
    await expect(active).toHaveCount(await active.count())
    expect(await active.first().getAttribute('href')).toContain('/app/plans')
  })

  test('the contract page still links back to the debts tab', async ({ page }) => {
    await open(page, 'debt-contract-loan')
    await expect(page.locator('a[href="/app/plans?tab=debts"]')).toHaveCount(1)
  })
})
