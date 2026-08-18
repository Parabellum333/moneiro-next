import type { AlertTone } from '@/components/ui'
import type { SafeToSpendResult } from '@/features/planning/safeToSpend'

/**
 * Premium 1.0 Gate 8a — Today's local alerts.
 *
 * Every rule below is a deterministic comparison over values this household
 * already has: a Safe-to-Spend field the engine returned, or a count of open
 * occurrences already past their due date. There is no model, no score, no
 * prediction and no recommendation — an alert states a fact and points at the
 * existing screen where the user can act on it.
 *
 * `deriveTodayAlerts` is pure and total: same input, same output, no clock, no
 * locale, no formatting. Rendering (translation, money/date formatting) is the
 * component's job.
 */

export type TodayAlertId =
  | 'deficit'
  | 'overdue'
  | 'reservationsUncovered'
  | 'noSpendableAccount'
  | 'noIncomePlanned'

export interface TodayAlertAction {
  to: string
  labelKey: string
}

export interface TodayAlert {
  id: TodayAlertId
  tone: AlertTone
  titleKey: string
  bodyKey: string
  /** Present only for the alerts whose copy interpolates a count. */
  count?: number
  /** A money value in `currency`, exact decimal string — never converted. */
  amount?: string
  currency?: string
  /** The Safe-to-Spend horizon end (`YYYY-MM-DD`), when the copy names it. */
  date?: string
  action: TodayAlertAction
}

export interface TodayAlertInput {
  /** False for a brand-new household — Today shows its onboarding branch
   *  instead, and firing "nothing is set up" alerts there would be noise. */
  hasAccounts: boolean
  /** The household base currency; `null` while the profile is unavailable. */
  baseCurrency: string | null
  /** The engine's own result. `undefined` while loading or on failure. */
  result: SafeToSpendResult | undefined
  /** Open expense occurrences whose effective status is `overdue`. */
  overdueCount: number
  /** First open income occurrence at/after today, or `null`. */
  nextIncomeDueDate: string | null
}

/** The engine returns money as scale-4 decimal strings; "nothing" is exactly this. */
const ZERO = '0.0000'

/**
 * Severity order, most severe first — the array order IS the render order, so
 * a danger alert can never be pushed below an informational one.
 */
export function deriveTodayAlerts(input: TodayAlertInput): TodayAlert[] {
  const { hasAccounts, baseCurrency, result, overdueCount, nextIncomeDueDate } = input
  if (!hasAccounts || !baseCurrency || !result) return []

  const alerts: TodayAlert[] = []

  // 1. The engine clamped Safe-to-Spend at zero and reported a shortfall.
  if (result.deficit !== ZERO) {
    alerts.push({
      id: 'deficit',
      tone: 'danger',
      titleKey: 'money:today.alertDeficitTitle',
      bodyKey: 'money:today.alertDeficitBody',
      amount: result.deficit,
      currency: baseCurrency,
      date: result.horizonEnd,
      action: { to: '/app/plans?tab=budget', labelKey: 'money:today.alertGoToBudget' },
    })
  }

  // 2. Open, planned occurrences already past their due date.
  if (overdueCount > 0) {
    alerts.push({
      id: 'overdue',
      tone: 'warning',
      titleKey: 'money:today.alertOverdueTitle',
      bodyKey: 'money:today.alertOverdueBody',
      count: overdueCount,
      action: { to: '/app/plans?tab=recurring', labelKey: 'money:today.alertGoToRecurring' },
    })
  }

  // 3. Goal reservations that exceed the balance of the account holding them.
  if (result.reservationsUncovered !== ZERO) {
    alerts.push({
      id: 'reservationsUncovered',
      tone: 'warning',
      titleKey: 'money:today.alertReservedTitle',
      bodyKey: 'money:today.alertReservedBody',
      amount: result.reservationsUncovered,
      currency: baseCurrency,
      action: { to: '/app/plans?tab=goals', labelKey: 'money:today.alertGoToGoals' },
    })
  }

  // 4. Essential data missing: no base-currency account is spendable, so the
  //    calculation starts from zero.
  if (result.availableBalance === ZERO) {
    alerts.push({
      id: 'noSpendableAccount',
      tone: 'info',
      titleKey: 'money:today.alertNoSpendableTitle',
      bodyKey: 'money:today.alertNoSpendableBody',
      action: { to: '/app/money', labelKey: 'money:today.alertGoToAccounts' },
    })
  }

  // 5. Essential data missing: no planned income, so the horizon fell back to
  //    30 days (the engine's own `usedThirtyDayFallback`).
  if (nextIncomeDueDate === null) {
    alerts.push({
      id: 'noIncomePlanned',
      tone: 'info',
      titleKey: 'money:today.alertNoIncomeTitle',
      bodyKey: 'money:today.alertNoIncomeBody',
      action: { to: '/app/plans?tab=recurring', labelKey: 'money:today.alertGoToRecurring' },
    })
  }

  return alerts
}
