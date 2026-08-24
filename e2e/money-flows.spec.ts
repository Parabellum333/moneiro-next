import { test, expect } from '@playwright/test'
import { installNetworkGuard } from './netGuard'

/**
 * Premium 1.0 Gate 9a.1 — the flows the V1 preview could not demonstrate:
 * the linear mobile account flow (Finding A), the real account-detail route
 * (Finding B), a single Add mechanism on a phone (Finding D), and the
 * create/edit form's own scrolling and focus behaviour (Finding E).
 *
 * All of it against the deterministic dev fixtures in clean capture mode,
 * with the network guard installed on every page.
 */

/**
 * Gate 9a.1, Finding A — below the master-detail breakpoint an account row is
 * one link to the real detail route, with no selection that leads nowhere.
 */
test.describe('Money — the linear account flow below xl', () => {
  for (const width of [390, 768]) {
    test(`${width}px: a row is a single link to /app/money/:accountId`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 })
      await installNetworkGuard(page)
      await page.goto('/dev/app-shell/money-accounts-complete?capture=clean')

      const row = page.locator('[data-testid^="account-row-"]').first()
      await expect(row).toHaveAttribute('href', /^\/app\/money\/[^/]+$/)
      await expect(page.locator('[data-testid^="account-open-"]')).toHaveCount(0)
      await expect(page.locator('[aria-current="true"]')).toHaveCount(0)
      await expect(page.getByTestId('account-preview')).toHaveCount(0)
    })
  }

  test('1440px keeps the master-detail: a select control plus a separate link', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await installNetworkGuard(page)
    await page.goto('/dev/app-shell/money-accounts-complete?capture=clean')

    await expect(page.getByTestId('account-preview')).toBeVisible()
    await expect(
      page.locator('[data-testid^="account-open-"]').first(),
    ).toBeVisible()
    await expect(page.locator('[aria-current="true"]')).toHaveCount(1)
  })
})

/**
 * Gate 9a.1, Finding B — the account-detail preview really is the route's own
 * view, not the accounts list at a scroll offset.
 */
test.describe('Money — the real account detail route', () => {
  test('renders the detail page itself, with no tabs and no master list', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await installNetworkGuard(page)
    await page.goto('/dev/app-shell/money-account-detail?capture=clean')

    await expect(
      page.locator('[data-route-under-test="/app/money/:accountId"]'),
    ).toHaveCount(1)
    await expect(page.getByRole('tablist')).toHaveCount(0)
    await expect(
      page.getByRole('list', { name: /Conturile tale|Your accounts/ }),
    ).toHaveCount(0)

    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(
      page.getByRole('link', { name: /Înapoi la conturi|Back to accounts/ }),
    ).toHaveAttribute('href', '/app/money?tab=accounts')
  })

  test('keeps archive separate from edit on an active account', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await installNetworkGuard(page)
    await page.goto('/dev/app-shell/money-account-detail?capture=clean')

    // RO labels: `common:edit` is "Modifică", `money:account.archive` is "Arhivează".
    await expect(page.getByRole('button', { name: /Modifică|Edit/ })).toBeVisible()
    await expect(
      page.getByRole('button', { name: /Arhivează|Archive/ }),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: /Restaurează|Restore/ }),
    ).toHaveCount(0)
  })

  for (const width of [320, 390, 768, 1440]) {
    test(`${width}px: an archived account is read-only except for restore`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 })
      await installNetworkGuard(page)
      await page.goto(
        '/dev/app-shell/money-account-detail-archived?capture=clean',
      )

      await expect(page.getByText(/Arhivat|Archived/, { exact: true })).toBeVisible()
      await expect(
        page.getByRole('button', { name: /Restaurează|Restore/ }),
      ).toBeVisible()
      await expect(page.getByRole('button', { name: /Modifică|Edit/ })).toHaveCount(0)
      await expect(
        page.getByRole('button', { name: /Arhivează|Archive/ }),
      ).toHaveCount(0)
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth >
            document.documentElement.clientWidth,
        ),
      ).toBe(false)
    })
  }
})

/**
 * Gate 9a.1, Finding D — exactly one Add mechanism is visible on a phone.
 */
test.describe('Money — a single Add mechanism on a phone', () => {
  for (const [name, scenario] of [
    ['accounts', 'money-accounts-complete'],
    ['transactions', 'money-transactions-complete'],
  ] as const) {
    test(`${name}: the page-level Add button is not visible, the bottom bar owns Add`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await installNetworkGuard(page)
      await page.goto(`/dev/app-shell/${scenario}?capture=clean`)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

      const pageLevelAdd = page.getByTestId(
        name === 'accounts' ? 'money-add-account' : 'money-add-transaction',
      )
      await expect(pageLevelAdd).toBeHidden()
      await expect(page.locator('nav').last().locator('button')).not.toHaveCount(0)
    })
  }

  test('desktop keeps the contextual page-level Add button alongside the FAB', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await installNetworkGuard(page)
    await page.goto('/dev/app-shell/money-transactions-complete?capture=clean')
    await expect(page.getByTestId('money-add-transaction')).toBeVisible()
  })

  test('the empty state keeps its contextual onboarding CTA on a phone', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await installNetworkGuard(page)
    await page.goto('/dev/app-shell/money-zero-accounts?capture=clean')
    await expect(
      page.getByRole('button', { name: /primul cont|first account/i }),
    ).toBeVisible()
  })
})

/**
 * Gate 9a.1, Finding E — the create/edit form must be fully usable inside its
 * own scroll container on a phone. The schema, payload and validation are
 * untouched; this is about reachability.
 */
test.describe('Money — the shared transaction form on a phone', () => {
  for (const [mode, scenario] of [
    ['create', 'money-transaction-create'],
    ['edit', 'money-transaction-edit'],
  ] as const) {
    test(`${mode}: the whole form is reachable inside the modal's own scroll area`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await installNetworkGuard(page)
      await page.goto(`/dev/app-shell/${scenario}?capture=clean`)

      const dialog = page.getByRole('dialog')
      await expect(dialog).toBeVisible()

      const title = dialog.getByRole('heading').first()
      await expect(title).toBeVisible()
      const titleClipped = await title.evaluate(
        (el) => el.scrollWidth > el.clientWidth + 1,
      )
      expect(titleClipped, 'the modal title is cut off').toBe(false)

      const fields = dialog.locator('input:not([type="hidden"]), select, textarea')
      const count = await fields.count()
      expect(count).toBeGreaterThan(0)

      await fields.first().scrollIntoViewIfNeeded()
      await expect(fields.first()).toBeVisible()
      await fields.nth(count - 1).scrollIntoViewIfNeeded()
      await expect(fields.nth(count - 1)).toBeVisible()

      await expect(dialog.locator('button').last()).toBeVisible()
      const overlap = await dialog.evaluate((el) => {
        const buttons = Array.from(el.querySelectorAll('button'))
        const footer = buttons[buttons.length - 1]
        if (!footer) return false
        const f = footer.getBoundingClientRect()
        return Array.from(el.querySelectorAll('input, select, textarea')).some(
          (field) => {
            const r = field.getBoundingClientRect()
            if (r.height === 0) return false
            return !(
              r.right <= f.left ||
              r.left >= f.right ||
              r.bottom <= f.top ||
              r.top >= f.bottom
            )
          },
        )
      })
      expect(overlap, 'a footer action overlaps a form field').toBe(false)
    })

    test(`${mode}: focus is trapped and the page behind does not scroll`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await installNetworkGuard(page)
      await page.goto(`/dev/app-shell/${scenario}?capture=clean`)

      const dialog = page.getByRole('dialog')
      await expect(dialog).toBeVisible()
      await expect(page.locator('body')).toHaveJSProperty(
        'style.overflow',
        'hidden',
      )

      const insideAtStart = await page.evaluate(
        () =>
          document
            .querySelector('[role="dialog"]')
            ?.contains(document.activeElement) ?? false,
      )
      expect(insideAtStart, 'focus did not move into the modal').toBe(true)

      for (let i = 0; i < 12; i++) await page.keyboard.press('Tab')
      const stillInside = await page.evaluate(
        () =>
          document
            .querySelector('[role="dialog"]')
            ?.contains(document.activeElement) ?? false,
      )
      expect(stillInside, 'focus escaped the modal while tabbing').toBe(true)
    })
  }

  test('the edit form arrives populated with the existing transaction', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await installNetworkGuard(page)
    await page.goto('/dev/app-shell/money-transaction-edit?capture=clean')

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    expect(await dialog.locator('input').first().inputValue()).not.toBe('')
  })
})
