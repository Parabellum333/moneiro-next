import type { CategoryView } from '@/features/finance/model'
import type { SavingsGoalView } from '@/features/planning/model'
import type { EssentialSpendState } from '@/features/planning/useEssentialSpend'

/**
 * Premium 1.0 Gate 9b-e-d-b — static fixtures for the emergency-fund preview.
 *
 * Dev-only, and only ever imported by the `/dev/app-shell/:context?` harness,
 * which is itself gated behind `import.meta.env.DEV || VITE_E2E` — so none of
 * this reaches a production bundle.
 *
 * These are FIXTURES, not a second implementation. They supply the totals the
 * aggregate would have returned, and the REAL `computeEmergencyFund()` inside
 * the REAL `EmergencyFundView` derives every figure from them. Nothing here
 * computes an average, a target, a deficit or months of cover; if it did, a
 * preview could look correct while the product was wrong.
 */

export const EMERGENCY_SCENARIOS = [
  'emergency-healthy',
  'emergency-funded',
  'emergency-insufficient',
  'emergency-loading',
  'emergency-error',
  'emergency-stale-error',
  'emergency-pending',
  'emergency-unconverted',
  'emergency-currency-mismatch',
  'emergency-mismatch-complex',
  'emergency-zero-decimal',
  'emergency-large-amounts',
  'emergency-six-month-window',
  'emergency-twelve-months-cover',
  'emergency-readonly',
  'emergency-categories',
] as const

export type EmergencyScenario = (typeof EMERGENCY_SCENARIOS)[number]

export function isEmergencyScenario(value: string | undefined): value is EmergencyScenario {
  return EMERGENCY_SCENARIOS.includes(value as EmergencyScenario)
}

export const EMERGENCY_SCENARIO_LABEL: Record<EmergencyScenario, string> = {
  'emergency-healthy': 'Emergency: real recommendation',
  'emergency-funded': 'Emergency: target already met',
  'emergency-insufficient': 'Emergency: no cleared history',
  'emergency-loading': 'Emergency: loading',
  'emergency-error': 'Emergency: summary failed',
  'emergency-stale-error': 'Emergency: refresh failed',
  'emergency-pending': 'Emergency: pending excluded',
  'emergency-unconverted': 'Emergency: unconverted rows',
  'emergency-currency-mismatch': 'Emergency: incompatible currency',
  'emergency-mismatch-complex': 'Emergency: mismatch + pending',
  'emergency-zero-decimal': 'Emergency: zero-decimal currency',
  'emergency-large-amounts': 'Emergency: very large amounts',
  'emergency-six-month-window': 'Emergency: six-month window',
  'emergency-twelve-months-cover': 'Emergency: twelve months of cover',
  'emergency-readonly': 'Emergency: read-only member',
  'emergency-categories': 'Emergency: manage categories',
}

/* ---------------------------------------------------------------- categories */

const category = (
  id: string,
  name: string,
  isEssential: boolean,
  isArchived = false,
): CategoryView => ({
  id,
  key: null,
  name,
  kind: 'expense',
  is_default: false,
  is_essential: isEssential,
  is_archived: isArchived,
})

const CATEGORIES: CategoryView[] = [
  category('cat-groceries', 'Alimente', true),
  category('cat-housing', 'Locuință', true),
  category('cat-utilities', 'Utilități', true),
  category('cat-transport', 'Transport', true),
  category('cat-dining', 'Restaurante', false),
  category('cat-fun', 'Divertisment', false),
  category('cat-gifts', 'Cadouri', false),
  // Archived: the view filters it out, so its presence proves the filter.
  category('cat-old', 'Categorie arhivată', true, true),
]

/* --------------------------------------------------------------------- goals */

const goal = (over: Partial<SavingsGoalView> = {}): SavingsGoalView => ({
  id: 'goal-emergency',
  household_id: 'hh-preview',
  title: 'Fond de urgență',
  goal_type: 'emergency_fund',
  currency: 'RON',
  target_amount: '30000.0000',
  target_date: null,
  priority: 'high',
  funding_mode: 'virtual_reserve',
  linked_account_id: 'acc-savings',
  status: 'active',
  include_in_safe_to_spend: false,
  emergency_months: 6,
  note: null,
  ...over,
})

/* ------------------------------------------------------------------ summaries */

const WINDOW_3 = { since: '2026-05-20', until: '2026-08-19', months: 3 }
const WINDOW_6 = { since: '2026-02-20', until: '2026-08-19', months: 6 }

interface Summary {
  baseCurrency: string
  clearedTotal: string
  pendingTotal: string
  clearedCount: number
  pendingCount: number
  unconvertedCount: number
  since: string
  until: string
}

const summary = (over: Partial<Summary> = {}): Summary => ({
  baseCurrency: 'RON',
  // 3 months of real essential spending: the average works out to 4 200/month.
  clearedTotal: '12600.0000',
  pendingTotal: '0.0000',
  clearedCount: 187,
  pendingCount: 0,
  unconvertedCount: 0,
  since: WINDOW_3.since,
  until: WINDOW_3.until,
  ...over,
})

const spendState = (over: Partial<EssentialSpendState> = {}): EssentialSpendState => ({
  data: summary(),
  window: WINDOW_3,
  isLoading: false,
  isError: false,
  isStaleError: false,
  error: null,
  refetch: () => undefined,
  ...over,
})

export interface EmergencyFixture {
  goal: SavingsGoalView
  /** The goal's real current amount, in `goal.currency`. */
  current: string
  canWrite: boolean
  spend: EssentialSpendState
  categories: CategoryView[]
  /** The real route this preview stands in for. */
  routeUnderTest: string
  /** What the capture is meant to show, in one line. */
  note: string
}

const base: Omit<EmergencyFixture, 'note'> = {
  goal: goal(),
  current: '9000.0000',
  canWrite: true,
  spend: spendState(),
  categories: CATEGORIES,
  routeUnderTest: '/app/planning/goals/goal-emergency',
}

const FIXTURES: Record<EmergencyScenario, EmergencyFixture> = {
  'emergency-healthy': {
    ...base,
    note: '187 cleared rows aggregated in the database — far past the old 100-row cap.',
  },

  'emergency-funded': {
    ...base,
    current: '30000.0000',
    note: 'Target met: the deficit clamps to zero rather than going negative.',
  },

  'emergency-insufficient': {
    ...base,
    current: '0.0000',
    spend: spendState({ data: summary({ clearedTotal: '0.0000', clearedCount: 0 }) }),
    note: 'No cleared essential spending in the window — the manual field is the answer, not a fabricated average.',
  },

  'emergency-loading': {
    ...base,
    spend: spendState({ data: null, isLoading: true }),
    note: 'Loading. Critically, this does NOT say "insufficient history" — the old code could not tell the two apart.',
  },

  'emergency-error': {
    ...base,
    spend: spendState({
      data: null,
      isLoading: false,
      isError: true,
      error: new Error('summary failed'),
    }),
    note: 'The read failed. No figure is shown at all: a zero here would be a fabricated recommendation.',
  },

  'emergency-stale-error': {
    ...base,
    spend: spendState({ isStaleError: true, error: new Error('refresh failed') }),
    note: 'A refresh failed while real figures were on screen. They stay, flagged as not-newest — not as wrong.',
  },

  'emergency-pending': {
    ...base,
    spend: spendState({
      data: summary({ pendingTotal: '1850.0000', pendingCount: 4 }),
    }),
    note: 'Pending essential spend is reported on its own line and never enters the average.',
  },

  'emergency-unconverted': {
    ...base,
    spend: spendState({
      data: summary({ unconvertedCount: 6, clearedCount: 181 }),
    }),
    note: 'Six rows have no known base amount. They are disclosed and counted — never summed as zero.',
  },

  'emergency-currency-mismatch': {
    ...base,
    goal: goal({ currency: 'EUR', title: 'Fond de urgență (vechi)' }),
    current: '4000.0000',
    note: 'A legacy EUR goal against a RON household. No deficit, no progress, no months of cover — and the goal is untouched.',
  },

  'emergency-mismatch-complex': {
    ...base,
    goal: goal({ currency: 'EUR', emergency_months: 9 }),
    current: '4000.0000',
    spend: spendState({
      data: summary({ pendingTotal: '1850.0000', pendingCount: 4, unconvertedCount: 6 }),
    }),
    note: 'The incompatible-currency state stacked with pending and unconverted disclosures.',
  },

  'emergency-zero-decimal': {
    ...base,
    goal: goal({ currency: 'JPY', target_amount: '3000000' }),
    current: '900000',
    spend: spendState({
      data: summary({ baseCurrency: 'JPY', clearedTotal: '1260000.0000' }),
    }),
    note: 'A zero-decimal currency: the average rounds to whole units, and the goal currency agrees with the base.',
  },

  'emergency-large-amounts': {
    ...base,
    current: '48000000.0000',
    spend: spendState({
      data: summary({ clearedTotal: '123456789.0000', clearedCount: 4211 }),
    }),
    note: 'Very large exact amounts — layout under pressure, and no float anywhere in the arithmetic.',
  },

  'emergency-six-month-window': {
    ...base,
    spend: spendState({
      window: WINDOW_6,
      data: summary({ clearedTotal: '25200.0000', clearedCount: 371, ...WINDOW_6 }),
    }),
    note: 'A six-month window: the divisor comes from the window itself, so the average stays 4 200.',
  },

  'emergency-twelve-months-cover': {
    ...base,
    goal: goal({ emergency_months: 12 }),
    note: 'Twelve months of cover — the badge pluralises with "de" in Romanian.',
  },

  'emergency-readonly': {
    ...base,
    canWrite: false,
    note: 'A read-only member: no manual override and no category management, but the full recommendation.',
  },

  'emergency-categories': {
    ...base,
    note: 'The essential-category manager. The archived category is absent because the view filters it.',
  },
}

export function emergencyFixtureFor(scenario: EmergencyScenario): EmergencyFixture {
  return FIXTURES[scenario]
}
