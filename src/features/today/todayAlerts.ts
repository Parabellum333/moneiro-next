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
  | 'dueSoon'
  | 'forecastNegative'
  | 'negativeAccount'
  | 'budgetOver'
  | 'budgetNear'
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
  /**
   * Track C, CI-A1 — unpaid outflows (bills, debt instalments) due from today
   * through `BILL_ALERT_DAYS` ahead, from the bill calendar. Optional so
   * callers without the calendar keep the previous alert set.
   */
  dueSoonCount?: number
  /**
   * Track C, CI-A3 — the earliest day the projected spendable balance goes
   * below zero, from the cash-flow forecast (any currency), or null.
   */
  shortfall?: { currency: string; date: string; balance: string } | null
  /** Track C, CI-A7 — active asset accounts with a balance below zero. */
  negativeAccountCount?: number
  /** Track C, CI-A7 — this month's budget categories over / near their plan. */
  budgetOverCount?: number
  budgetNearCount?: number
}

/** The engine returns money as scale-4 decimal strings; "nothing" is exactly this. */
const ZERO = '0.0000'

/**
 * Severity order, most severe first — the array order IS the render order, so
 * a danger alert can never be pushed below an informational one.
 */
export function deriveTodayAlerts(input: TodayAlertInput): TodayAlert[] {
  const { hasAccounts, baseCurrency, result, overdueCount, nextIncomeDueDate, dueSoonCount = 0, shortfall = null } =
    input
  const { negativeAccountCount = 0, budgetOverCount = 0, budgetNearCount = 0 } =
    input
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

  // 2c. Track C, CI-A7 — an asset account already below zero.
  if (negativeAccountCount > 0) {
    alerts.push({
      id: 'negativeAccount',
      tone: 'warning',
      titleKey: 'money:today.alertNegativeAccountTitle',
      bodyKey: 'money:today.alertNegativeAccountBody',
      count: negativeAccountCount,
      action: { to: '/app/money', labelKey: 'money:today.alertGoToAccounts' },
    })
  }

  // 2d. Track C, CI-A7 — budget categories already over their plan.
  if (budgetOverCount > 0) {
    alerts.push({
      id: 'budgetOver',
      tone: 'warning',
      titleKey: 'money:today.alertBudgetOverTitle',
      bodyKey: 'money:today.alertBudgetOverBody',
      count: budgetOverCount,
      action: { to: '/app/plans?tab=budget', labelKey: 'money:today.alertGoToBudget' },
    })
  }

  // 3a. Track C, CI-A3 — the projected balance goes negative on a known day.
  if (shortfall) {
    alerts.push({
      id: 'forecastNegative',
      tone: 'warning',
      titleKey: 'money:today.alertForecastTitle',
      bodyKey: 'money:today.alertForecastBody',
      amount: shortfall.balance,
      currency: shortfall.currency,
      date: shortfall.date,
      action: { to: '/app/plans?tab=calendar', labelKey: 'money:today.alertGoToCalendar' },
    })
  }

  // 3b. Track C, CI-A1 — scheduled outflows due within the next few days.
  if (dueSoonCount > 0) {
    alerts.push({
      id: 'dueSoon',
      tone: 'info',
      titleKey: 'money:today.alertDueSoonTitle',
      bodyKey: 'money:today.alertDueSoonBody',
      count: dueSoonCount,
      action: { to: '/app/plans?tab=calendar', labelKey: 'money:today.alertGoToCalendar' },
    })
  }

  // 3c. Track C, CI-A7 — budget categories at 80% or more of their plan.
  if (budgetNearCount > 0) {
    alerts.push({
      id: 'budgetNear',
      tone: 'info',
      titleKey: 'money:today.alertBudgetNearTitle',
      bodyKey: 'money:today.alertBudgetNearBody',
      count: budgetNearCount,
      action: { to: '/app/plans?tab=budget', labelKey: 'money:today.alertGoToBudget' },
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
