import type { ProfileRow } from '@/lib/supabase/database.types'

/**
 * Premium 1.0 Gate 12-b — fixtures for the Simple/Advanced preview.
 *
 * Same discipline as every other fixture file in this directory: nothing here
 * computes a balance, a total or a payoff. The mode is a PRESENTATION axis, so
 * a fixture that derived a different number per mode could make a preview look
 * right while the product was wrong — which is exactly the failure this gate
 * exists to make impossible.
 */

export const MODE_SCENARIOS = [
  // The control itself.
  'mode-settings-simple',
  'mode-settings-advanced',
  'mode-onboarding-simple',
  'mode-onboarding-advanced',
  // Switching, in both directions.
  'mode-switch-to-advanced',
  'mode-switch-to-simple',
  // § 7's two route behaviours.
  'mode-deeplink-redirect',
  'mode-record-readonly',
  // The composition rule: mode × role × plan.
  'mode-simple-viewer',
  'mode-advanced-viewer',
  'mode-simple-free',
  'mode-simple-pro',
  // The data-visibility invariants — the things Simple may never hide.
  'mode-simple-active-debt',
  'mode-simple-advanced-data',
  'mode-simple-negative-balance',
  'mode-simple-incomplete-reconciliation',
  'mode-simple-narrowed-list',
  // Surface states.
  'mode-loading',
  'mode-error',
] as const

export type ModeScenario = (typeof MODE_SCENARIOS)[number]

export const MODE_SCENARIO_NOTES: Record<ModeScenario, string> = {
  'mode-settings-simple': 'Settings: the control, Simple selected',
  'mode-settings-advanced': 'Settings: the control, Advanced selected',
  'mode-onboarding-simple': 'Onboarding step 3: Simple, with its preview',
  'mode-onboarding-advanced': 'Onboarding step 3: Advanced, with its preview',
  'mode-switch-to-advanced': 'Switching Simple → Advanced',
  'mode-switch-to-simple': 'Switching Advanced → Simple',
  'mode-deeplink-redirect': 'An Advanced tool route, reached in Simple',
  'mode-record-readonly': 'The reader’s own debt contract, read-only in Simple',
  'mode-simple-viewer': 'Simple + viewer: no write control from either axis',
  'mode-advanced-viewer': 'Advanced + viewer: still no write control',
  'mode-simple-free': 'Simple on the Free plan',
  'mode-simple-pro': 'Simple on Pro — the same screen',
  'mode-simple-active-debt': 'Simple: an active debt, its balance and its due date',
  'mode-simple-advanced-data': 'Simple: a strategy configured in Advanced, shown as fact',
  'mode-simple-negative-balance': 'Simple: a negative balance is never hidden',
  'mode-simple-incomplete-reconciliation': 'Simple: an unfinished reconciliation still signals',
  'mode-simple-narrowed-list': 'Simple: a narrowed list is not an empty household',
  'mode-loading': 'Loading',
  'mode-error': 'The save failed',
}

export function isModeScenario(value: string | undefined): value is ModeScenario {
  return (MODE_SCENARIOS as readonly string[]).includes(value ?? '')
}

/** Which scenarios put the profile in Simple. */
const SIMPLE: ReadonlySet<string> = new Set<string>([
  'mode-settings-simple',
  'mode-onboarding-simple',
  'mode-switch-to-advanced',
  'mode-deeplink-redirect',
  'mode-record-readonly',
  'mode-simple-viewer',
  'mode-simple-free',
  'mode-simple-pro',
  'mode-simple-active-debt',
  'mode-simple-advanced-data',
  'mode-simple-negative-balance',
  'mode-simple-incomplete-reconciliation',
  'mode-simple-narrowed-list',
  'mode-error',
])

export function simpleModeFor(scenario: ModeScenario): boolean {
  return SIMPLE.has(scenario)
}

/**
 * The profile the harness seeds into the query cache, so the REAL
 * `useDisplayMode` runs against real data rather than a mocked hook. Every
 * field other than `simple_mode` is identical across scenarios — the whole
 * point is that only the mode differs.
 */
export function profileFixture(scenario: ModeScenario): ProfileRow {
  return {
    id: 'dev-preview-user',
    display_name: 'Ana',
    country_code: 'RO',
    fiscal_residence_country_code: 'RO',
    locale: 'ro',
    base_currency: 'RON',
    timezone: 'Europe/Bucharest',
    simple_mode: simpleModeFor(scenario),
    onboarding_completed: true,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  }
}

/** Viewer scenarios, for the mode × role composition captures. */
export function canWriteFor(scenario: ModeScenario): boolean {
  return scenario !== 'mode-simple-viewer' && scenario !== 'mode-advanced-viewer'
}
