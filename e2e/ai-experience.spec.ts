import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { installNetworkGuard } from './netGuard'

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

test.describe('Gate 30 Moneiro AI experience', () => {
  test('ready experience is bounded, touch-safe and has no overflow at every required viewport', async ({
    page,
  }, testInfo) => {
    const { guard, errors } = await openAi(page)
    await expect(page.locator('[data-ai-state="ready"]')).toBeVisible()
    await expect(page.getByText(/10,200/)).toBeVisible()
    await expect(page.getByText('Read-only')).toBeVisible()
    await expect(page.getByRole('textbox')).toHaveCount(0)
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      ),
      `horizontal overflow on ${testInfo.project.name}`,
    ).toBe(false)
    for (const button of await page.getByRole('button').all()) {
      expect((await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
    }
    const overlaps = await page
      .getByRole('group', { name: 'Moneiro AI preset questions' })
      .getByRole('button')
      .evaluateAll((buttons) => {
        const boxes = buttons.map((button) => button.getBoundingClientRect())
        const pairs: string[] = []
        for (let left = 0; left < boxes.length; left += 1) {
          for (let right = left + 1; right < boxes.length; right += 1) {
            const a = boxes[left]!
            const b = boxes[right]!
            if (
              a.left < b.right &&
              a.right > b.left &&
              a.top < b.bottom &&
              a.bottom > b.top
            ) {
              pairs.push(`${left}-${right}`)
            }
          }
        }
        return pairs
      })
    expect(
      overlaps,
      `overlapping preset controls on ${testInfo.project.name}`,
    ).toEqual([])
    const clipped = await page
      .getByRole('group', { name: 'Moneiro AI preset questions' })
      .getByRole('button')
      .evaluateAll((buttons) =>
        buttons.flatMap((button, index) =>
          button.scrollWidth > button.clientWidth ||
          button.scrollHeight > button.clientHeight
            ? [index]
            : [],
        ),
      )
    expect(clipped, `clipped preset copy on ${testInfo.project.name}`).toEqual([])
    expectLocalOnly(guard, errors)
  })

  test('five presets switch between existing deterministic outputs without a combined currency total', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'behavior runs once')
    const { guard, errors } = await openAi(page)
    await page.getByRole('button', { name: 'What does my cash flow show?' }).click()
    await expect(page.getByText(/2,400/)).toBeVisible()
    await expect(page.getByText(/18,400/)).toBeVisible()
    await expect(page.getByText(/Each currency remains separate/)).toBeVisible()
    await expect(page.getByText('20,800')).toHaveCount(0)

    await page.getByRole('button', { name: 'What is overdue?' }).click()
    await expect(page.getByText('Electricity')).toBeVisible()

    await page
      .getByRole('button', { name: 'How are my budgets progressing?' })
      .click()
    await expect(page.getByText('Groceries')).toBeVisible()

    await page
      .getByRole('button', { name: 'How does debt interest add up?' })
      .click()
    await expect(page.getByLabel('Debt account')).toBeVisible()
    await expect(page.getByText(/schedule is an estimate/i)).toBeVisible()
    expectLocalOnly(guard, errors)
  })

  for (const scenario of [
    'loading',
    'error',
    'offline',
    'incomplete',
    'missing',
  ] as const) {
    test(`${scenario} fails closed without fallback facts`, async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop-1440', 'state matrix runs once')
      const { guard, errors } = await openAi(page, `lang=en&scenario=${scenario}`)
      await expect(page.locator(`[data-ai-state="${scenario}"]`)).toBeVisible()
      await expect(page.getByTestId('ai-safe-to-spend')).toHaveCount(0)
      if (scenario === 'error') {
        await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
      } else {
        await expect(page.getByRole('button', { name: 'Retry' })).toHaveCount(0)
      }
      expectLocalOnly(guard, errors)
    })
  }

  test('pseudo-RTL keeps expanded copy and exact amounts inside the mobile viewport', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone-390', 'pseudo-RTL runs once')
    const { guard, errors } = await openAi(page, 'lang=qpr')
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    await expect(page.getByText(/10,200/)).toBeVisible()
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      ),
    ).toBe(false)
    expectLocalOnly(guard, errors)
  })

  test('ready surface has no automated accessibility violations', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'axe runs once')
    const { guard, errors } = await openAi(page)
    const result = await new AxeBuilder({ page }).analyze()
    expect(result.violations).toEqual([])
    expectLocalOnly(guard, errors)
  })
})
