/**
 * Track C, CI-C8 — which Plans tabs a person shows.
 *
 * A pure display preference, per browser and household: hiding a tab never
 * hides data or stops a calculation (Safe-to-Spend, the forecast and alerts
 * keep using debts, budgets and goals), and a hidden tab still opens when a
 * link points at it. Overview and Calendar are always shown.
 */

export const PLANS_TABS = ['overview', 'calendar', 'recurring', 'budget', 'debts', 'goals', 'savings'] as const
export type PlansTab = (typeof PLANS_TABS)[number]

export const HIDEABLE_PLANS_TABS: readonly PlansTab[] = ['recurring', 'budget', 'debts', 'goals', 'savings']

const PREFIX = 'moneiro.plans-hidden-tabs.v1.'

export interface TabStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function browserStorage(): TabStorage | null {
  try {
    return typeof window === 'undefined' ? null : (window.localStorage ?? null)
  } catch {
    return null
  }
}

export function readHiddenTabs(
  householdId: string | null | undefined,
  storage: TabStorage | null = browserStorage(),
): Set<PlansTab> {
  if (!householdId || !storage) return new Set()
  try {
    const parsed: unknown = JSON.parse(storage.getItem(`${PREFIX}${householdId}`) ?? '[]')
    return new Set(
      Array.isArray(parsed)
        ? parsed.filter((v): v is PlansTab => HIDEABLE_PLANS_TABS.includes(v as PlansTab))
        : [],
    )
  } catch {
    return new Set()
  }
}

export function writeHiddenTabs(
  householdId: string,
  hidden: Set<PlansTab>,
  storage: TabStorage | null = browserStorage(),
): void {
  if (!storage) return
  try {
    storage.setItem(`${PREFIX}${householdId}`, JSON.stringify([...hidden]))
  } catch {
    // Storage unavailable: the choice lasts for this session only.
  }
}

/** Tabs to render: every tab not hidden, plus the active one even if hidden. */
export function visibleTabs(hidden: ReadonlySet<PlansTab>, active: PlansTab): PlansTab[] {
  return PLANS_TABS.filter((tab) => tab === active || !hidden.has(tab))
}
