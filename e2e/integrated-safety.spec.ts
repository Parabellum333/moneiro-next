import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { installNetworkGuard } from './netGuard'

/**
 * Gate 76 — cross-feature synthetic integration journeys.
 *
 * Synthetic data only (dev harness + preset localStorage, no real user,
 * no provider, no payment, no remote). Three journeys cross the track's
 * surfaces in one session each: localized AI, multi-surface navigation,
 * and offline-with-consent — every one network-guarded local-only.
 */

const RAW_KEY = /\b(common|navigation|auth|ai|tax|accessibility):[a-zA-Z]/

async function openAi(page: Page, query = 'lang=en') {
  const guard = await installNetworkGuard(page)
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.goto(`/dev/ai?${query}`)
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

test.describe('Gate 76 integrated safety journeys', () => {
  test('localized AI renders real Romanian copy with no raw keys', async ({ page }) => {
    const { guard, errors } = await openAi(page, 'lang=ro')
    await expect(page.locator('[data-ai-state="ready"]')).toBeVisible()
    const body = (await page.locator('body').innerText()).trim()
    expect(body.length).toBeGreaterThan(0)
    expect(body, 'raw namespaced key leaked in RO').not.toMatch(RAW_KEY)
    expectLocalOnly(guard, errors)
  })

  test('one session crosses sign-in and AI with no errors', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'cross-surface journey runs once')
    const guard = await installNetworkGuard(page)
    const errors: string[] = []
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })
    await page.addInitScript(() => {
      localStorage.setItem('moneiro.language', 'en')
    })
    await page.goto('/auth/sign-in')
    await expect(page.getByRole('heading').first()).toBeVisible()
    await page.goto('/dev/ai?lang=en')
    await expect(page.locator('[data-ai-state="ready"]')).toBeVisible()
    await page.getByRole('button', { name: 'What is overdue?' }).click()
    await expect(page.getByText('Electricity')).toBeVisible()
    expectLocalOnly(guard, errors)
  })

  test('offline AI with preset consent renders the offline copy locally', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'offline journey runs once')
    await page.addInitScript(() => {
      localStorage.setItem('moneiro.ai-consent.v1.insights', 'granted')
      localStorage.setItem('moneiro.tax-organizer-consent.v1', 'granted')
    })
    const { guard, errors } = await openAi(page, 'lang=en&scenario=offline')
    await expect(page.locator('[data-ai-state="offline"]')).toBeVisible()
    const body = (await page.locator('body').innerText()).trim()
    expect(body).not.toMatch(RAW_KEY)
    expectLocalOnly(guard, errors)
  })
})
