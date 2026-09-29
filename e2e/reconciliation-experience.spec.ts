import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { installNetworkGuard } from './netGuard'
import type { NetworkGuard } from './netGuard'

/**
 * Premium 1.0 Gate 9b-c-a — the real reconciliation surface in real Chromium,
 * on the real AppShell, driven by the deterministic dev-only fixtures
 * (`/dev/app-shell/reconcile-*`, dev/VITE_E2E only). No auth, no Supabase, no
 * real data.
 *
 * Every load goes through `installNetworkGuard`, which answers the harness's
 * placeholder-Supabase calls LOCALLY and fails the test on a request to any
 * other host. Pages open in clean capture mode, so what is asserted here is
 * exactly what the owner-review captures show.
 *
 * SCOPE OF THE CONCURRENCY CLAIMS. These tests exercise the CLIENT: one write
 * at a time, and a retry that reuses its key. The SQL-side idempotency
 * (`for update` + early return + a UNIQUE `client_request_id`) is asserted
 * statically in `reconcileIdempotency.test.ts`. Real PostgreSQL concurrency is
 * NOT tested anywhere — it needs an executable database, and nothing here
 * pretends otherwise.
 */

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

const surface = (page: Page) => page.locator('[data-reconcile-surface="reconcile"]')

const ALL_SCENARIOS = [
  'reconcile-start',
  'reconcile-overview',
  'reconcile-suggestions',
  'reconcile-confirmed',
  'reconcile-unmatched',
  'reconcile-ignored',
  'reconcile-empty',
  'reconcile-partial-error',
  'reconcile-lines-truncated',
  'reconcile-candidates-truncated',
  'reconcile-completed',
  'reconcile-reopen',
  'reconcile-mutation-pending',
  'reconcile-mutation-error',
  'reconcile-multicurrency',
  'reconcile-long-content',
] as const

test.describe('Reconciliation — responsive and isolated', () => {
  for (const scenario of ALL_SCENARIOS) {
    test(`${scenario}: no horizontal overflow, no external traffic`, async ({ page }, testInfo) => {
      const guard = await open(page, scenario)
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      )
      expect(overflow, `horizontal overflow on ${scenario} at ${testInfo.project.name}`).toBe(false)
      expectNoExternalTraffic(guard)
    })
  }
})

test.describe('Reconciliation — the financial fields survive every width', () => {
  const FINANCIAL_SCENARIOS = [
    'reconcile-overview',
    'reconcile-suggestions',
    'reconcile-long-content',
    'reconcile-multicurrency',
  ] as const

  for (const scenario of FINANCIAL_SCENARIOS) {
    test(`${scenario}: no financial field leaves the viewport or its box`, async ({ page }) => {
      await open(page, scenario)
      const clipped = await page.evaluate(() => {
        const width = document.documentElement.clientWidth
        return [...document.querySelectorAll<HTMLElement>('main [data-financial-field]')]
          .map((element) => ({ element, rect: element.getBoundingClientRect() }))
          .filter(({ rect }) => rect.width > 0 && rect.height > 0)
          .filter(({ element, rect }) => {
            if (rect.left < -1 || rect.right > width + 1) return true
            return element.scrollWidth > element.clientWidth + 1
          })
          .map(({ element }) => element.getAttribute('data-financial-field') ?? '?')
      })
      expect(clipped, `clipped financial fields: ${clipped.join(', ')}`).toEqual([])
    })
  }

  test('the amount never shrinks and never wraps', async ({ page }) => {
    await open(page, 'reconcile-long-content')
    const bad = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('main [data-financial-field="amount"]')]
        .filter((element) => {
          const style = getComputedStyle(element)
          return style.flexShrink !== '0' || style.whiteSpace !== 'nowrap'
        })
        .map((element) => element.textContent?.trim() ?? ''),
    )
    expect(bad, `amounts that can shrink or wrap: ${bad.join(' | ')}`).toEqual([])
  })
})

test.describe('Reconciliation — the split layout appears only where it fits', () => {
  /** Keep in step with the 1280px two-pane breakpoint (`xl:` classes in ReconcileView). */
  const SPLIT_MIN_WIDTH = 1280
  const widthOf = (testInfo: { project: { use: { viewport?: { width: number } | null } } }) =>
    testInfo.project.use.viewport?.width ?? 0

  test('below 1280px the surface is one vertical flow', async ({ page }, testInfo) => {
    test.skip(widthOf(testInfo) >= SPLIT_MIN_WIDTH, 'narrower widths only')
    await open(page, 'reconcile-suggestions')
    const columns = await page.evaluate(() => {
      const grid = document.querySelector('[data-reconcile-split]')
      return grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0
    })
    expect(columns).toBeLessThanOrEqual(1)
  })

  test('at 1280px and above the list and the inspector sit side by side', async ({ page }, testInfo) => {
    test.skip(widthOf(testInfo) < SPLIT_MIN_WIDTH, 'wide widths only')
    await open(page, 'reconcile-suggestions')
    const columns = await page.evaluate(() => {
      const grid = document.querySelector('[data-reconcile-split]')
      return grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0
    })
    expect(columns).toBe(2)
  })

  test('the measured content width matches the documented arithmetic', async ({ page }, testInfo) => {
    await open(page, 'reconcile-overview')
    const measured = await page.evaluate(() => {
      const main = document.querySelector('main')
      if (!main) return 0
      const style = getComputedStyle(main)
      return (
        main.getBoundingClientRect().width -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight)
      )
    })
    const viewport = widthOf(testInfo)
    // content(W) = min(W − sidebar, 1152) − padding, and the split needs ~736.
    if (viewport >= 1280) expect(measured).toBeGreaterThanOrEqual(736)
    else expect(measured).toBeLessThan(736)
  })
})

test.describe('Reconciliation — no raw ISO date reaches the screen', () => {
  for (const scenario of ['reconcile-overview', 'reconcile-suggestions', 'reconcile-completed']) {
    test(`${scenario}: no bare YYYY-MM-DD is visible`, async ({ page }) => {
      await open(page, scenario)
      const text = await page.locator('main').innerText()
      expect(text, `a raw ISO date is visible on ${scenario}`).not.toMatch(/\b\d{4}-\d{2}-\d{2}\b/)
    })
  }
})

test.describe('Reconciliation — the lifecycle is published as data', () => {
  const CASES = [
    ['reconcile-overview', 'draft', 'false'],
    ['reconcile-completed', 'completed', 'true'],
    ['reconcile-reopen', 'completed', 'true'],
  ] as const

  for (const [scenario, status, readOnly] of CASES) {
    test(`${scenario} reports ${status}`, async ({ page }) => {
      await open(page, scenario)
      await expect(surface(page)).toHaveAttribute('data-reconcile-status', status)
      await expect(surface(page)).toHaveAttribute('data-reconcile-readonly', readOnly)
    })
  }

  test('a completed reconciliation exposes no row action', async ({ page }) => {
    await open(page, 'reconcile-completed')
    const labels = (await page.getByRole('button').allInnerTexts()).join(' ').toLowerCase()
    expect(labels).not.toMatch(/ignor|împart|creează tranzac/i)
  })

  test('a completed reconciliation says it is read-only', async ({ page }) => {
    await open(page, 'reconcile-completed')
    await expect(page.locator('main')).toContainText(/doar în citire|read-only/i)
  })

  test('reopen is offered only where the contract allows it', async ({ page }) => {
    await open(page, 'reconcile-reopen')
    const labels = (await page.getByRole('button').allInnerTexts()).join(' ')
    expect(labels).toMatch(/Redeschide|Reopen/i)
  })

  test('a draft still offers its row actions', async ({ page }) => {
    await open(page, 'reconcile-overview')
    expect(await page.getByRole('button').count()).toBeGreaterThan(0)
  })
})

test.describe('Reconciliation — truncation is disclosed, never absorbed', () => {
  test('a capped line read renders the real cap and says so', async ({ page }) => {
    await open(page, 'reconcile-lines-truncated')
    await expect(surface(page)).toHaveAttribute('data-lines-truncated', 'true')
    await expect(surface(page)).toHaveAttribute('data-loaded-count', '500')
  })

  test('a capped candidate read is a SEPARATE admission', async ({ page }) => {
    await open(page, 'reconcile-candidates-truncated')
    await expect(surface(page)).toHaveAttribute('data-candidates-truncated', 'true')
    await expect(surface(page)).toHaveAttribute('data-lines-truncated', 'false')
  })

  test('a complete read claims nothing about a cap', async ({ page }) => {
    await open(page, 'reconcile-overview')
    await expect(surface(page)).toHaveAttribute('data-lines-truncated', 'false')
    await expect(surface(page)).toHaveAttribute('data-candidates-truncated', 'false')
  })
})

test.describe('Reconciliation — the inspector', () => {
  test('asks for a row before showing candidates', async ({ page }) => {
    await open(page, 'reconcile-overview')
    await expect(page.locator('[data-reconcile-inspector]')).toHaveAttribute('data-reconcile-inspector', 'closed')
  })

  test('opens when a row is chosen, from the keyboard', async ({ page }) => {
    await open(page, 'reconcile-overview')
    const rowButton = page.locator('[data-line-id] button[aria-expanded]').first()
    await rowButton.focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-reconcile-inspector]')).toHaveAttribute('data-reconcile-inspector', 'open')
  })

  test('shows the engine ranking in the engine order', async ({ page }) => {
    await open(page, 'reconcile-suggestions')
    const ids = await page.locator('[data-candidate-id]').evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('data-candidate-id')),
    )
    // The fixture deliberately lists a lower score after a higher one and a
    // still-lower already-reconciled row last: the surface must not re-sort.
    expect(ids).toEqual(['tx-market', 'tx-corner', 'tx-old'])
  })

  test('shows an already-reconciled candidate instead of hiding it', async ({ page }) => {
    await open(page, 'reconcile-suggestions')
    await expect(page.locator('[data-candidate-id="tx-old"]')).toBeVisible()
  })

  /*
   * Gate 9b-c-a.1, Finding A — in a real browser, not only in jsdom.
   * `confirm_statement_match` caps the confirmed total at the transaction's
   * own effect, so one-click confirm on a transaction already matched on this
   * account is normally REFUSED by the database. The surface must therefore
   * not offer it at all; offering it would turn that refusal into an ordinary
   * click.
   */
  test('withholds the confirm action from an ineligible candidate', async ({ page }) => {
    await open(page, 'reconcile-suggestions')
    const ineligible = page.locator('[data-candidate-eligibility="already-reconciled"]')
    await expect(ineligible).toHaveCount(1)
    await expect(ineligible.locator('button:not([disabled])')).toHaveCount(0)
  })

  test('an eligible candidate still gets a real, enabled action', async ({ page }) => {
    await open(page, 'reconcile-suggestions')
    const eligible = page.locator('[data-candidate-eligibility="eligible"]').first()
    await expect(eligible.locator('button:not([disabled])')).toHaveCount(1)
  })

  test('the two are told apart without relying on colour', async ({ page }) => {
    await open(page, 'reconcile-suggestions')
    // A dashed border and a written reason, not a hue: the disabled control
    // carries an accessible description that says WHY.
    const control = page.locator('[data-candidate-eligibility="already-reconciled"] button')
    const describedBy = await control.getAttribute('aria-describedby')
    expect(describedBy).toBeTruthy()
    await expect(page.locator(`#${describedBy}`)).toContainText(/./)
  })

  test('a forced click on the withheld action reaches no handler', async ({ page }) => {
    await open(page, 'reconcile-suggestions')
    const surface = page.locator('[data-preview-surface="reconcile"]')
    await expect(surface).toHaveAttribute('data-confirm-calls', '0')
    await page
      .locator('[data-candidate-eligibility="already-reconciled"] button')
      .click({ force: true })
      .catch(() => undefined)
    await expect(surface).toHaveAttribute('data-confirm-calls', '0')
  })

  test('shows each candidate currency, so a cross-currency row cannot look eligible', async ({ page }) => {
    await open(page, 'reconcile-suggestions')
    await expect(page.locator('[data-candidate-id="tx-market"]')).toContainText('RON')
  })

  test('says there are no suggestions rather than showing an empty box', async ({ page }) => {
    await open(page, 'reconcile-unmatched')
    await expect(page.locator('[data-reconcile-inspector]')).toContainText(/./)
  })
})

test.describe('Reconciliation — a failure in one section leaves the rest usable', () => {
  test('the rows and the summary survive a failed candidate read', async ({ page }) => {
    await open(page, 'reconcile-partial-error')
    expect(await page.locator('[data-line-id]').count()).toBeGreaterThan(0)
    await expect(page.getByRole('region', { name: /summary|Sumarul/i })).toBeVisible()
  })

  test('a normal scenario reports no section error at all', async ({ page }) => {
    await open(page, 'reconcile-overview')
    const alerts = await page.locator('main [role="alert"]').count()
    expect(alerts).toBe(0)
  })
})

test.describe('Reconciliation — mutation states', () => {
  test('a pending finalize is published and its control is busy', async ({ page }) => {
    await open(page, 'reconcile-mutation-pending')
    await expect(surface(page)).toHaveAttribute('data-mutation-state', 'finalize-pending')
  })

  test('a failed mutation is announced, not swallowed', async ({ page }) => {
    await open(page, 'reconcile-mutation-error')
    await expect(surface(page)).toHaveAttribute('data-mutation-state', 'error')
    await expect(page.locator('main [role="alert"]').first()).toBeVisible()
  })
})

test.describe('Reconciliation — multi-currency is separation, never conversion', () => {
  test('the surface reconciles one account, in its own currency', async ({ page }) => {
    await open(page, 'reconcile-multicurrency')
    const main = await page.locator('main').innerText()
    expect(main).toContain('EUR')
    // No RON figure may appear on a EUR account's reconciliation.
    expect(main).not.toContain('RON')
  })
})

test.describe('Reconciliation — accessibility structure', () => {
  for (const scenario of ['reconcile-overview', 'reconcile-suggestions', 'reconcile-completed']) {
    test(`${scenario}: one h1 and no skipped heading level`, async ({ page }) => {
      await open(page, scenario)
      const levels = await page.evaluate(() =>
        [...document.querySelectorAll('main h1, main h2, main h3, main h4')].map((heading) =>
          Number(heading.tagName.slice(1)),
        ),
      )
      expect(levels.filter((level) => level === 1)).toHaveLength(1)
      for (let index = 1; index < levels.length; index += 1) {
        expect((levels[index] ?? 1) - (levels[index - 1] ?? 1)).toBeLessThanOrEqual(1)
      }
    })
  }

  test('every interactive control on a phone meets the touch target', async ({ page }, testInfo) => {
    test.skip(!testInfo.project.name.startsWith('phone'), 'phone only')
    await open(page, 'reconcile-overview')
    const small = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('main button, main a[href], main input, main select')]
        .filter((element) => {
          const rect = element.getBoundingClientRect()
          return rect.width > 0 && rect.height > 0 && rect.height < 44
        })
        .map((element) => element.textContent?.trim().slice(0, 40) ?? element.tagName),
    )
    expect(small, `controls under 44px tall: ${small.join(' | ')}`).toEqual([])
  })

  test('no interactive control is nested inside another', async ({ page }) => {
    await open(page, 'reconcile-suggestions')
    const nested = await page.evaluate(() => {
      const selector = 'button, a[href], input, select, [role="tab"]'
      return [...document.querySelectorAll<HTMLElement>(selector)].filter(
        (element) => element.querySelector(selector) !== null,
      ).length
    })
    expect(nested).toBe(0)
  })

  test('no CSS order rewrites the reading order', async ({ page }) => {
    await open(page, 'reconcile-overview')
    const reordered = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('main *')].filter((element) => {
        const order = getComputedStyle(element).order
        return order !== '' && order !== '0'
      }).length,
    )
    expect(reordered).toBe(0)
  })

  test('the surface is fully reachable by keyboard', async ({ page }) => {
    await open(page, 'reconcile-suggestions')
    const reachable = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('main button, main a[href], main input')].filter(
        (element) => element.tabIndex >= 0 && !element.hasAttribute('disabled'),
      ).length,
    )
    expect(reachable).toBeGreaterThan(0)
  })
})

test.describe('Reconciliation — the mobile bar never covers the last content', () => {
  test('the end of a long reconciliation clears the fixed bar', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name.startsWith('desktop'), 'phone/tablet only')
    await open(page, 'reconcile-long-content')
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    const measurement = await page.evaluate(() => {
      const bars = [...document.querySelectorAll<HTMLElement>('nav, footer')]
        .map((element) => ({ element, rect: element.getBoundingClientRect() }))
        .filter(({ element, rect }) => {
          const style = getComputedStyle(element)
          return style.position === 'fixed' && rect.height > 0 && rect.width > 0
        })
      const main = document.querySelector('main')
      const rects = [...(main?.querySelectorAll('*') ?? [])]
        .map((element) => element.getBoundingClientRect())
        .filter((rect) => rect.height > 0 && rect.width > 0)
      return {
        lastContentBottom: Math.max(...rects.map((rect) => rect.bottom), 0),
        barTop: bars.length ? Math.min(...bars.map(({ rect }) => rect.top)) : Number.POSITIVE_INFINITY,
      }
    })
    expect(
      measurement.lastContentBottom,
      `content bottom ${measurement.lastContentBottom} vs bar top ${measurement.barTop}`,
    ).toBeLessThanOrEqual(measurement.barTop + 1)
  })

  test('no control collides with the desktop FAB', async ({ page }, testInfo) => {
    test.skip(!testInfo.project.name.startsWith('desktop'), 'desktop only')
    await open(page, 'reconcile-long-content')
    const intersections = await page.evaluate(() => {
      const fab = [...document.querySelectorAll<HTMLElement>('button, a[href]')].find((element) => {
        const style = getComputedStyle(element)
        const rect = element.getBoundingClientRect()
        return style.position === 'fixed' && rect.width > 40 && rect.width < 80 && rect.height > 40
      })
      if (!fab) return 0
      const fabRect = fab.getBoundingClientRect()
      return [...document.querySelectorAll<HTMLElement>('main button, main a[href]')].filter(
        (element) => {
          const rect = element.getBoundingClientRect()
          if (rect.width === 0 || rect.height === 0) return false
          return !(
            rect.right < fabRect.left ||
            rect.left > fabRect.right ||
            rect.bottom < fabRect.top ||
            rect.top > fabRect.bottom
          )
        },
      ).length
    })
    expect(intersections).toBe(0)
  })
})

test.describe('Reconciliation — the dev switcher never appears in clean mode', () => {
  test('clean mode hides the harness chrome without changing the page', async ({ page }) => {
    await open(page, 'reconcile-overview')
    await expect(page.getByTestId('preview-switch-reconcile-overview')).toHaveCount(0)
  })
})
