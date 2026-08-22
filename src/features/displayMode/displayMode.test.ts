import { describe, expect, it } from 'vitest'
import {
  ADVANCED_ONLY,
  ADVANCED_TOOL_ROUTES,
  advancedToolRouteFor,
  canShow,
  displayModeFrom,
  isAdvancedRecordRoute,
  isCapabilityVisible,
  simpleModeFrom,
} from './displayMode'
import type { AdvancedCapability } from './displayMode'

/**
 * Premium 1.0 Gate 12-b.
 *
 * The capability list is a transcription of `docs/premium-product-contract.md`
 * § 6, OWNER APPROVED at Gate 3a and explicitly not reopened. Restating it here
 * as a literal is the point: adding or removing a capability now fails a test,
 * so widening what Simple hides is a deliberate contract change rather than a
 * quiet edit to an array.
 */
const APPROVED_ADVANCED_ONLY = [
  'fx.rateSourceChoice',
  'fx.converterPage',
  'budget.archivedPeriods',
  'recurring.goalLinking',
  'recurring.safeToSpendToggle',
  'debt.payoffStrategy',
  'debt.contractEditing',
  'debt.cardCharge',
  'savings.simulator',
  'savings.rateHistory',
  'statements.nav',
  'reconciliation.nav',
  'category.archiveManagement',
  'reports.advanced',
]

describe('the capability list is exactly the approved § 6 matrix', () => {
  it('matches the approved list, in order', () => {
    expect([...ADVANCED_ONLY]).toEqual(APPROVED_ADVANCED_ONLY)
  })

  it('contains no duplicates', () => {
    expect(new Set(ADVANCED_ONLY).size).toBe(ADVANCED_ONLY.length)
  })

  /**
   * The things § 6 keeps in BOTH modes. If any of these ever became a
   * capability, Simple would stop being "a fully usable money-management app"
   * — the mandatory principle § 6 opens with.
   */
  it.each([
    'today.safeToSpend',
    'today.netWorth',
    'today.recentTransactions',
    'accounts.list',
    'accounts.create',
    'accounts.detail',
    'accounts.ledger',
    'transactions.record',
    'transactions.list',
    'transactions.filters',
    'transfer.simple',
    'budget.basic',
    'recurring.basic',
    'goals.all',
    'documents.receipts',
    'debt.account',
    'debt.balance',
    'debt.recordPayment',
    'debt.restorePayment',
    'savings.view',
    'savings.manualDeposit',
    'category.add',
    'reports.overview',
    'ai.ask',
    'settings.all',
  ])('%s is never Advanced-only', (capability) => {
    expect(ADVANCED_ONLY as readonly string[]).not.toContain(capability)
    // An unknown capability is VISIBLE, never hidden — failing open is the
    // only safe default for a display gate over someone's own money.
    expect(isCapabilityVisible(capability as AdvancedCapability, 'simple')).toBe(true)
  })
})

describe('the mode is derived from profiles.simple_mode and nothing else', () => {
  it('true means Simple, false means Advanced', () => {
    expect(displayModeFrom(true)).toBe('simple')
    expect(displayModeFrom(false)).toBe('advanced')
  })

  it('round-trips', () => {
    expect(simpleModeFrom(displayModeFrom(true))).toBe(true)
    expect(simpleModeFrom(displayModeFrom(false))).toBe(false)
  })
})

describe('visibility', () => {
  it('hides every Advanced capability in Simple', () => {
    for (const c of ADVANCED_ONLY) expect(isCapabilityVisible(c, 'simple')).toBe(false)
  })

  it('shows every Advanced capability in Advanced', () => {
    for (const c of ADVANCED_ONLY) expect(isCapabilityVisible(c, 'advanced')).toBe(true)
  })
})

describe('mode never widens authorization', () => {
  it('needs all three to be true', () => {
    expect(canShow({ modeVisible: true, roleAllowed: true, entitled: true })).toBe(true)
  })

  it.each([
    ['a viewer in Advanced', { modeVisible: true, roleAllowed: false, entitled: true }],
    ['a Free user over the limit, in Advanced', { modeVisible: true, roleAllowed: true, entitled: false }],
    ['a viewer AND unentitled', { modeVisible: true, roleAllowed: false, entitled: false }],
  ])('%s still sees nothing', (_label, input) => {
    expect(canShow(input)).toBe(false)
  })

  it('Advanced cannot rescue a control the role forbids', () => {
    // The whole point: flipping the mode is not a privilege escalation.
    const asViewer = { roleAllowed: false, entitled: true }
    expect(canShow({ ...asViewer, modeVisible: false })).toBe(false)
    expect(canShow({ ...asViewer, modeVisible: true })).toBe(false)
  })

  it('Simple cannot bypass an entitlement either — it only ever hides', () => {
    expect(canShow({ modeVisible: false, roleAllowed: true, entitled: false })).toBe(false)
  })
})

describe('the Advanced TOOL routes (§ 7 redirect rule)', () => {
  it.each([
    ['/app/money/converter', '/app/money'],
    ['/app/money/statements', '/app/money'],
    ['/app/money/statements/import', '/app/money'],
    ['/app/money/statements/abc-123', '/app/money'],
    ['/app/money/acc-1/reconcile', '/app/money'],
  ])('%s redirects to %s', (pathname, parent) => {
    expect(advancedToolRouteFor(pathname)?.parent).toBe(parent)
  })

  it.each([
    '/app/money',
    '/app/money/acc-1',
    '/app/today',
    '/app/plans',
    '/app/plans/debt/acc-1',
    '/app/settings',
    '/app/documents',
  ])('%s is not a tool route', (pathname) => {
    expect(advancedToolRouteFor(pathname)).toBeNull()
  })

  it('every parent is itself reachable in Simple — otherwise the redirect loops', () => {
    for (const route of ADVANCED_TOOL_ROUTES) {
      expect(advancedToolRouteFor(route.parent)).toBeNull()
    }
  })

  it('an account id that merely CONTAINS "reconcile" is not a reconcile route', () => {
    expect(advancedToolRouteFor('/app/money/reconcile-fund')).toBeNull()
  })
})

describe('the own-record exception (§ 7)', () => {
  it('covers the debt contract detail page', () => {
    expect(isAdvancedRecordRoute('/app/plans/debt/acc-1')).toBe(true)
    expect(isAdvancedRecordRoute('/app/plans/debt/acc-1/')).toBe(true)
  })

  it('does not cover the Plans list, a goal, or anything else', () => {
    expect(isAdvancedRecordRoute('/app/plans')).toBe(false)
    expect(isAdvancedRecordRoute('/app/plans/goals/g-1')).toBe(false)
    expect(isAdvancedRecordRoute('/app/money/acc-1')).toBe(false)
  })

  it('is never also a tool route — a page cannot both redirect and stay', () => {
    expect(advancedToolRouteFor('/app/plans/debt/acc-1')).toBeNull()
  })
})
