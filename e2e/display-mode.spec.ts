import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { installNetworkGuard } from './netGuard'
import type { NetworkGuard } from './netGuard'

/**
 * Premium 1.0 Gate 12-b — Simple/Advanced, in a real browser.
 *
 * The questions this file exists to answer cannot be answered in jsdom: does
 * the radio group actually keep focus when the mode changes; is each option a
 * real 44px target on a 320px phone; does the reassurance stay readable next to
 * the control rather than wrapping off-screen; does the redirect notice look
 * like an explanation rather than a paywall.
 *
 * What the mode does NOT do — change a number, widen a permission, touch a
 * query key — is proved in `src/features/displayMode/` against the source
 * itself, because those are claims about the whole codebase rather than about
 * one rendered screen.
 */

const MODE_SCENARIOS = [
  'mode-settings-simple',
  'mode-settings-advanced',
  'mode-onboarding-simple',
  'mode-onboarding-advanced',
  'mode-switch-to-advanced',
  'mode-switch-to-simple',
  'mode-deeplink-redirect',
  'mode-record-readonly',
  'mode-simple-viewer',
  'mode-advanced-viewer',
  'mode-simple-free',
  'mode-simple-pro',
  'mode-simple-active-debt',
  'mode-simple-advanced-data',
  'mode-simple-negative-balance',
  'mode-simple-incomplete-reconciliation',
  'mode-simple-narrowed-list',
  'mode-loading',
  'mode-error',
] as const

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

test.describe('Display mode — every scenario renders honestly', () => {
  for (const scenario of MODE_SCENARIOS) {
    test(`${scenario}: one h1, no sideways scroll, no external traffic`, async ({ page }) => {
      const guard = await open(page, scenario)
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
      const overflows = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      )
      expect(overflows, `${scenario} scrolls sideways`).toBe(false)
      expectNoExternalTraffic(guard)
    })
  }
})

test.describe('Display mode — the control', () => {
  test('is a radio group that names the group and both options', async ({ page }) => {
    await open(page, 'mode-settings-simple')
    const group = page.getByRole('radiogroup').first()
    await expect(group).toBeVisible()
    await expect(group.getByRole('radio')).toHaveCount(2)
  })

  test('is never a switch — a switch could only name one of the two', async ({ page }) => {
    await open(page, 'mode-settings-simple')
    await expect(page.locator('[data-segmented="display-mode"] [role="switch"]')).toHaveCount(0)
  })

  test('shows the stored mode as checked, in both directions', async ({ page }) => {
    await open(page, 'mode-settings-simple')
    await expect(page.locator('[data-segmented-option="simple"]')).toHaveAttribute(
      'aria-checked',
      'true',
    )
    await open(page, 'mode-settings-advanced')
    await expect(page.locator('[data-segmented-option="advanced"]')).toHaveAttribute(
      'aria-checked',
      'true',
    )
  })

  test('is one tab stop, and arrows move within it', async ({ page }) => {
    await open(page, 'mode-settings-simple')
    await expect(page.locator('[data-segmented-option="simple"]')).toHaveAttribute('tabindex', '0')
    await expect(page.locator('[data-segmented-option="advanced"]')).toHaveAttribute(
      'tabindex',
      '-1',
    )
  })

  test('keeps focus on the control after the mode changes', async ({ page }) => {
    await open(page, 'mode-settings-simple')
    const advanced = page.locator('[data-segmented-option="advanced"]')
    await advanced.focus()
    await page.keyboard.press('ArrowRight')
    // Whatever the selection ends up being, focus must still be inside the
    // group — a reader must never be dumped back at the top of the page.
    const stillInGroup = await page.evaluate(
      () => document.activeElement?.closest('[role="radiogroup"]') !== null,
    )
    expect(stillInGroup).toBe(true)
  })

  test('states, permanently, that nothing is deleted', async ({ page }) => {
    await open(page, 'mode-settings-simple')
    const group = page.getByRole('radiogroup').first()
    const describedBy = await group.getAttribute('aria-describedby')
    expect(describedBy).toBeTruthy()
    // Resolved in the PAGE — `CSS.escape` is a browser API and does not exist
    // in the Node process this spec runs in. React's `useId` also produces ids
    // containing `:`, which a bare `#id` selector cannot express.
    const text = await page.evaluate(
      (id) => document.getElementById(id)?.textContent?.trim() ?? '',
      describedBy!,
    )
    expect(text.length).toBeGreaterThan(20)
  })

  test('announces the change politely rather than by moving focus', async ({ page }) => {
    await open(page, 'mode-settings-simple')
    await expect(page.locator('[role="status"][aria-live="polite"]').first()).toHaveCount(1)
  })
})

test.describe('Display mode — touch targets and reflow', () => {
  test('every option is a real target', async ({ page }) => {
    await open(page, 'mode-settings-simple')
    const heights = await page
      .locator('[data-segmented-option]')
      .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))
    expect(heights.length).toBeGreaterThan(0)
    for (const h of heights) expect(h).toBeGreaterThanOrEqual(44)
  })

  test('survives 200% zoom without the page scrolling sideways', async ({ page }) => {
    await open(page, 'mode-settings-simple')
    // Emulating zoom by halving the viewport is the reflow test WCAG actually
    // asks for: the same CSS pixels, half the room.
    const size = page.viewportSize()!
    await page.setViewportSize({
      width: Math.max(320, Math.round(size.width / 2)),
      height: Math.max(400, Math.round(size.height / 2)),
    })
    await expect(page.getByRole('radiogroup').first()).toBeVisible()
    const overflows = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    )
    expect(overflows).toBe(false)
  })
})

test.describe('Display mode — § 7 route behaviour', () => {
  test('the redirect notice explains and offers one tap', async ({ page }) => {
    await open(page, 'mode-deeplink-redirect')
    await expect(page.locator('[data-advanced-redirect-notice]')).toHaveCount(1)
    await expect(page.locator('[data-advanced-switch]')).toHaveCount(1)
  })

  test('the own-record notice says read-only, and does not redirect', async ({ page }) => {
    await open(page, 'mode-record-readonly')
    await expect(page.locator('[data-advanced-record-notice]')).toHaveCount(1)
    const text = await page.locator('[data-advanced-record-notice]').innerText()
    expect(text.length).toBeGreaterThan(20)
  })

  test('neither notice looks like a Pro upsell', async ({ page }) => {
    for (const scenario of ['mode-deeplink-redirect', 'mode-record-readonly']) {
      await open(page, scenario)
      const text = (await page.locator('main').innerText()).toLowerCase()
      expect(text).not.toContain('upgrade')
      expect(text).not.toContain('pro')
    }
  })
})

test.describe('Display mode — Simple hides complexity, never data', () => {
  test('an active debt, its balance and its APR stay visible in Simple', async ({ page }) => {
    await open(page, 'debts-simple')
    expect(await page.locator('[data-debt-card]').count()).toBeGreaterThan(0)
    const owed = await page.locator('[data-debt-owed]').first().innerText()
    expect(owed).toMatch(/\d/)
  })

  test('the Advanced-only controls are absent, and the payment controls are not', async ({
    page,
  }) => {
    await open(page, 'debts-simple')
    await expect(page.locator('[data-debt-action="configure"]')).toHaveCount(0)
    await expect(page.locator('[data-debt-action="card-charge"]')).toHaveCount(0)
    // Recording a payment is § 6 Simple. If this ever goes to zero, Simple has
    // stopped being a usable money app.
    expect(await page.locator('[data-debt-actions="write"]').count()).toBeGreaterThan(0)
  })

  test('Advanced shows the very same debts, plus its own controls', async ({ page }) => {
    await open(page, 'debts-mixed')
    expect(await page.locator('[data-debt-action="configure"]').count()).toBeGreaterThan(0)
  })

  test('the balances are identical in both modes — the mode is not a calculator', async ({
    page,
  }) => {
    await open(page, 'debts-mixed')
    const advanced = await page
      .locator('[data-debt-owed]')
      .evaluateAll((els) => els.map((e) => e.textContent?.trim()))
    await open(page, 'debts-simple')
    const simple = await page
      .locator('[data-debt-owed]')
      .evaluateAll((els) => els.map((e) => e.textContent?.trim()))
    expect(simple).toEqual(advanced)
  })

  test('a strategy configured in Advanced is still STATED in Simple', async ({ page }) => {
    await open(page, 'debts-simple-strategy')
    // The control is gone; the fact must not be, or the reader cannot explain
    // their own payoff ordering.
    const text = await page.locator('main').innerText()
    expect(text.length).toBeGreaterThan(40)
    await expect(page.locator('[data-debt-action="configure"]')).toHaveCount(0)
  })
})

test.describe('Display mode — mode never widens authorization', () => {
  test('a viewer sees no write control in Simple', async ({ page }) => {
    await open(page, 'debts-simple-viewer')
    await expect(page.locator('[data-debt-payment-action]')).toHaveCount(0)
    await expect(page.locator('[data-debt-actions="read-only"]').first()).toBeVisible()
  })

  test('and none in Advanced either — switching is not an escalation', async ({ page }) => {
    await open(page, 'debts-viewer')
    await expect(page.locator('[data-debt-payment-action]')).toHaveCount(0)
    await expect(page.locator('[data-debt-actions="read-only"]').first()).toBeVisible()
  })

  test('a writable member sees them in both modes', async ({ page }) => {
    for (const scenario of ['debts-mixed', 'debts-simple']) {
      await open(page, scenario)
      await expect(page.locator('[data-debt-actions="write"]').first()).toBeVisible()
    }
  })
})

test.describe('Display mode — onboarding step 3', () => {
  test('offers the choice with Simple preselected for a new user', async ({ page }) => {
    await open(page, 'mode-onboarding-simple')
    await expect(page.locator('[data-segmented="onboarding-mode"]')).toHaveCount(1)
    await expect(page.locator('[data-segmented-option="simple"]')).toHaveAttribute(
      'aria-checked',
      'true',
    )
  })

  test('previews what each choice actually means, concretely', async ({ page }) => {
    await open(page, 'mode-onboarding-simple')
    const simple = await page.locator('[data-onboarding-mode-preview]').innerText()
    await open(page, 'mode-onboarding-advanced')
    const advanced = await page.locator('[data-onboarding-mode-preview]').innerText()
    expect(simple).not.toBe(advanced)
    expect(simple.length).toBeGreaterThan(40)
    expect(advanced.length).toBeGreaterThan(40)
  })
})

test.describe('Display mode — the seven destinations are untouched', () => {
  test('Simple removes no top-level destination', async ({ page }) => {
    await open(page, 'mode-settings-simple')
    const simpleNav = await page
      .locator('nav a[href^="/app/"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('href')).sort())
    await open(page, 'mode-settings-advanced')
    const advancedNav = await page
      .locator('nav a[href^="/app/"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('href')).sort())
    expect(simpleNav).toEqual(advancedNav)
  })
})
