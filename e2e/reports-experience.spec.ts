import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { installNetworkGuard } from './netGuard'

async function openReports(page: Page, query = 'mode=advanced&lang=en') {
  const guard = await installNetworkGuard(page)
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.goto(`/dev/reports?${query}`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  return { guard, errors }
}

function expectLocalOnly(guard: Awaited<ReturnType<typeof installNetworkGuard>>, errors: string[]) {
  expect(guard.violations).toEqual([])
  expect(guard.successfulExternalRequests).toEqual([])
  expect(errors).toEqual([])
}

test.describe('Gate 28 Reports experience', () => {
  test('ready report has no horizontal overflow at every required viewport', async ({ page }, testInfo) => {
    const { guard, errors } = await openReports(page)
    await expect(page.locator('[data-reports-state="ready"]')).toBeVisible()
    expect(await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    ), `horizontal overflow on ${testInfo.project.name}`).toBe(false)
    const apply = page.getByRole('button', { name: 'Apply filters' })
    expect((await apply.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
    expectLocalOnly(guard, errors)
  })

  test('Simple keeps the same exact overview and hides only advanced controls', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'behavior runs once')
    const { guard, errors } = await openReports(page, 'mode=simple&lang=en')
    await expect(page.getByText('18,400 RON')).toBeVisible()
    await expect(page.getByText('2,400 EUR')).toBeVisible()
    await expect(page.getByText('Advanced filters')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Export spreadsheet' })).toHaveCount(0)
    expectLocalOnly(guard, errors)
  })

  test('Advanced applies currency and pending-status filters without mixing currencies', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'behavior runs once')
    const { guard, errors } = await openReports(page)
    await page.getByLabel('RON', { exact: true }).check()
    await page.getByLabel('Transaction status').selectOption('pending')
    await page.getByRole('button', { name: 'Apply filters' }).click()
    await expect(page.locator('[data-report-currency="RON"]')).toContainText('315.5 RON')
    await expect(page.locator('[data-report-currency="EUR"]')).toHaveCount(0)
    await expect(page.locator('[data-report-net-worth="RON"]')).toContainText('39,931.68 RON')
    await expect(page.locator('[data-report-net-worth="EUR"]')).toHaveCount(0)
    expectLocalOnly(guard, errors)
  })

  test('comparison uses the equal-length prior period and explicit prior values', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'behavior runs once')
    const { guard, errors } = await openReports(page)
    await page.getByLabel('Compare with the previous period').check()
    await expect(page.getByText(/Jun 26, 2026/)).toBeVisible()
    await expect(page.getByText('17,800 RON')).toBeVisible()
    await expect(page.getByText('2,350 EUR')).toBeVisible()
    expectLocalOnly(guard, errors)
  })

  test('viewer has all report values but no spreadsheet action', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'behavior runs once')
    const { guard, errors } = await openReports(page, 'mode=advanced&lang=en&scenario=viewer')
    await expect(page.getByText('18,400 RON')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Export spreadsheet' })).toHaveCount(0)
    await expect(page.getByText('Spreadsheet export is available to the household owner.')).toBeVisible()
    expectLocalOnly(guard, errors)
  })

  test('expanded pseudo-RTL keeps controls and exact amounts inside the viewport', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone-390', 'pseudo-RTL layout runs once on mobile')
    const { guard, errors } = await openReports(page, 'mode=advanced&lang=qpr&compare=true')
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    await expect(page.getByText(/18,400/)).toBeVisible()
    expect(await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )).toBe(false)
    expectLocalOnly(guard, errors)
  })

  test('owner explicitly downloads a real local XLSX package', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'download runs once')
    const { guard, errors } = await openReports(page)
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export spreadsheet' }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toBe('moneiro-reports_2026-07-26_2026-08-24.xlsx')
    const stream = await download.createReadStream()
    const chunks: Buffer[] = []
    for await (const chunk of stream) chunks.push(Buffer.from(chunk))
    const body = Buffer.concat(chunks)
    expect(body.subarray(0, 2).toString()).toBe('PK')
    expect(body.length).toBeGreaterThan(1_000)
    await expect(page.getByText('Spreadsheet downloaded.')).toBeVisible()
    expectLocalOnly(guard, errors)
  })

  for (const scenario of ['loading', 'error', 'empty', 'partial'] as const) {
    test(`${scenario} is represented explicitly`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop-1440', 'state matrix runs once')
      const { guard, errors } = await openReports(page, `mode=advanced&lang=en&scenario=${scenario}`)
      if (scenario === 'loading') await expect(page.getByText('Loading reports')).toHaveCount(1)
      if (scenario === 'error') {
        await expect(page.getByText('Reports could not be loaded')).toBeVisible()
        await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
      }
      if (scenario === 'empty') await expect(page.getByText('No report activity in this period')).toBeVisible()
      if (scenario === 'partial') {
        await expect(page.getByText(/filter labels could not be loaded/)).toBeVisible()
        await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
      }
      expectLocalOnly(guard, errors)
    })
  }
})
