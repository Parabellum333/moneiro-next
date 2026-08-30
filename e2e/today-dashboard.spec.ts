import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { installNetworkGuard } from './netGuard'
import type { NetworkGuard } from './netGuard'

/**
 * Premium 1.0 Gate 8a — the Today dashboard's real responsive behaviour, in
 * real Chromium, on the real AppShell, driven by the deterministic dev-only
 * fixtures (`/dev/app-shell/today-*`, dev/VITE_E2E only — see
 * `src/app/devRoutesIsolation.test.ts`). No auth, no Supabase, no real data.
 *
 * These specs run on every configured project (320 → 1440), so the
 * no-horizontal-overflow invariant is checked well below the four viewports
 * the gate names, not only at them.
 *
 * Gate 8a.1 — every page load goes through `installNetworkGuard`, which
 * answers the harness's placeholder-Supabase calls locally and FAILS the test
 * on a request to any other host. Pages are opened in clean capture mode
 * (`?capture=clean`) so what is asserted here is exactly what the owner-review
 * captures show: the product's own fold, without the harness's switcher.
 */

async function openTodayPreview(page: Page, scenario: string): Promise<NetworkGuard> {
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

/** True when an element's own content is wider than the box that renders it. */
async function isClipped(page: Page, testId: string): Promise<boolean> {
  return page.evaluate((id) => {
    const el = document.querySelector(`[data-testid="${id}"]`)
    if (!el) return true
    return el.scrollWidth > el.clientWidth + 1
  }, testId)
}

const SCENARIOS = [
  'today-complete',
  'today-multicurrency',
  'today-empty',
  'today-partial-error',
  'today-long',
] as const

test.describe('Today dashboard — responsive', () => {
  for (const scenario of SCENARIOS) {
    test(`${scenario}: no horizontal overflow, no external traffic`, async ({ page }, testInfo) => {
      const guard = await openTodayPreview(page, scenario)
      expect(
        await hasHorizontalOverflow(page),
        `horizontal overflow on ${scenario} at ${testInfo.project.name}`,
      ).toBe(false)
      expectNoExternalTraffic(guard)
    })
  }

  test('long content scrolls to the end without the bottom bar or FAB covering it', async ({ page }) => {
    const guard = await openTodayPreview(page, 'today-long')
    const last = page.getByRole('region', { name: /Tranzacții recente|Recent transactions/ })
    await last.scrollIntoViewIfNeeded()
    await expect(last).toBeVisible()
    expect(await hasHorizontalOverflow(page)).toBe(false)
    expectNoExternalTraffic(guard)
  })

  test('a short desktop viewport (1024x600) still reaches every section without overflow', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 600 })
    const guard = await openTodayPreview(page, 'today-complete')
    await expect(page.getByTestId('today-date-line')).toBeVisible()
    expect(await hasHorizontalOverflow(page)).toBe(false)

    const recent = page.getByRole('region', { name: /Tranzacții recente|Recent transactions/ })
    await recent.scrollIntoViewIfNeeded()
    await expect(recent).toBeVisible()
    expectNoExternalTraffic(guard)
  })
})

/**
 * Gate 8a.1, correction C — at 390px the V1 layout clipped both the
 * transaction date ("Alimente · 2026-0…") and the merchant. The date, the
 * amount and its currency must now be fully readable; only the free-text
 * title may be cut, and then only with its full value still reachable.
 */
test.describe('Today dashboard — transaction rows on a phone', () => {
  for (const width of [320, 390]) {
    test(`at ${width}px the category/date line and the amount are never clipped`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      const guard = await openTodayPreview(page, 'today-complete')

      const recent = page.getByRole('region', { name: /Tranzacții recente|Recent transactions/ })
      await recent.scrollIntoViewIfNeeded()

      const rows = await page.locator('[data-testid^="txn-meta-"]').all()
      expect(rows.length).toBeGreaterThan(0)

      for (const meta of rows) {
        const id = (await meta.getAttribute('data-testid'))!
        const txnId = id.replace('txn-meta-', '')
        expect(await isClipped(page, id), `the category/date line is clipped at ${width}px`).toBe(false)
        expect(
          await isClipped(page, `txn-amount-${txnId}`),
          `the amount is clipped at ${width}px`,
        ).toBe(false)
        // The whole date, not an ellipsis, and localized (never raw ISO).
        const metaText = (await meta.textContent()) ?? ''
        expect(metaText).not.toContain('…')
        expect(metaText).not.toMatch(/\d{4}-\d{2}-\d{2}/)
      }

      expect(await hasHorizontalOverflow(page)).toBe(false)
      expectNoExternalTraffic(guard)
    })

    test(`at ${width}px the row edit/archive controls stay reachable and meet the touch target`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      await openTodayPreview(page, 'today-complete')

      const recent = page.getByRole('region', { name: /Tranzacții recente|Recent transactions/ })
      await recent.scrollIntoViewIfNeeded()

      const edit = page.locator('[data-testid^="txn-edit-"]').first()
      const archive = page.locator('[data-testid^="txn-archive-"]').first()
      for (const control of [edit, archive]) {
        await expect(control).toBeVisible()
        const box = await control.boundingBox()
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)
        expect(box?.width ?? 0).toBeGreaterThanOrEqual(44)
      }
    })
  }
})

test.describe('Today dashboard — dates are localized, never raw ISO', () => {
  test('no bare YYYY-MM-DD is visible anywhere on the dashboard', async ({ page }) => {
    const guard = await openTodayPreview(page, 'today-complete')
    const text = await page.locator('main').innerText()
    expect(text).not.toMatch(/\b\d{4}-\d{2}-\d{2}\b/)
    expectNoExternalTraffic(guard)
  })

  test('the same holds for the multi-currency scenario', async ({ page }) => {
    await openTodayPreview(page, 'today-multicurrency')
    const text = await page.locator('main').innerText()
    expect(text).not.toMatch(/\b\d{4}-\d{2}-\d{2}\b/)
  })
})

test.describe('Today dashboard — clean capture mode', () => {
  test('hides the harness switcher without changing the page content', async ({ page }) => {
    await installNetworkGuard(page)

    await page.goto('/dev/app-shell/today-complete')
    await expect(page.getByRole('navigation', { name: 'Dev preview context switcher' })).toBeVisible()
    const withChrome = await page.locator('main h1, main h2').allInnerTexts()

    await page.goto('/dev/app-shell/today-complete?capture=clean')
    await expect(page.getByTestId('today-date-line')).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Dev preview context switcher' })).toHaveCount(0)
    expect(await page.locator('main h1, main h2').allInnerTexts()).toEqual(withChrome)
  })

  test('in clean mode the page heading sits directly under the real header', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await installNetworkGuard(page)

    await page.goto('/dev/app-shell/today-complete')
    const withChrome = (await page.getByRole('heading', { level: 1 }).boundingBox())!.y

    await page.goto('/dev/app-shell/today-complete?capture=clean')
    const clean = (await page.getByRole('heading', { level: 1 }).boundingBox())!.y

    // The switcher is genuinely gone, so the real fold moves up.
    expect(clean).toBeLessThan(withChrome)
  })
})

test.describe('Today dashboard — DOM order equals visual order', () => {
  test('sections keep their reading order at desktop width (no CSS order anywhere)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openTodayPreview(page, 'today-complete')

    const orders = await page.evaluate(() =>
      Array.from(document.querySelectorAll('main *')).map(
        (el) => getComputedStyle(el).order,
      ),
    )
    expect(orders.every((o) => o === '0')).toBe(true)
  })

  test('every section heading is an h2 under exactly one h1', async ({ page }) => {
    await openTodayPreview(page, 'today-complete')

    const levels = await page.evaluate(() =>
      Array.from(document.querySelectorAll('main h1, main h2, main h3, main h4'))
        .map((h) => Number(h.tagName[1])),
    )
    expect(levels.filter((l) => l === 1)).toHaveLength(1)
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i]! - levels[i - 1]!).toBeLessThanOrEqual(1)
    }
  })
})

/**
 * Gate 8a.1, correction E — a financial alert and a failed section must never
 * be counted as the same thing. `role="alert"` alone cannot tell them apart
 * (a danger-tone financial message uses it too), so both carry an explicit
 * marker.
 */
test.describe('Today dashboard — section-state semantics', () => {
  test('the complete scenario has financial alerts but ZERO failed sections', async ({ page }) => {
    await openTodayPreview(page, 'today-complete')
    expect(await page.locator('[data-today-state="error"]').count()).toBe(0)
    expect(await page.locator('[data-today-alert]').count()).toBeGreaterThan(0)
  })

  test('the multi-currency scenario also has ZERO failed sections', async ({ page }) => {
    await openTodayPreview(page, 'today-multicurrency')
    expect(await page.locator('[data-today-state="error"]').count()).toBe(0)
  })

  test('the partial-failure scenario reports exactly the sections that failed', async ({ page }) => {
    await openTodayPreview(page, 'today-partial-error')
    const failed = await page.locator('[data-today-state="error"]').evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-today-section')).sort(),
    )
    expect(failed).toEqual(['obligations', 'recent', 'safe-to-spend'])
    await expect(page.getByRole('button', { name: /Retry|Reîncearcă/ })).toHaveCount(3)
    // A failed Safe-to-Spend must not produce alerts derived from it.
    expect(await page.locator('[data-today-alert]').count()).toBe(0)
  })

  test('the empty scenario reports empty states, not errors', async ({ page }) => {
    await openTodayPreview(page, 'today-empty')
    expect(await page.locator('[data-today-state="error"]').count()).toBe(0)
    expect(await page.locator('[data-today-state="empty"]').count()).toBeGreaterThan(0)
  })
})

test.describe('Today dashboard — partial failure', () => {
  test('one failed section does not remove the rest of the dashboard', async ({ page }) => {
    const guard = await openTodayPreview(page, 'today-partial-error')
    // The balances and shortcuts sections still render in full…
    await expect(
      page.getByRole('region', { name: /Averea ta netă|Your net worth/ }),
    ).toBeVisible()
    await expect(
      page.getByRole('region', { name: /Scurtături|Shortcuts/ }),
    ).toBeVisible()
    // …while the failed ones say so explicitly, rather than looking empty.
    await expect(
      page.getByText(/nu a putut fi încărcată|could not be loaded/).first(),
    ).toBeVisible()
    expectNoExternalTraffic(guard)
  })
})

/**
 * Gate 8a.1, correction F — the guard itself must actually be doing something:
 * the harness DOES issue placeholder-Supabase calls (from `AddFlow`, mounted
 * by the real `AppShell`), and they must be answered locally rather than
 * dispatched.
 */
test.describe('Today dashboard — network isolation', () => {
  test('placeholder requests are intercepted locally and nothing reaches an external host', async ({ page }) => {
    const guard = await openTodayPreview(page, 'today-complete')
    expect(guard.intercepted.length).toBeGreaterThan(0)
    expect(guard.intercepted.every((url) => url.includes('placeholder.supabase.co'))).toBe(true)
    expectNoExternalTraffic(guard)
  })
})
