import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { installNetworkGuard } from './netGuard'
import type { NetworkGuard } from './netGuard'

/**
 * Premium 1.0 Gate 9b-e-d-b.1 — the Emergency Fund panel, in a real browser.
 *
 * The V1 preview was rejected on two things a jsdom test had not been asked
 * about, both visible the moment a screenshot was taken:
 *
 *   F-9b-e-d-1 — the averaging window was printed as `2026-05-20 — 2026-08-19`.
 *                A storage format, not a date.
 *   F-9b-e-d-2 — the clean-mode captures carried the dev harness's own
 *                English explanations of each fixture ("187 cleared rows
 *                aggregated in the database — far past the old 100-row cap").
 *
 * Both are asserted here against the rendered page, in every scenario, so a
 * regression fails the suite rather than surviving into an owner review. The
 * companion jsdom coverage is in `EmergencyFundView.test.tsx` and
 * `AppShellPreviewHarness.test.tsx`.
 */

const SCENARIOS = [
  'emergency-healthy',
  'emergency-funded',
  'emergency-insufficient',
  'emergency-loading',
  'emergency-error',
  'emergency-stale-error',
  'emergency-pending',
  'emergency-unconverted',
  'emergency-currency-mismatch',
  'emergency-mismatch-complex',
  'emergency-zero-decimal',
  'emergency-large-amounts',
  'emergency-six-month-window',
  'emergency-twelve-months-cover',
  'emergency-readonly',
  'emergency-categories',
] as const

/** The exact shape that must never appear in visible text. */
const RAW_ISO = /\d{4}-\d{2}-\d{2}/

const PANEL = '[data-preview-surface="emergency-fund"]'

async function open(page: Page, scenario: string, clean = true): Promise<NetworkGuard> {
  const guard = await installNetworkGuard(page)
  await page.goto(`/dev/app-shell/${scenario}${clean ? '?capture=clean' : ''}`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.locator(PANEL)).toBeVisible()
  return guard
}

/** Everything a reader can actually see, with markup and hidden nodes gone. */
async function visibleText(page: Page): Promise<string> {
  return page.evaluate(() => document.querySelector('main')?.innerText ?? '')
}

function expectNoExternalTraffic(guard: NetworkGuard): void {
  expect(guard.violations, `blocked foreign hosts: ${guard.violations.join(', ')}`).toEqual([])
  expect(
    guard.successfulExternalRequests,
    `a request reached an external host: ${guard.successfulExternalRequests.join(', ')}`,
  ).toEqual([])
}

test.describe('Emergency fund — F-9b-e-d-1: no raw ISO date is ever shown', () => {
  for (const scenario of SCENARIOS) {
    test(`${scenario}: the visible text contains no YYYY-MM-DD`, async ({ page }) => {
      const guard = await open(page, scenario)
      const text = await visibleText(page)
      expect(text, `a raw ISO date is visible in ${scenario}`).not.toMatch(RAW_ISO)
      expectNoExternalTraffic(guard)
    })
  }

  test('the window is shown as real localized dates', async ({ page }) => {
    await open(page, 'emergency-healthy')
    const window = page.locator('[data-emergency-field="window"]')
    await expect(window).toBeVisible()
    const text = (await window.textContent()) ?? ''
    expect(text).not.toMatch(RAW_ISO)
    // The preview runs in ro-RO. Both ends are real month names, and the
    // separator between them is a dash rather than a second date shape.
    expect(text).toMatch(/\d{1,2}\s+\p{L}+\s+\d{4}/u)
    expect(text).toContain('2026')
  })

  test('the dev (non-clean) mode is held to the same rule', async ({ page }) => {
    // The default mode keeps the scenario explanations, but a raw ISO date is
    // wrong there too — it would mean the component, not the harness, is
    // printing it.
    await open(page, 'emergency-healthy', false)
    const panel = (await page.locator(PANEL).textContent()) ?? ''
    expect(panel).not.toMatch(RAW_ISO)
  })
})

test.describe('Emergency fund — F-9b-e-d-2: clean mode shows only the product', () => {
  for (const scenario of SCENARIOS) {
    test(`${scenario}: no dev scenario copy in clean mode`, async ({ page }) => {
      await open(page, scenario)
      // The harness marks its own explanation. In clean mode it must not be
      // in the DOM at all — not hidden, not clipped, absent.
      await expect(page.locator('[data-dev-note]')).toHaveCount(0)
      await expect(page.locator('[data-testid^="preview-switch-"]')).toHaveCount(0)
    })
  }

  test('the dev explanation IS present in the default mode', async ({ page }) => {
    // Proves the clean-mode assertion above is testing something real, rather
    // than passing because the marker never exists.
    await open(page, 'emergency-healthy', false)
    await expect(page.locator('[data-dev-note="emergency-scenario"]')).toHaveCount(1)
  })

  test('the product panel text is byte-identical between the two modes', async ({ page }) => {
    await open(page, 'emergency-currency-mismatch', false)
    const dev = await page.locator(PANEL).textContent()

    await open(page, 'emergency-currency-mismatch', true)
    const clean = await page.locator(PANEL).textContent()

    expect(clean).toBe(dev)
    expect(clean?.length ?? 0).toBeGreaterThan(0)
  })

  test('every real product message still renders in clean mode', async ({ page }) => {
    await open(page, 'emergency-mismatch-complex')
    // Nothing the product says was suppressed along with the dev copy.
    await expect(page.locator('[data-emergency-alert="currency-mismatch"]')).toHaveCount(1)
    await expect(page.locator('[data-emergency-alert="unconverted"]')).toHaveCount(1)
    await expect(page.locator('[data-emergency-field="monthly"]')).toHaveCount(1)
    await expect(page.locator('[data-emergency-field="pending"]')).toHaveCount(1)
  })
})

test.describe('Emergency fund — F-9b-e-d-3: months covered is readable', () => {
  test('shows at most two decimals, with the locale separator', async ({ page }) => {
    await open(page, 'emergency-healthy')
    const text = (await page.locator('[data-emergency-field="monthsCovered"]').textContent()) ?? ''
    // ro-RO: a comma, and never the scale-4 form.
    expect(text).toBe('2,14')
  })

  test('never prints the scale-4 value anywhere', async ({ page }) => {
    for (const scenario of SCENARIOS) {
      await open(page, scenario)
      const text = await visibleText(page)
      expect(text, scenario).not.toMatch(/\d+[.,]\d{4}(?!\d)/)
    }
  })
})

test.describe('Emergency fund — F-9b-e-d-4: the manual field names its currency', () => {
  test('the accessible name carries the base currency', async ({ page }) => {
    await open(page, 'emergency-healthy')
    const input = page.locator('[data-emergency-manual-currency]')
    await expect(input).toHaveAttribute('data-emergency-manual-currency', 'RON')
    const name = await input.evaluate((el) => {
      const id = el.getAttribute('id')
      const label = id ? document.querySelector(`label[for="${id}"]`) : null
      return label?.textContent ?? ''
    })
    expect(name).toContain('RON')
  })

  test('a legacy EUR goal in a RON household still asks for RON', async ({ page }) => {
    await open(page, 'emergency-currency-mismatch')
    const input = page.locator('[data-emergency-manual-currency]')
    await expect(input).toHaveAttribute('data-emergency-manual-currency', 'RON')
    const name = await input.evaluate((el) => {
      const id = el.getAttribute('id')
      const label = id ? document.querySelector(`label[for="${id}"]`) : null
      return label?.textContent ?? ''
    })
    expect(name).toContain('RON')
    expect(name).not.toContain('EUR')
    // And still no cross-currency arithmetic.
    await expect(page.locator('[data-emergency-field="deficit"]')).toHaveCount(0)
    await expect(page.locator('[data-emergency-field="monthsCovered"]')).toHaveCount(0)
  })

  test('a read-only member is offered no manual field at all', async ({ page }) => {
    await open(page, 'emergency-readonly')
    await expect(page.locator('[data-emergency-manual-currency]')).toHaveCount(0)
    await expect(page.locator('[data-emergency-action="manage-categories"]')).toHaveCount(0)
  })
})

test.describe('Emergency fund — layout', () => {
  for (const scenario of ['emergency-healthy', 'emergency-large-amounts', 'emergency-mismatch-complex'] as const) {
    test(`${scenario}: no horizontal overflow and no clipped figure`, async ({ page }) => {
      await open(page, scenario)
      const measured = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth
        const clipped = [...document.querySelectorAll('main [data-emergency-field]')]
          .map((el) => ({ el, r: el.getBoundingClientRect() }))
          .filter(({ r }) => r.width > 0 && r.height > 0)
          .filter(({ el, r }) => r.left < -1 || r.right > vw + 1 || el.scrollWidth > el.clientWidth + 1)
          .map(({ el }) => el.getAttribute('data-emergency-field') ?? '?')
        return {
          clipped,
          overflow: document.documentElement.scrollWidth > vw,
        }
      })
      expect(measured.clipped, `clipped: ${measured.clipped.join(', ')}`).toEqual([])
      expect(measured.overflow).toBe(false)
    })
  }
})
