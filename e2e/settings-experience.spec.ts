import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { installNetworkGuard } from './netGuard'

async function openSettings(page: Page, query = 'lang=en') {
  const guard = await installNetworkGuard(page)
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.goto(`/dev/settings?${query}`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  return { guard, errors }
}

function expectLocalOnly(
  guard: Awaited<ReturnType<typeof installNetworkGuard>>,
  errors: string[],
) {
  expect(guard.intercepted).toEqual([])
  expect(guard.violations).toEqual([])
  expect(guard.successfulExternalRequests).toEqual([])
  expect(errors).toEqual([])
}

test.describe('Gate 31 Settings and Help experience', () => {
  test('the seven locked groups remain usable without overflow at every required viewport', async ({
    page,
  }, testInfo) => {
    const { guard, errors } = await openSettings(page)
    await expect(page.locator('[data-settings-group]')).toHaveCount(7)
    await expect(page.getByRole('heading', { level: 2 })).toHaveCount(7)
    await expect(page.getByRole('link', { name: 'Open Help' })).toHaveAttribute(
      'href',
      '/app/help',
    )
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      ),
      `horizontal overflow on ${testInfo.project.name}`,
    ).toBe(false)
    for (const control of await page.getByRole('button').all()) {
      expect((await control.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
    }
    expectLocalOnly(guard, errors)
  })

  test('profile failure is explicit and retry reaches the real seven-group layout', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'state runs once')
    const { guard, errors } = await openSettings(
      page,
      'lang=en&scenario=profile-error',
    )
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(page.locator('[data-settings-group]')).toHaveCount(0)
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.locator('[data-settings-group]')).toHaveCount(7)
    expectLocalOnly(guard, errors)
  })

  test('support and legal destinations use only canonical local facts', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'links run once')
    const { guard, errors } = await openSettings(page)
    await expect(
      page.getByRole('link', { name: 'moneiro@moneiro.app' }),
    ).toHaveAttribute('href', 'mailto:moneiro@moneiro.app')
    await expect(page.getByRole('link', { name: 'Terms' })).toHaveAttribute(
      'href',
      '/terms',
    )
    await expect(page.getByRole('link', { name: 'Privacy' })).toHaveAttribute(
      'href',
      '/privacy',
    )
    await expect(page.getByRole('link', { name: 'Refund' })).toHaveAttribute(
      'href',
      '/refund',
    )
    expectLocalOnly(guard, errors)
  })

  test('Help exposes verified support and factual accessibility guidance', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'Help runs once')
    const guard = await installNetworkGuard(page)
    await page.goto('/dev/help?lang=en')
    await expect(page.getByRole('heading', { name: 'Support' })).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'moneiro@moneiro.app' }),
    ).toHaveAttribute('href', 'mailto:moneiro@moneiro.app')
    await expect(page.getByRole('heading', { name: 'Accessibility' })).toBeVisible()
    expect(guard.intercepted).toEqual([])
    expect(guard.violations).toEqual([])
    expect(guard.successfulExternalRequests).toEqual([])
  })

  test('expanded pseudo-RTL preserves the seven groups without clipping', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone-390', 'pseudo-RTL runs once')
    const { guard, errors } = await openSettings(page, 'lang=qpr')
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    await expect(page.locator('[data-settings-group]')).toHaveCount(7)
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      ),
    ).toBe(false)
    expectLocalOnly(guard, errors)
  })

  test('the ready settings experience has no automated accessibility violations', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'axe runs once')
    const { guard, errors } = await openSettings(page)
    const result = await new AxeBuilder({ page }).analyze()
    expect(result.violations).toEqual([])
    expectLocalOnly(guard, errors)
  })
})
