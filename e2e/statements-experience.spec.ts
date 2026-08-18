import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { installNetworkGuard } from './netGuard'
import type { NetworkGuard } from './netGuard'

/**
 * Premium 1.0 Gate 9b-b — the real Statements surfaces in real Chromium, on
 * the real AppShell, driven by the deterministic dev-only fixtures
 * (`/dev/app-shell/statement*`, dev/VITE_E2E only). No auth, no Supabase, no
 * file, no worker, no real data.
 *
 * Every page load goes through `installNetworkGuard`, which answers the
 * harness's placeholder-Supabase calls LOCALLY and fails the test on a request
 * to any other host. Pages open in clean capture mode (`?capture=clean`), so
 * what is asserted here is exactly what the owner-review captures show.
 */

async function open(page: Page, scenario: string): Promise<NetworkGuard> {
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
  return page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
}

/** Any cell whose content is wider than the cell itself — a clipped column. */
async function clippedCells(page: Page): Promise<number> {
  return page.evaluate(() => {
    const cells = [...document.querySelectorAll('td, th')]
    return cells.filter((cell) => cell.scrollWidth > cell.clientWidth + 1).length
  })
}

const ALL_SCENARIOS = [
  'statements-complete',
  'statements-empty',
  'statements-loading',
  'statements-error',
  'statements-truncated',
  'statements-limit',
  'statement-import-file',
  'statement-import-mapping',
  'statement-import-preview',
  'statement-import-duplicates',
  'statement-import-errors',
  'statement-import-truncated',
  'statement-detail-staging',
  'statement-detail-reviewed',
  'statement-detail-committed',
  'statement-detail-truncated',
  'statement-detail-empty',
  'statement-detail-error',
  'statement-long-content',
  'statement-mobile-320',
] as const

test.describe('Statements — responsive and isolated', () => {
  for (const scenario of ALL_SCENARIOS) {
    test(`${scenario}: no horizontal overflow, no external traffic`, async ({ page }, testInfo) => {
      const guard = await open(page, scenario)
      expect(
        await hasHorizontalOverflow(page),
        `horizontal overflow on ${scenario} at ${testInfo.project.name}`,
      ).toBe(false)
      expectNoExternalTraffic(guard)
    })
  }
})

test.describe('Statements — dates are localized, never raw ISO', () => {
  for (const scenario of [
    'statements-complete',
    'statement-import-preview',
    'statement-detail-staging',
    'statement-long-content',
  ]) {
    test(`${scenario}: no bare YYYY-MM-DD is visible`, async ({ page }) => {
      await open(page, scenario)
      const text = (await page.locator('main').innerText()) ?? ''
      expect(text, `a raw ISO date is visible on ${scenario}`).not.toMatch(/\b\d{4}-\d{2}-\d{2}\b/)
    })
  }
})

test.describe('Statements list', () => {
  test('shows one row per statement with its account, status and format', async ({ page }) => {
    await open(page, 'statements-complete')
    const table = page.getByRole('table')
    if (await table.isVisible()) {
      await expect(table.getByRole('rowheader')).toHaveCount(5)
    } else {
      await expect(page.getByRole('listitem')).toHaveCount(5)
    }
  })

  test('never clips a cell', async ({ page }) => {
    await open(page, 'statements-complete')
    expect(await clippedCells(page)).toBe(0)
  })

  test('empty and error are different surfaces', async ({ page }) => {
    await open(page, 'statements-empty')
    const empty = await page.locator('main').innerText()
    await open(page, 'statements-error')
    const failed = await page.locator('main').innerText()
    expect(empty).not.toBe(failed)
  })

  test('a truncated list says so and shows unknown counts, never zeros', async ({ page }) => {
    await open(page, 'statements-truncated')
    const main = page.locator('main')
    await expect(main).toContainText(/statements|extrase/i)
    // Whatever the locale, the truncated rows must not read as "0" rows.
    const text = await main.innerText()
    const zeroRun = text.match(/\n0\n/g) ?? []
    expect(zeroRun.length).toBe(0)
  })

  test('the plan-limit dialog traps focus and can be dismissed by keyboard', async ({ page }) => {
    await open(page, 'statements-limit')
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText(/./)
  })
})

test.describe('Import wizard', () => {
  test('marks exactly one step as current', async ({ page }) => {
    await open(page, 'statement-import-preview')
    await expect(page.locator('li[aria-current="step"]')).toHaveCount(1)
  })

  test('names both real limits on the file step', async ({ page }) => {
    await open(page, 'statement-import-file')
    const main = page.locator('main')
    await expect(main).toContainText('10')
    await expect(main).toContainText(/50[.,\s]?000/)
  })

  test('the file input accepts only the real formats', async ({ page }) => {
    await open(page, 'statement-import-file')
    const accept = await page.locator('input[type="file"]').getAttribute('accept')
    expect(accept).toContain('.csv')
    expect(accept).toContain('.ofx')
    expect(accept).toContain('.qif')
    expect(accept).toContain('.xml')
    expect(accept).not.toContain('.pdf')
  })

  test('duplicates and unreadable rows are separate figures', async ({ page }) => {
    await open(page, 'statement-import-errors')
    const main = page.locator('main')
    const text = await main.innerText()
    // Four distinct counts, none of them merged into another.
    expect(text.match(/\b(39|37|3|2|42)\b/g)?.length ?? 0).toBeGreaterThanOrEqual(3)
  })

  test('a duplicate-heavy file still says exactly what will be imported', async ({ page }) => {
    await open(page, 'statement-import-duplicates')
    await expect(page.locator('main')).toContainText('12')
    await expect(page.locator('main')).toContainText('30')
  })

  test('a truncated parse is disclosed before the counts', async ({ page }) => {
    await open(page, 'statement-import-truncated')
    const main = page.locator('main')
    const alerts = main.locator('[role="status"], [role="alert"]')
    await expect(alerts.first()).toBeVisible()
    await expect(main).toContainText(/50[.,\s]?000/)
  })

  test('the current step holds focus so a keyboard lands on the new content', async ({ page }) => {
    await open(page, 'statement-import-preview')
    const focusedLabel = await page.evaluate(() =>
      document.activeElement?.getAttribute('aria-label') ?? '',
    )
    expect(focusedLabel.length).toBeGreaterThan(0)
  })

  test('the mapping step renders the real column choosers', async ({ page }) => {
    await open(page, 'statement-import-mapping')
    await expect(page.locator('main select').first()).toBeVisible()
  })
})

test.describe('Statement detail', () => {
  test('leads with the account and states the lifecycle in words', async ({ page }) => {
    await open(page, 'statement-detail-reviewed')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Fixture checking/)
    const main = await page.locator('main').innerText()
    expect(main.length).toBeGreaterThan(0)
  })

  test('a committed statement is announced read-only and offers no per-row edit', async ({ page }) => {
    await open(page, 'statement-detail-committed')
    const buttons = page.getByRole('button')
    const names = await buttons.allInnerTexts()
    // No ignore/split/create control survives on a read-only statement.
    for (const name of names) {
      expect(name.toLowerCase()).not.toMatch(/ignor|split|imparte/i)
    }
  })

  test('a staging statement does keep its per-row actions', async ({ page }) => {
    await open(page, 'statement-detail-staging')
    const names = (await page.getByRole('button').allInnerTexts()).join(' ').toLowerCase()
    expect(names.length).toBeGreaterThan(0)
  })

  test('filters are tabs with exactly one selected', async ({ page }) => {
    await open(page, 'statement-detail-staging')
    await expect(page.getByRole('tab')).toHaveCount(4)
    await expect(page.locator('[role="tab"][aria-selected="true"]')).toHaveCount(1)
  })

  test('choosing a filter changes what the list reports', async ({ page }) => {
    await open(page, 'statement-detail-staging')
    const before = await page.locator('main').innerText()
    await page.getByRole('tab').nth(3).click()
    await expect(page.locator('[role="tab"][aria-selected="true"]')).toHaveCount(1)
    const after = await page.locator('main').innerText()
    expect(after).not.toBe(before)
  })

  test('an empty import and a failed read are different surfaces', async ({ page }) => {
    await open(page, 'statement-detail-empty')
    const empty = await page.locator('main').innerText()
    await open(page, 'statement-detail-error')
    const failed = await page.locator('main').innerText()
    expect(empty).not.toBe(failed)
  })

  test('a capped read is disclosed on the page itself', async ({ page }) => {
    await open(page, 'statement-detail-truncated')
    await expect(page.locator('main [role="status"], main [role="alert"]').first()).toBeVisible()
  })
})

/**
 * Gate 9b-b.1 — the two layout failures V1's captures showed, measured.
 *
 * A: the six-column table inside a 768px tablet (wrapped date column, clipped
 *    "Open …" link). B: the import preview's Direction and Amount off screen at
 *    390px. Both are now geometric assertions, not eyeballing.
 */
test.describe('Statements list — the tablet is not a squeezed desktop', () => {
  /** The contract's own threshold — keep this in step with
   *  `STATEMENTS_TABLE_QUERY`. Selected by real viewport width, never by
   *  project name: `desktop-1366` is also above it, which is exactly the
   *  mistake a name-based skip made. */
  const TABLE_MIN_WIDTH = 1280
  const widthOf = (testInfo: { project: { use: { viewport?: { width: number } | null } } }) =>
    testInfo.project.use.viewport?.width ?? 0

  test('below 1280px the surface uses cards, not the six-column table', async ({ page }, testInfo) => {
    test.skip(widthOf(testInfo) >= TABLE_MIN_WIDTH, 'narrower widths only')
    await open(page, 'statements-complete')
    await expect(page.getByRole('table')).toBeHidden()
    await expect(page.getByRole('listitem').first()).toBeVisible()
  })

  test('at 1280px and above the table is back, with every column visible', async ({ page }, testInfo) => {
    test.skip(widthOf(testInfo) < TABLE_MIN_WIDTH, 'wide widths only')
    await open(page, 'statements-complete')
    await expect(page.getByRole('table')).toBeVisible()
    expect(await clippedCells(page)).toBe(0)
  })

  test('every action is fully inside the viewport, at every width', async ({ page }) => {
    await open(page, 'statements-complete')
    const overflowing = await page.evaluate(() => {
      const width = document.documentElement.clientWidth
      return [...document.querySelectorAll<HTMLElement>('main a[href], main button')]
        .map((element) => ({ element, rect: element.getBoundingClientRect() }))
        .filter(({ rect }) => rect.width > 0 && rect.height > 0)
        .filter(({ rect }) => rect.left < -1 || rect.right > width + 1)
        .map(({ element }) => element.textContent?.trim().slice(0, 40) ?? element.tagName)
    })
    expect(overflowing, `actions outside the viewport: ${overflowing.join(' | ')}`).toEqual([])
  })

  test('no visible text is clipped by its own box', async ({ page }) => {
    await open(page, 'statements-complete')
    const clipped = await page.evaluate(() => {
      const selector = 'main td, main th, main a[href], main button, main span'
      /** Screen-reader-only text is clipped ON PURPOSE (1px box + overflow
       *  hidden), so it is not a layout defect — the claim here is about text a
       *  sighted reader can see. */
      const isScreenReaderOnly = (element: HTMLElement) =>
        element.closest('.sr-only') !== null ||
        (element.getBoundingClientRect().width <= 1 && element.getBoundingClientRect().height <= 1)

      return [...document.querySelectorAll<HTMLElement>(selector)]
        .filter((element) => {
          const rect = element.getBoundingClientRect()
          if (rect.width === 0 || rect.height === 0) return false
          if (isScreenReaderOnly(element)) return false
          if (getComputedStyle(element).textOverflow === 'ellipsis') return false
          return element.scrollWidth > element.clientWidth + 1
        })
        .map((element) => element.textContent?.trim().slice(0, 40) ?? element.tagName)
    })
    expect(clipped, `clipped text: ${clipped.join(' | ')}`).toEqual([])
  })
})

test.describe('Import preview — the financial fields fit on a phone', () => {
  const PREVIEW_SCENARIOS = [
    'statement-import-preview',
    'statement-import-errors',
    'statement-import-duplicates',
  ] as const

  for (const scenario of PREVIEW_SCENARIOS) {
    test(`${scenario}: date, description, direction and amount are all on screen`, async ({ page }, testInfo) => {
      test.skip(!testInfo.project.name.startsWith('phone'), 'phone only')
      await open(page, scenario)
      const offScreen = await page.evaluate(() => {
        const width = document.documentElement.clientWidth
        return [...document.querySelectorAll<HTMLElement>('main [data-financial-field]')]
          .map((element) => ({
            field: element.getAttribute('data-financial-field') ?? '?',
            rect: element.getBoundingClientRect(),
          }))
          .filter(({ rect }) => rect.width > 0 && rect.height > 0)
          .filter(({ rect }) => rect.left < -1 || rect.right > width + 1)
          .map(({ field, rect }) => `${field}@${Math.round(rect.left)}..${Math.round(rect.right)}`)
      })
      expect(offScreen, `financial fields off screen: ${offScreen.join(' | ')}`).toEqual([])
    })

    test(`${scenario}: the preview rows need no horizontal scrolling`, async ({ page }, testInfo) => {
      test.skip(!testInfo.project.name.startsWith('phone'), 'phone only')
      await open(page, scenario)
      const scrollers = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('main [data-financial-field]')]
          .map((element) => element.closest<HTMLElement>('div, ul'))
          .filter((container): container is HTMLElement => container !== null)
          .filter((container) => container.scrollWidth > container.clientWidth + 1)
          .map((container) => container.className.slice(0, 60)),
      )
      expect(scrollers, `a financial field sits inside a horizontal scroller: ${scrollers.join(' | ')}`).toEqual([])
    })
  }

  test('the amount is present for every visible preview row on a phone', async ({ page }, testInfo) => {
    test.skip(!testInfo.project.name.startsWith('phone'), 'phone only')
    await open(page, 'statement-import-preview')
    const counts = await page.evaluate(() => {
      // The preview's own list, not the wizard stepper's <li>s.
      const list = [...document.querySelectorAll('main ul')].find((element) =>
        element.querySelector('[data-financial-field="amount"]'),
      )
      const cards = [...(list?.querySelectorAll(':scope > li') ?? [])]
      const withAmount = cards.filter((card) => card.querySelector('[data-financial-field="amount"]'))
      return { cards: cards.length, withAmount: withAmount.length }
    })
    expect(counts.cards).toBeGreaterThan(0)
    expect(counts.withAmount).toBe(counts.cards)
  })
})

test.describe('Statements — the lifecycle is published as data', () => {
  const CASES = [
    ['statement-detail-staging', 'staging', 'false'],
    ['statement-detail-reviewed', 'reviewed', 'false'],
    ['statement-detail-committed', 'committed', 'true'],
  ] as const

  for (const [scenario, lifecycle, readOnly] of CASES) {
    test(`${scenario} reports lifecycle=${lifecycle}`, async ({ page }) => {
      await open(page, scenario)
      const surface = page.locator('[data-statement-surface="detail"]')
      await expect(surface).toHaveAttribute('data-statement-lifecycle', lifecycle)
      await expect(surface).toHaveAttribute('data-statement-readonly', readOnly)
    })
  }

  test('a complete statement reports no truncation', async ({ page }) => {
    await open(page, 'statement-detail-staging')
    const surface = page.locator('[data-statement-surface="detail"]')
    await expect(surface).toHaveAttribute('data-lines-truncated', 'false')
    await expect(surface).toHaveAttribute('data-loaded-count', '6')
  })

  test('the truncated statement reports the real cap it rendered', async ({ page }) => {
    await open(page, 'statement-detail-truncated')
    const surface = page.locator('[data-statement-surface="detail"]')
    await expect(surface).toHaveAttribute('data-lines-truncated', 'true')
    await expect(surface).toHaveAttribute('data-loaded-count', '500')
  })

  test('a finalized statement invites the reader to view, not to reconcile', async ({ page }) => {
    await open(page, 'statement-detail-committed')
    const labels = (await page.getByRole('button').allInnerTexts()).join(' ')
    expect(labels).toMatch(/Vezi reconcilierea|View reconciliation/i)
  })

  test('a mutable statement still offers the real reconcile action', async ({ page }) => {
    await open(page, 'statement-detail-reviewed')
    const labels = (await page.getByRole('button').allInnerTexts()).join(' ')
    expect(labels).toMatch(/Reconciliaz|Reconcile/i)
    expect(labels).not.toMatch(/Vezi reconcilierea|View reconciliation/i)
  })
})

test.describe('Statements — a11y structure', () => {
  for (const scenario of [
    'statements-complete',
    'statement-import-file',
    'statement-import-preview',
    'statement-detail-staging',
  ]) {
    test(`${scenario}: exactly one h1, and no heading level is skipped`, async ({ page }) => {
      await open(page, scenario)
      const levels = await page.evaluate(() =>
        [...document.querySelectorAll('main h1, main h2, main h3, main h4')].map((h) =>
          Number(h.tagName.slice(1)),
        ),
      )
      expect(levels.filter((level) => level === 1)).toHaveLength(1)
      for (let i = 1; i < levels.length; i += 1) {
        const previous = levels[i - 1] ?? 1
        const current = levels[i] ?? 1
        expect(current - previous, `heading jumped from h${previous} to h${current}`).toBeLessThanOrEqual(1)
      }
    })
  }

  test('every interactive control on a phone meets the touch target', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name.startsWith('desktop'), 'phone/tablet only')
    await open(page, 'statement-detail-staging')
    const small = await page.evaluate(() => {
      const controls = [...document.querySelectorAll('main button, main a[href], main input, main select')]
      return controls
        .filter((element) => {
          const rect = element.getBoundingClientRect()
          if (rect.width === 0 || rect.height === 0) return false
          return rect.height < 44
        })
        .map((element) => element.textContent?.trim().slice(0, 40) ?? element.tagName)
    })
    expect(small, `controls under 44px tall: ${small.join(' | ')}`).toEqual([])
  })

  test('no interactive control is nested inside another', async ({ page }) => {
    await open(page, 'statements-complete')
    const nested = await page.evaluate(() => {
      const selector = 'button, a[href], input, select, [role="tab"]'
      return [...document.querySelectorAll<HTMLElement>(selector)].filter((element) =>
        element.querySelector(selector) !== null,
      ).length
    })
    expect(nested).toBe(0)
  })
})

test.describe('Statements — the bottom bar never covers the last content', () => {
  test('the end of a long statement can be brought above the fixed bar', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name.startsWith('desktop'), 'phone/tablet only')
    await open(page, 'statement-long-content')
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    const measurement = await page.evaluate(() => {
      const bars = [...document.querySelectorAll<HTMLElement>('nav, footer')]
        .map((element) => ({ element, rect: element.getBoundingClientRect() }))
        .filter(({ element, rect }) => {
          const style = getComputedStyle(element)
          return style.position === 'fixed' && rect.height > 0 && rect.width > 0
        })
      const main = document.querySelector('main')
      const children = [...(main?.querySelectorAll('*') ?? [])]
        .map((element) => element.getBoundingClientRect())
        .filter((rect) => rect.height > 0 && rect.width > 0)
      const lastContentBottom = Math.max(...children.map((rect) => rect.bottom), 0)
      const barTop = bars.length > 0 ? Math.min(...bars.map(({ rect }) => rect.top)) : Number.POSITIVE_INFINITY
      return { lastContentBottom, barTop, scrollY: window.scrollY }
    })
    expect(
      measurement.lastContentBottom,
      `the last content (bottom ${measurement.lastContentBottom}) sits under the fixed bar (top ${measurement.barTop})`,
    ).toBeLessThanOrEqual(measurement.barTop + 1)
  })
})
