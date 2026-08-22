/**
 * Premium 1.0 Gate 12-b — the display-mode contract.
 *
 * Simple and Advanced are PRESENTATION LEVELS over one product, never two
 * financial engines. Nothing in this file is allowed to reach a calculator, a
 * query key, an RPC argument, or an authorization check — and a structural test
 * (`displayModeIsolation.test.ts`) fails the build if it ever does.
 *
 * The capability list below is a transcription of the matrix in
 * `docs/premium-product-contract.md` § 6, OWNER APPROVED at Gate 3a
 * (2026-08-13) and explicitly not reopened by Gate 12. Every entry cites the
 * matrix row it comes from. Adding a capability that § 6 does not name is a
 * contract change, not an implementation detail — `displayModeContract.test.ts`
 * asserts the list against the approved rows so drift fails a test rather than
 * shipping.
 */

export type DisplayMode = 'simple' | 'advanced'

/**
 * `profiles.simple_mode` is the single canonical source (owner decision 3).
 * It is `not null default false`, so a profile always resolves to a mode and
 * there is no third "unknown" state to render.
 */
export function displayModeFrom(simpleMode: boolean): DisplayMode {
  return simpleMode ? 'simple' : 'advanced'
}

export function simpleModeFrom(mode: DisplayMode): boolean {
  return mode === 'simple'
}

/**
 * Every capability § 6 marks Advanced-only, keyed by the matrix row.
 *
 * What is deliberately NOT here is as much a part of the contract as what is:
 * accounts, the account ledger, transactions and their filters, simple
 * transfers, basic budgets, basic recurring rules, goals, receipts, the debt
 * account and its balance, recording a debt payment, viewing savings, adding a
 * category, Reports' overview, Ask Moneiro and all of Settings stay visible in
 * both modes.
 */
export const ADVANCED_ONLY = [
  /** § 6 "Transfers — cross-currency with manual rate override". */
  'fx.rateSourceChoice',
  /** § 6 "FX converter (multi-source, manual rate)" — the full page. */
  'fx.converterPage',
  /** § 6 "Budgets … + archived-period history, advanced allocation tuning". */
  'budget.archivedPeriods',
  /** § 6 "Recurring … + goal-contribution linking". */
  'recurring.goalLinking',
  /** § 6 "Recurring … + `include_in_safe_to_spend` toggle". */
  'recurring.safeToSpendToggle',
  /** § 6 "Debts … + payoff-strategy ordering". */
  'debt.payoffStrategy',
  /** § 6 "Debts … + APR/contract editing". */
  'debt.contractEditing',
  /** § 6 "Debts … + card-charge recording". */
  'debt.cardCharge',
  /** § 6 "Savings … + payoff/contribution simulator". */
  'savings.simulator',
  /** § 6 "Savings … + rate-change history". */
  'savings.rateHistory',
  /** § 6 "Statements import / Reconciliation — hidden from primary nav". */
  'statements.nav',
  'reconciliation.nav',
  /** § 6 "Categories management … + archive management UI". */
  'category.archiveManagement',
  /** § 6 "Reports — detailed filters, comparisons, Excel export". */
  'reports.advanced',
] as const

export type AdvancedCapability = (typeof ADVANCED_ONLY)[number]

const ADVANCED_ONLY_SET: ReadonlySet<string> = new Set(ADVANCED_ONLY)

/**
 * Whether a capability's CONTROL is shown. This is a display answer only:
 * a `true` here still has to pass `roleAllowed && entitled` before anything
 * renders (see `canShow`), and a `false` never implies "not allowed to".
 */
export function isCapabilityVisible(
  capability: AdvancedCapability,
  mode: DisplayMode,
): boolean {
  if (!ADVANCED_ONLY_SET.has(capability)) return true
  return mode === 'advanced'
}

/**
 * The one composition rule for every mode-aware control in the app.
 *
 * Mode is the WEAKEST of the three and is checked first only because it is the
 * cheapest; it can never widen `roleAllowed` or `entitled`. Switching to
 * Advanced reveals a control exactly when the other two already permitted it —
 * which is why a viewer sees no write control in either mode.
 */
export function canShow(input: {
  modeVisible: boolean
  roleAllowed: boolean
  entitled: boolean
}): boolean {
  return input.modeVisible && input.roleAllowed && input.entitled
}

/* ------------------------------------------------------------------ routes */

/**
 * § 7's Advanced TOOL routes: reached in Simple, they redirect to the parent
 * section with an explanatory message and a one-tap switch. The parent is
 * always a section the user can already see, so the redirect can never land
 * somewhere that redirects again.
 */
export const ADVANCED_TOOL_ROUTES: ReadonlyArray<{
  /** Matched against `location.pathname`. */
  match: RegExp
  parent: string
  capability: AdvancedCapability
}> = [
  { match: /^\/app\/money\/converter\/?$/, parent: '/app/money', capability: 'fx.converterPage' },
  { match: /^\/app\/money\/statements(\/.*)?$/, parent: '/app/money', capability: 'statements.nav' },
  {
    match: /^\/app\/money\/[^/]+\/reconcile\/?$/,
    parent: '/app/money',
    capability: 'reconciliation.nav',
  },
]

/**
 * § 7's justified exception: a detail page for the user's OWN existing record.
 * It renders read-only rather than redirecting, because bouncing someone away
 * from their own debt contract reads as data loss even though nothing was
 * deleted. All five approved conditions apply — in particular the Advanced
 * actions are hidden with a visible reason, and authorization is unchanged.
 */
export const ADVANCED_RECORD_ROUTES: ReadonlyArray<RegExp> = [
  /^\/app\/plans\/debt\/[^/]+\/?$/,
]

export function advancedToolRouteFor(pathname: string) {
  return ADVANCED_TOOL_ROUTES.find((route) => route.match.test(pathname)) ?? null
}

export function isAdvancedRecordRoute(pathname: string): boolean {
  return ADVANCED_RECORD_ROUTES.some((r) => r.test(pathname))
}
