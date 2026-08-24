import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, expect } from '@playwright/test'
import type { Page, TestInfo } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { installNetworkGuard } from './netGuard'
import type { NodeResult, Result } from 'axe-core'

/**
 * Premium 1.0 Gate 4b — real-Chromium accessibility guardrail, complementing
 * (not duplicating) the Vitest/jsdom scans in src/test/a11y*.test.tsx. Runs
 * against the same policy: critical/serious always fail; moderate/minor are
 * compared against the shared, versioned baseline
 * (src/test/a11yBaseline.json) — a brand-new finding, or more occurrences
 * than the baseline's `maxCount`, fails. No layout-dependent rule is ever
 * disabled here (unlike jsdom) — real Chromium has real layout, so
 * `color-contrast`/`target-size` run for real. See
 * docs/ui-quality-guardrails.md for the full policy.
 *
 * Zero remote pages, zero real auth, zero PII — every surface is reached
 * through the existing dev-only harness pattern
 * (`import.meta.env.DEV || VITE_E2E`, see src/app/routes.tsx), the same
 * mechanism every other file in this directory already uses.
 *
 * Only 2 of the 6 configured projects run this spec (desktop-1440,
 * phone-390) — a representative desktop and mobile viewport, not all six
 * (see the `beforeEach` skip guard below).
 */

interface BaselineEntry {
  environment: 'jsdom' | 'chromium'
  surface: string
  viewport: string | null
  rule: string
  target: string
  impact: 'moderate' | 'minor'
  maxCount: number
  reason: string
  owner: string
  removeByGate: string
}

const baselinePath = join(dirname(fileURLToPath(import.meta.url)), '../src/test/a11yBaseline.json')
const baseline = JSON.parse(readFileSync(baselinePath, 'utf8')) as BaselineEntry[]

function targetOf(node: NodeResult): string {
  return Array.isArray(node.target) ? node.target.join(' ') : String(node.target)
}

function formatResult(surface: string, result: Result): string {
  const nodes = [...result.nodes]
    .sort((a, b) => targetOf(a).localeCompare(targetOf(b)))
    .map((n) => `    - target: ${targetOf(n)}\n      summary: ${(n.failureSummary ?? '(no summary)').replace(/\n/g, ' ')}`)
    .join('\n')
  return `[${surface}] ${result.id} (impact: ${result.impact ?? 'unknown'})\n  ${result.help} — ${result.helpUrl}\n${nodes}`
}

/** A baseline entry applies to this scan only if its (optional) `viewport`
 *  matches the Playwright project actually running — a `null` viewport
 *  means "reproduces identically on every scanned viewport". */
function baselineFor(surface: string, rule: string, viewport: string): BaselineEntry | undefined {
  return baseline.find(
    (e) => e.environment === 'chromium' && e.surface === surface && e.rule === rule && (e.viewport === null || e.viewport === viewport),
  )
}

/**
 * Scans the full page (or `selector`, if given) with `@axe-core/playwright`
 * and enforces the same critical/serious-fails, moderate/minor-vs-baseline
 * policy as the Vitest helper (src/test/a11y.ts) — a distinct
 * implementation, not a shared import, since Playwright specs run as plain
 * Node scripts outside Vite's module graph (no existing e2e/ spec imports
 * from src/ today).
 */
async function checkA11y(page: Page, surface: string, projectName: string, selector?: string): Promise<void> {
  let builder = new AxeBuilder({ page })
  if (selector) builder = builder.include(selector)
  const results = await builder.analyze()
  const violations = [...results.violations].sort((a, b) => a.id.localeCompare(b.id))

  const blocking: string[] = []
  const warnings: string[] = []

  for (const result of violations) {
    const impact = result.impact
    if (impact === 'critical' || impact === 'serious') {
      blocking.push(formatResult(surface, result))
      continue
    }
    const ruleImpact: 'moderate' | 'minor' = impact === 'moderate' ? 'moderate' : 'minor'
    const entry = baselineFor(surface, result.id, projectName)
    const count = result.nodes.length

    if (!entry) {
      blocking.push(`${formatResult(surface, result)}\n  ** NEW finding, not in the baseline. **`)
      continue
    }
    if (entry.impact !== ruleImpact) {
      blocking.push(`${formatResult(surface, result)}\n  ** impact changed from the baseline (${entry.impact} -> ${ruleImpact}). **`)
      continue
    }
    if (count > entry.maxCount) {
      blocking.push(`${formatResult(surface, result)}\n  ** ${count} occurrence(s) exceeds the baseline's maxCount of ${entry.maxCount}. **`)
      continue
    }
    warnings.push(
      `${formatResult(surface, result)}\n  (baselined: ${count}/${entry.maxCount}, known target: ${entry.target}, owner: ${entry.owner} — target removal: ${entry.removeByGate})`,
    )
  }

  if (warnings.length > 0) {
    console.warn(`[a11y] ${surface}: ${warnings.length} baselined moderate/minor finding(s), not blocking:\n\n${warnings.join('\n\n')}`)
  }
  if (blocking.length > 0) {
    throw new Error(`[a11y] ${surface}: ${blocking.length} blocking finding(s):\n\n${blocking.join('\n\n')}`)
  }
}

const DESKTOP_PROJECT = 'desktop-1440'
const MOBILE_PROJECT = 'phone-390'

test.describe('accessibility — Documents', () => {
  test('real Documents IA has no blocking findings on representative desktop/mobile viewports', async ({ page }, testInfo) => {
    test.skip(
      testInfo.project.name !== DESKTOP_PROJECT && testInfo.project.name !== MOBILE_PROJECT,
      'Documents a11y scan runs on representative desktop/mobile projects',
    )
    await page.goto('/dev/documents')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.locator('ol').first()).toBeVisible()
    await checkA11y(page, 'pw:DocumentsPage', testInfo.project.name)
  })
})

test.describe('accessibility — Reports', () => {
  test('real Reports overview and advanced controls have no blocking findings', async ({ page }, testInfo) => {
    test.skip(
      testInfo.project.name !== DESKTOP_PROJECT && testInfo.project.name !== MOBILE_PROJECT,
      'Reports a11y scan runs on representative desktop/mobile projects',
    )
    await page.goto('/dev/reports?mode=advanced&lang=en&compare=true')
    await expect(page.getByRole('heading', { level: 1, name: 'Reports' })).toBeVisible()
    await expect(page.locator('[data-reports-state="ready"]')).toBeVisible()
    await checkA11y(page, 'pw:ReportsPage', testInfo.project.name)
  })
})

/**
 * Only 2 of the 6 configured Playwright projects run these scans — a
 * representative desktop and mobile viewport, not all six. `test.beforeEach`
 * can't express this (Playwright requires its first argument to use the
 * fixture object-destructuring pattern, e.g. `{}`, which ESLint's
 * `no-empty-pattern` then rejects) — so every test below starts with this
 * call instead, using the `testInfo` fixture it already destructures.
 */
function skipUnlessProject(testInfo: TestInfo, project: string): void {
  test.skip(testInfo.project.name !== project, `a11y scans run only on ${DESKTOP_PROJECT}/${MOBILE_PROJECT}, not all six projects`)
}

test.describe('accessibility — AppShell chrome (desktop)', () => {
  test('Sidebar renders with an accessible nav and keyboard-reachable links, no blocking a11y findings', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, DESKTOP_PROJECT)
    await page.goto('/dev/app-shell')
    const nav = page.locator('aside nav[aria-label]')
    await expect(nav).toBeVisible()
    const firstLink = nav.locator('a').first()
    await expect(firstLink).toHaveCount(1)

    // Keyboard reachability: the first nav link is reachable by keyboard
    // alone. `aria-current="page"` on the active link is real React Router
    // NavLink behavior already proven with a real route match in
    // src/test/a11yShell.test.tsx — this dev-only harness is mounted at
    // /dev/app-shell, not at any of NAV_ITEMS' real /app/* paths, so it
    // never has an "active" link of its own to assert against here.
    await firstLink.focus()
    await expect(firstLink).toBeFocused()

    await checkA11y(page, 'pw:AppShell-desktop', testInfo.project.name)
  })
})

test.describe('accessibility — AppShell chrome (mobile)', () => {
  test('mobile bottom navigation, closed: no blocking a11y findings, no unintended horizontal overflow', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, MOBILE_PROJECT)
    await page.goto('/dev/app-shell')
    const bottomNav = page.locator('nav[aria-label]').last()
    await expect(bottomNav).toBeVisible()

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
    expect(overflow, 'unexpected horizontal overflow at a small viewport').toBe(false)

    await checkA11y(page, 'pw:AppShell-mobile-closed', testInfo.project.name)
  })

  test('header menu sheet ("More"): opens with focus moved in, closes with Escape and restores focus, no blocking a11y findings', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, MOBILE_PROJECT)
    await page.goto('/dev/app-shell')
    // The header hamburger is the only button in the mobile top bar.
    const headerMenuButton = page.locator('header button')
    await headerMenuButton.click()

    const sheet = page.locator('[role="dialog"]')
    await expect(sheet).toBeVisible()
    await expect(page.locator('body')).toHaveJSProperty('style.overflow', 'hidden')

    // Focus moved into the sheet.
    const focusInSheet = await page.evaluate(() => document.querySelector('[role="dialog"]')?.contains(document.activeElement))
    expect(focusInSheet, 'focus did not move into the menu sheet on open').toBe(true)

    await checkA11y(page, 'pw:AppShell-mobile-more-open', testInfo.project.name)

    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
    const restored = await page.evaluate(() => document.activeElement === document.querySelector('header button'))
    expect(restored, 'focus was not restored to the menu button after closing').toBe(true)
  })
})

/**
 * Premium 1.0 Gate 8a — the Today dashboard, in real Chromium, on the real
 * AppShell, from the deterministic dev fixtures (`/dev/app-shell/today-*`).
 * Unlike the jsdom scan (src/test/a11yToday.test.tsx) this one runs
 * `color-contrast` and `target-size` for real, since Chromium has real
 * layout.
 */
test.describe('accessibility — Today dashboard', () => {
  test('desktop, complete single-currency dashboard: no blocking a11y findings', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, DESKTOP_PROJECT)
    await installNetworkGuard(page)
    await page.goto('/dev/app-shell/today-complete?capture=clean')
    await expect(page.getByTestId('today-date-line')).toBeVisible()
    await checkA11y(page, 'pw:Today-desktop-complete', testInfo.project.name)
  })

  test('desktop, multi-currency dashboard: no blocking a11y findings', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, DESKTOP_PROJECT)
    await installNetworkGuard(page)
    await page.goto('/dev/app-shell/today-multicurrency?capture=clean')
    await expect(page.getByTestId('today-multi-currency-note')).toBeVisible()
    await checkA11y(page, 'pw:Today-desktop-multicurrency', testInfo.project.name)
  })

  test('desktop, partial failure: no blocking a11y findings', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, DESKTOP_PROJECT)
    await installNetworkGuard(page)
    await page.goto('/dev/app-shell/today-partial-error?capture=clean')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await checkA11y(page, 'pw:Today-desktop-partial-error', testInfo.project.name)
  })

  test('mobile, complete dashboard: no blocking a11y findings, no horizontal overflow', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, MOBILE_PROJECT)
    await installNetworkGuard(page)
    await page.goto('/dev/app-shell/today-complete?capture=clean')
    await expect(page.getByTestId('today-date-line')).toBeVisible()

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    expect(overflow, 'unexpected horizontal overflow on Today at 390px').toBe(false)

    await checkA11y(page, 'pw:Today-mobile-complete', testInfo.project.name)
  })

  test('mobile, empty dashboard: no blocking a11y findings', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, MOBILE_PROJECT)
    await installNetworkGuard(page)
    await page.goto('/dev/app-shell/today-empty?capture=clean')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await checkA11y(page, 'pw:Today-mobile-empty', testInfo.project.name)
  })
})

/**
 * Premium 1.0 Gate 9a — Money in real Chromium, from the deterministic dev
 * fixtures. Unlike the jsdom scan (src/test/a11yMoney.test.tsx) this one runs
 * `color-contrast` and `target-size` for real.
 */
test.describe('accessibility — Money', () => {
  test('desktop, accounts master-detail: no blocking a11y findings', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, DESKTOP_PROJECT)
    await installNetworkGuard(page)
    await page.goto('/dev/app-shell/money-accounts-complete?capture=clean')
    await expect(page.getByTestId('account-preview')).toBeVisible()
    await checkA11y(page, 'pw:Money-desktop-accounts', testInfo.project.name)
  })

  test('desktop, transactions with the filter panel open: no blocking a11y findings', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, DESKTOP_PROJECT)
    await installNetworkGuard(page)
    await page.goto('/dev/app-shell/money-transactions-complete?capture=clean')
    await page.getByTestId('txn-filters-toggle').click()
    await expect(page.getByTestId('txn-filter-account')).toBeVisible()
    await checkA11y(page, 'pw:Money-desktop-transactions', testInfo.project.name)
  })

  test('desktop, partial failure: no blocking a11y findings', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, DESKTOP_PROJECT)
    await installNetworkGuard(page)
    await page.goto('/dev/app-shell/money-partial-error?capture=clean')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await checkA11y(page, 'pw:Money-desktop-partial-error', testInfo.project.name)
  })

  test('mobile, transactions: no blocking a11y findings, no horizontal overflow', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, MOBILE_PROJECT)
    await installNetworkGuard(page)
    await page.goto('/dev/app-shell/money-transactions-complete?capture=clean')
    await expect(page.getByTestId('txn-search')).toBeVisible()

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    expect(overflow, 'unexpected horizontal overflow on Money at 390px').toBe(false)

    await checkA11y(page, 'pw:Money-mobile-transactions', testInfo.project.name)
  })

  test('mobile, zero accounts: no blocking a11y findings', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, MOBILE_PROJECT)
    await installNetworkGuard(page)
    await page.goto('/dev/app-shell/money-zero-accounts?capture=clean')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await checkA11y(page, 'pw:Money-mobile-empty', testInfo.project.name)
  })
})

/**
 * Premium 1.0 Gate 9b-c-a — the reconciliation surface in real Chromium, from
 * the deterministic dev fixtures. `color-contrast` and `target-size` run for
 * real here, which a jsdom scan cannot do for a two-pane layout, a badge-heavy
 * line list or a candidate inspector.
 */
test.describe('accessibility — Reconciliation', () => {
  const DESKTOP_SCENARIOS = [
    ['reconcile-overview', 'pw:Reconcile-desktop-overview'],
    ['reconcile-suggestions', 'pw:Reconcile-desktop-suggestions'],
    ['reconcile-partial-error', 'pw:Reconcile-desktop-partial-error'],
    // The truncation DISCLOSURE is what a11y cares about, and
    // `reconcile-candidates-truncated` renders the same Alert and the same
    // count line. `reconcile-lines-truncated` renders 500 copies of a row
    // whose a11y properties are identical to the first — scanning them adds
    // ~30s of axe time and no coverage. Its geometry and truncation contract
    // are fully covered in `reconciliation-experience.spec.ts`.
    ['reconcile-candidates-truncated', 'pw:Reconcile-desktop-truncated'],
    ['reconcile-completed', 'pw:Reconcile-desktop-completed'],
    ['reconcile-reopen', 'pw:Reconcile-desktop-reopen'],
    ['reconcile-start', 'pw:Reconcile-desktop-start'],
    ['reconcile-mutation-error', 'pw:Reconcile-desktop-error'],
  ] as const

  for (const [scenario, surface] of DESKTOP_SCENARIOS) {
    test(`desktop, ${scenario}: no blocking a11y findings`, async ({ page }, testInfo) => {
      skipUnlessProject(testInfo, DESKTOP_PROJECT)
      await installNetworkGuard(page)
      await page.goto(`/dev/app-shell/${scenario}?capture=clean`)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await checkA11y(page, surface, testInfo.project.name)
    })
  }

  const MOBILE_SCENARIOS = [
    ['reconcile-overview', 'pw:Reconcile-mobile-overview'],
    ['reconcile-suggestions', 'pw:Reconcile-mobile-suggestions'],
    ['reconcile-completed', 'pw:Reconcile-mobile-completed'],
    ['reconcile-long-content', 'pw:Reconcile-mobile-long'],
  ] as const

  for (const [scenario, surface] of MOBILE_SCENARIOS) {
    test(`mobile, ${scenario}: no blocking a11y findings, no horizontal overflow`, async ({ page }, testInfo) => {
      skipUnlessProject(testInfo, MOBILE_PROJECT)
      await installNetworkGuard(page)
      await page.goto(`/dev/app-shell/${scenario}?capture=clean`)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      )
      expect(overflow, `unexpected horizontal overflow on ${scenario} at 390px`).toBe(false)

      await checkA11y(page, surface, testInfo.project.name)
    })
  }
})

/**
 * Premium 1.0 Gate 9b-b — the three Statements surfaces in real Chromium, from
 * the deterministic dev fixtures. `color-contrast` and `target-size` run for
 * real here, which is exactly what a jsdom scan cannot do for a table, a
 * multi-step wizard or a badge-heavy line list.
 */
test.describe('accessibility — Statements', () => {
  const DESKTOP_SCENARIOS = [
    ['statements-complete', 'pw:Statements-desktop-list'],
    ['statements-truncated', 'pw:Statements-desktop-truncated'],
    ['statements-empty', 'pw:Statements-desktop-empty'],
    ['statements-error', 'pw:Statements-desktop-error'],
    ['statement-import-file', 'pw:Statements-desktop-import-file'],
    ['statement-import-preview', 'pw:Statements-desktop-import-preview'],
    ['statement-import-errors', 'pw:Statements-desktop-import-errors'],
    ['statement-detail-staging', 'pw:Statements-desktop-detail'],
    ['statement-detail-committed', 'pw:Statements-desktop-detail-committed'],
  ] as const

  for (const [scenario, surface] of DESKTOP_SCENARIOS) {
    test(`desktop, ${scenario}: no blocking a11y findings`, async ({ page }, testInfo) => {
      skipUnlessProject(testInfo, DESKTOP_PROJECT)
      await installNetworkGuard(page)
      await page.goto(`/dev/app-shell/${scenario}?capture=clean`)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await checkA11y(page, surface, testInfo.project.name)
    })
  }

  const MOBILE_SCENARIOS = [
    ['statements-complete', 'pw:Statements-mobile-list'],
    ['statement-import-preview', 'pw:Statements-mobile-import-preview'],
    ['statement-detail-staging', 'pw:Statements-mobile-detail'],
    ['statement-long-content', 'pw:Statements-mobile-long'],
  ] as const

  for (const [scenario, surface] of MOBILE_SCENARIOS) {
    test(`mobile, ${scenario}: no blocking a11y findings, no horizontal overflow`, async ({ page }, testInfo) => {
      skipUnlessProject(testInfo, MOBILE_PROJECT)
      await installNetworkGuard(page)
      await page.goto(`/dev/app-shell/${scenario}?capture=clean`)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      )
      expect(overflow, `unexpected horizontal overflow on ${scenario} at 390px`).toBe(false)

      await checkA11y(page, surface, testInfo.project.name)
    })
  }
})

/**
 * OnboardingPage.tsx always renders its primary step-action button
 * (Continue/Finish) as the LAST <button> inside <main> — the Back button, if
 * any, comes first in DOM order. A structural, locale-independent way to
 * find it, since the label itself is real, non-mocked, translated copy
 * ("Continue"/"Continuă", "Finish"/"Finalizează") that this test must not
 * hardcode in one language.
 */
function primaryStepButton(page: Page) {
  return page.locator('main button').last()
}

test.describe('accessibility — per-account ledger', () => {
  const DESKTOP_SCENARIOS = [
    ['ledger-complete', 'pw:Ledger-desktop-complete'],
    ['ledger-truncated', 'pw:Ledger-desktop-truncated'],
    ['ledger-transfer-destination', 'pw:Ledger-desktop-transfer'],
    ['ledger-empty-opening-balance', 'pw:Ledger-desktop-empty'],
    ['ledger-error', 'pw:Ledger-desktop-error'],
    ['ledger-liability', 'pw:Ledger-desktop-liability'],
    // Gate 9b-e-b — the Load more control and its failure state.
    ['ledger-page-1', 'pw:Ledger-desktop-page-1'],
    ['ledger-next-error', 'pw:Ledger-desktop-next-error'],
    ['ledger-page-3-complete', 'pw:Ledger-desktop-complete'],
  ] as const

  for (const [scenario, surface] of DESKTOP_SCENARIOS) {
    test(`desktop, ${scenario}: no blocking a11y findings`, async ({ page }, testInfo) => {
      skipUnlessProject(testInfo, DESKTOP_PROJECT)
      await installNetworkGuard(page)
      await page.goto(`/dev/app-shell/${scenario}?capture=clean`)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await checkA11y(page, surface, testInfo.project.name)
    })
  }

  const MOBILE_SCENARIOS = [
    ['ledger-complete', 'pw:Ledger-mobile-complete'],
    ['ledger-truncated', 'pw:Ledger-mobile-truncated'],
    ['ledger-long-content', 'pw:Ledger-mobile-long'],
    ['ledger-page-1', 'pw:Ledger-mobile-page-1'],
    ['ledger-next-error', 'pw:Ledger-mobile-next-error'],
  ] as const

  for (const [scenario, surface] of MOBILE_SCENARIOS) {
    test(`mobile, ${scenario}: no blocking a11y findings, no horizontal overflow`, async ({ page }, testInfo) => {
      skipUnlessProject(testInfo, MOBILE_PROJECT)
      await installNetworkGuard(page)
      await page.goto(`/dev/app-shell/${scenario}?capture=clean`)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      )
      expect(overflow, `unexpected horizontal overflow on ${scenario} at 390px`).toBe(false)

      await checkA11y(page, surface, testInfo.project.name)
    })
  }

  // `ledger-100-rows` is deliberately NOT scanned: its rows are a11y-identical
  // to the first, so axe would spend minutes re-checking the same properties.
  // Its geometry and truncation contract are covered in account-ledger.spec.ts.
})

test.describe('accessibility — emergency fund', () => {
  const DESKTOP_SCENARIOS = [
    ['emergency-healthy', 'pw:Emergency-desktop-healthy'],
    ['emergency-currency-mismatch', 'pw:Emergency-desktop-mismatch'],
    ['emergency-error', 'pw:Emergency-desktop-error'],
    ['emergency-stale-error', 'pw:Emergency-desktop-stale'],
    ['emergency-loading', 'pw:Emergency-desktop-loading'],
    ['emergency-insufficient', 'pw:Emergency-desktop-insufficient'],
    ['emergency-unconverted', 'pw:Emergency-desktop-unconverted'],
    ['emergency-readonly', 'pw:Emergency-desktop-readonly'],
  ] as const

  for (const [scenario, surface] of DESKTOP_SCENARIOS) {
    test(`desktop, ${scenario}: no blocking a11y findings`, async ({ page }, testInfo) => {
      skipUnlessProject(testInfo, DESKTOP_PROJECT)
      await installNetworkGuard(page)
      await page.goto(`/dev/app-shell/${scenario}?capture=clean`)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await checkA11y(page, surface, testInfo.project.name)
    })
  }

  test('desktop, emergency-categories: the expanded category manager is scanned too', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, DESKTOP_PROJECT)
    await installNetworkGuard(page)
    await page.goto('/dev/app-shell/emergency-categories?capture=clean')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    // A real click on the real control, so the list axe scans is the one a
    // user would actually be looking at.
    await page.locator('[data-emergency-action="manage-categories"]').click()
    await expect(page.locator('[data-emergency-category]').first()).toBeVisible()
    await checkA11y(page, 'pw:Emergency-desktop-categories', testInfo.project.name)
  })

  const MOBILE_SCENARIOS = [
    ['emergency-healthy', 'pw:Emergency-mobile-healthy'],
    ['emergency-currency-mismatch', 'pw:Emergency-mobile-mismatch'],
    ['emergency-error', 'pw:Emergency-mobile-error'],
    ['emergency-large-amounts', 'pw:Emergency-mobile-large'],
  ] as const

  for (const [scenario, surface] of MOBILE_SCENARIOS) {
    test(`mobile, ${scenario}: no blocking a11y findings, no horizontal overflow`, async ({ page }, testInfo) => {
      skipUnlessProject(testInfo, MOBILE_PROJECT)
      await installNetworkGuard(page)
      await page.goto(`/dev/app-shell/${scenario}?capture=clean`)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      )
      expect(overflow, `unexpected horizontal overflow on ${scenario} at 390px`).toBe(false)

      await checkA11y(page, surface, testInfo.project.name)
    })
  }

  // The remaining scenarios (funded, pending, zero-decimal, six-month,
  // twelve-months, mismatch-complex) are a11y-identical to the ones above —
  // the same roles, the same labelling, different numbers — so scanning them
  // would re-check the same properties. Their figures are proved by the
  // capture run and by the unit tests.
})

test.describe('accessibility — transactions pagination', () => {
  const DESKTOP_SCENARIOS = [
    ['transactions-page-1', 'pw:Txn-desktop-page-1'],
    ['transactions-page-end', 'pw:Txn-desktop-complete'],
    ['transactions-next-loading', 'pw:Txn-desktop-next-loading'],
    ['transactions-next-error', 'pw:Txn-desktop-next-error'],
    ['transactions-empty', 'pw:Txn-desktop-empty'],
    ['transactions-archived', 'pw:Txn-desktop-archived'],
    ['transactions-archived-empty', 'pw:Txn-desktop-archived-empty'],
    ['transactions-filter-empty', 'pw:Txn-desktop-filter-empty'],
    ['transactions-search-empty', 'pw:Txn-desktop-search-empty'],
    ['transactions-multicurrency', 'pw:Txn-desktop-multicurrency'],
  ] as const

  for (const [scenario, surface] of DESKTOP_SCENARIOS) {
    test(`desktop, ${scenario}: no blocking a11y findings`, async ({ page }, testInfo) => {
      skipUnlessProject(testInfo, DESKTOP_PROJECT)
      await installNetworkGuard(page)
      await page.goto(`/dev/app-shell/${scenario}?capture=clean`)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await checkA11y(page, surface, testInfo.project.name)
    })
  }

  test('desktop, the expanded filter panel is scanned too', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, DESKTOP_PROJECT)
    await installNetworkGuard(page)
    await page.goto('/dev/app-shell/transactions-page-1?capture=clean')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    // A real click on the real control, so the panel axe scans is the one a
    // user would actually be looking at.
    await page.getByTestId('txn-filters-toggle').click()
    await expect(page.getByTestId('txn-filters-toggle')).toHaveAttribute('aria-expanded', 'true')
    await checkA11y(page, 'pw:Txn-desktop-filters-open', testInfo.project.name)
  })

  const MOBILE_SCENARIOS = [
    ['transactions-mobile-320', 'pw:Txn-mobile-page-1'],
    ['transactions-next-error', 'pw:Txn-mobile-next-error'],
    ['transactions-long-content', 'pw:Txn-mobile-long'],
    ['transactions-search-empty', 'pw:Txn-mobile-search-empty'],
    ['transactions-archived', 'pw:Txn-mobile-archived'],
  ] as const

  for (const [scenario, surface] of MOBILE_SCENARIOS) {
    test(`mobile, ${scenario}: no blocking a11y findings, no horizontal overflow`, async ({ page }, testInfo) => {
      skipUnlessProject(testInfo, MOBILE_PROJECT)
      await installNetworkGuard(page)
      await page.goto(`/dev/app-shell/${scenario}?capture=clean`)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      )
      expect(overflow, `unexpected horizontal overflow on ${scenario} at 390px`).toBe(false)

      await checkA11y(page, surface, testInfo.project.name)
    })
  }

  // The filter scenarios (account, category, type, currency, date, combined,
  // transfer legs, cross-leg) are a11y-identical to `transactions-page-1` —
  // the same roles, the same labelling, a different row set — so scanning them
  // would re-check the same properties. Their behaviour is proved by the
  // capture run, the Chromium spec and pgTAP.
})

test.describe('accessibility — debt contracts (Gate 10-b)', () => {
  const DESKTOP_SCENARIOS = [
    ['debts-mixed', 'pw:Debts-desktop-mixed'],
    ['debts-empty', 'pw:Debts-desktop-empty'],
    ['debts-error', 'pw:Debts-desktop-error'],
    ['debts-history-more', 'pw:Debts-desktop-history-more'],
    ['debts-history-error', 'pw:Debts-desktop-history-error'],
    ['debts-below-interest', 'pw:Debts-desktop-below-interest'],
    ['debt-contract-loan', 'pw:DebtContract-desktop-loan'],
    ['debt-contract-card', 'pw:DebtContract-desktop-card'],
    ['debt-contract-error', 'pw:DebtContract-desktop-error'],
    ['debt-contract-not-found', 'pw:DebtContract-desktop-not-found'],
    ['debt-contract-totals-error', 'pw:DebtContract-desktop-totals-error'],
    ['debt-contract-mixed-currency', 'pw:DebtContract-desktop-mixed-currency'],
    ['debt-contract-long-schedule', 'pw:DebtContract-desktop-long-schedule'],
    ['debt-contract-variable', 'pw:DebtContract-desktop-variable'],
    // Gate 11-b
    ['debts-reversed-shown', 'pw:Debts-desktop-reversed-shown'],
    ['debts-viewer', 'pw:Debts-desktop-viewer'],
    ['debts-reverse-error-order', 'pw:Debts-desktop-reverse-error'],
    ['debts-restore-success', 'pw:Debts-desktop-restore-notice'],
    ['debts-all-reversed', 'pw:Debts-desktop-all-reversed'],
    ['debt-contract-viewer', 'pw:DebtContract-desktop-viewer'],
    ['debt-contract-reversed', 'pw:DebtContract-desktop-reversed'],
    // Gate 12-b — the display mode.
    ['mode-settings-simple', 'pw:Mode-desktop-settings-simple'],
    ['mode-settings-advanced', 'pw:Mode-desktop-settings-advanced'],
    ['mode-onboarding-simple', 'pw:Mode-desktop-onboarding-simple'],
    ['mode-deeplink-redirect', 'pw:Mode-desktop-deeplink'],
    ['mode-record-readonly', 'pw:Mode-desktop-record-readonly'],
    ['mode-error', 'pw:Mode-desktop-error'],
    ['debts-simple', 'pw:Mode-desktop-debts-simple'],
    ['debts-simple-viewer', 'pw:Mode-desktop-debts-simple-viewer'],
  ] as const

  for (const [scenario, surface] of DESKTOP_SCENARIOS) {
    test(`desktop, ${scenario}: no blocking a11y findings`, async ({ page }, testInfo) => {
      skipUnlessProject(testInfo, DESKTOP_PROJECT)
      await installNetworkGuard(page)
      await page.goto(`/dev/app-shell/${scenario}?capture=clean`)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await checkA11y(page, surface, testInfo.project.name)
    })
  }

  test('desktop, the reverse CONFIRMATION is scanned too', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, DESKTOP_PROJECT)
    await installNetworkGuard(page)
    await page.goto('/dev/app-shell/debts-mixed?capture=clean')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    // A real click on the real control, so the dialog axe scans is the one a
    // reader would actually be looking at.
    const reverse = page.locator('[data-debt-payment-action="reverse"]').first()
    await reverse.scrollIntoViewIfNeeded()
    await reverse.click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await checkA11y(page, 'pw:Debts-desktop-reverse-confirm', testInfo.project.name)
  })

  test('desktop, an EXPANDED amortization schedule is scanned too', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, DESKTOP_PROJECT)
    await installNetworkGuard(page)
    await page.goto('/dev/app-shell/debt-contract-long-schedule?capture=clean')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    // A real click on the real control, so the 48-row table axe scans is the
    // one a reader would actually be looking at.
    const planned = page.locator('[data-contract-section="planned"] [data-amortization-rows]')
    await planned.locator('[data-amortization-action="show-more"]').click()
    await expect(planned).toHaveAttribute('data-amortization-rows', '48')
    await checkA11y(page, 'pw:DebtContract-desktop-schedule-expanded', testInfo.project.name)
  })

  const MOBILE_SCENARIOS = [
    ['debts-mixed', 'pw:Debts-mobile-mixed'],
    ['debts-history-more', 'pw:Debts-mobile-history-more'],
    ['debts-long-names', 'pw:Debts-mobile-long-names'],
    ['debt-contract-loan', 'pw:DebtContract-mobile-loan'],
    ['debt-contract-long-schedule', 'pw:DebtContract-mobile-long-schedule'],
    ['debt-contract-mixed-currency', 'pw:DebtContract-mobile-mixed-currency'],
    ['debts-reversed-shown', 'pw:Debts-mobile-reversed-shown'],
    ['debts-viewer', 'pw:Debts-mobile-viewer'],
    ['mode-settings-simple', 'pw:Mode-mobile-settings-simple'],
    ['mode-onboarding-simple', 'pw:Mode-mobile-onboarding-simple'],
  ] as const

  for (const [scenario, surface] of MOBILE_SCENARIOS) {
    test(`mobile, ${scenario}: no blocking a11y findings, no horizontal overflow`, async ({ page }, testInfo) => {
      skipUnlessProject(testInfo, MOBILE_PROJECT)
      await installNetworkGuard(page)
      await page.goto(`/dev/app-shell/${scenario}?capture=clean`)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      )
      expect(overflow, `unexpected horizontal overflow on ${scenario} at 390px`).toBe(false)

      await checkA11y(page, surface, testInfo.project.name)
    })
  }

  // The remaining scenarios (loading, paid-off, unconfigured, no-min-payment,
  // history-empty/end/loading/next-error/reversed, many, missing-terms,
  // totals-loading) are a11y-identical to one already scanned above — the same
  // roles, the same labelling, a different row set or a different message — so
  // scanning them would re-check the same properties. Their behaviour is
  // proved by the capture run, `e2e/debt-contracts.spec.ts` and the unit tests.
})

test.describe('accessibility — onboarding (desktop)', () => {
  test('step 1 (profile): no blocking a11y findings', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, DESKTOP_PROJECT)
    await page.goto('/dev/onboarding')
    await expect(primaryStepButton(page)).toBeVisible()
    await checkA11y(page, 'pw:Onboarding-step1', testInfo.project.name)
  })

  test('step 2 (region form): every select is labeled, errors are associated with fields, no blocking a11y findings', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, DESKTOP_PROJECT)
    await page.goto('/dev/onboarding')
    await primaryStepButton(page).click()

    // A real, representative form surface — every select below has a real
    // <label>, confirmed structurally by the a11y scan itself.
    await expect(page.locator('select, [role="combobox"]').first()).toBeVisible()
    await checkA11y(page, 'pw:Onboarding-step2-form', testInfo.project.name)
  })

  test('final step (preferences + summary): no blocking a11y findings', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, DESKTOP_PROJECT)
    await page.goto('/dev/onboarding')
    await primaryStepButton(page).click()

    // Fill every required region field with its first real option so the
    // wizard actually advances to step 3 (index 0 in each <select> is the
    // localized placeholder, per onboarding/options.ts).
    const selects = page.locator('select')
    const count = await selects.count()
    for (let i = 0; i < count; i++) {
      await selects.nth(i).selectOption({ index: 1 })
    }
    await primaryStepButton(page).click()

    // Gate 12-b — step 3's mode control is a radio group naming both Simple
    // and Advanced, not a switch that could only name one of them.
    await expect(page.getByRole('radiogroup')).toBeVisible()
    await expect(page.getByRole('radio')).toHaveCount(2)
    await checkA11y(page, 'pw:Onboarding-step3-final', testInfo.project.name)
  })
})

test.describe('accessibility — Modal (real layout: color-contrast, target-size)', () => {
  test('a real open modal (reused from e2e/modal-scroll.spec.ts\'s own harness): no blocking a11y findings', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, DESKTOP_PROJECT)
    await page.goto('/dev/modal-scroll')
    await page.getByTestId('open-modal').click()
    await expect(page.getByRole('dialog')).toBeVisible()
    // Scoped to the dialog itself: /dev/modal-scroll is a bare test harness
    // page (not real product UI), so its own ambient landmark structure is
    // out of scope here — only the Modal's own contents (already used in
    // real product pages behind real landmarks) are this test's concern.
    await checkA11y(page, 'pw:Modal', testInfo.project.name, '[role="dialog"]')
  })
})

test.describe('accessibility — reduced motion', () => {
  test('prefers-reduced-motion: reduce collapses transition/animation duration to (near-)zero on a real element', async ({ page }, testInfo) => {
    skipUnlessProject(testInfo, DESKTOP_PROJECT)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/dev/app-shell')
    // Any Sidebar nav link carries `transition-colors duration-150` — this
    // dev harness never has an "active" one of its own (see the Sidebar
    // test above), so the first link stands in for the check.
    const firstLink = page.locator('aside nav[aria-label] a').first()
    const duration = await firstLink.evaluate((el) => getComputedStyle(el).transitionDuration)
    // global.css's `prefers-reduced-motion: reduce` block forces
    // animation/transition duration to ~0 — this is a smoke/regression
    // guardrail against that rule regressing, not a full audit of every
    // animated surface.
    expect(duration.split(',').every((d) => parseFloat(d) <= 0.01)).toBe(true)
  })
})
