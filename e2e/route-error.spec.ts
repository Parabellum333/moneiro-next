import { test, expect } from '@playwright/test'

/**
 * Security Gate 5S.6a — real-browser proof for RouteErrorBoundary, driven
 * through the /dev/route-error harness (dev/e2e-only, never shipped in a
 * real production build — see src/app/routes.tsx). No auth, no Supabase.
 * Complements the mocked-navigate unit tests in
 * src/components/routing/RouteErrorBoundary.test.tsx, which cannot exercise
 * a real navigation inside this project's Vitest/jsdom environment (a
 * jsdom/Node-undici interop limitation with React Router v7's Data Mode —
 * absent here, in a real browser).
 */
test.describe('route error boundary', () => {
  test('a real render error shows Moneiro’s own UI, not React Router’s default screen, and hides the raw message', async ({
    page,
  }) => {
    await page.goto('/dev/route-error')
    await page.getByTestId('trigger-route-error').click()

    await expect(page.getByRole('alert')).toBeVisible()
    const bodyText = (await page.locator('body').innerText()).toLowerCase()
    expect(bodyText).not.toContain('unexpected application error')
    expect(bodyText).not.toContain('synthetic error from /dev/route-error')
  })

  test('retry re-attempts the route and recovers (required test 3)', async ({
    page,
  }) => {
    await page.goto('/dev/route-error')
    await page.getByTestId('trigger-route-error').click()
    await expect(page.getByRole('alert')).toBeVisible()

    await page.getByRole('button', { name: /Încearcă din nou|Try again/i }).click()

    // A fresh mount of the harness never auto-throws — the "Trigger error"
    // button reappears, proving the route actually re-rendered.
    await expect(page.getByTestId('trigger-route-error')).toBeVisible()
    await expect(page.getByRole('alert')).not.toBeVisible()
  })

  test('safe navigation from the error UI reaches sign-in for a signed-out visitor (required test 4)', async ({
    page,
  }) => {
    await page.goto('/dev/route-error')
    await page.getByTestId('trigger-route-error').click()
    await expect(page.getByRole('alert')).toBeVisible()

    await page
      .getByRole('button', { name: /Mergi la autentificare|Go to sign in/i })
      .click()

    await expect(page).toHaveURL(/\/auth\/sign-in$/)
  })

  test('no horizontal overflow on the error UI (required test 14)', async ({
    page,
  }, testInfo) => {
    await page.goto('/dev/route-error')
    await page.getByTestId('trigger-route-error').click()
    await expect(page.getByRole('alert')).toBeVisible()

    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    expect(overflow, `no horizontal scroll on ${testInfo.project.name}`).toBe(false)
  })

  test('the error heading is focused for assistive tech (required test 13)', async ({
    page,
  }) => {
    await page.goto('/dev/route-error')
    await page.getByTestId('trigger-route-error').click()

    const heading = page.getByRole('heading', {
      name: /Ceva nu a mers bine|Something went wrong/i,
    })
    await expect(heading).toBeVisible()
    await expect(heading).toBeFocused()
  })
})
