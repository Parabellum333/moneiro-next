import type { BillingPeriod } from './checkoutService'

/**
 * Etapa 6B.3a Phase 1 — Lemon Squeezy Test Mode Pro variant prices, manually
 * verified against the dashboard: monthly variant 1928791 = $5.99/month,
 * annual variant 1928758 = $49.99/year. Displayed only as a courtesy label
 * in Settings (`PlanSection.tsx`) and on the public `/pricing` page —
 * neither ever sends this value to `checkout-create`, which resolves the
 * real variant/price from `billingPeriod` alone, server-side.
 */
export const PRO_PRICE_USD: Record<BillingPeriod, number> = { monthly: 5.99, annual: 49.99 }

/**
 * Etapa 8B — the Free-plan limits, exactly as `get_household_entitlements()`
 * returns them (`supabase/migrations/20260730082335_billing_entitlements_foundation.sql`,
 * the `case when v_plan = 'pro' then null else <n> end` block). This is the
 * ONLY static mirror of those numbers in the frontend — `PlanSection.tsx`
 * itself never uses this; it reads the live, authoritative value per
 * household from that same RPC. This file exists solely so the public
 * `/pricing` page (which has no household/session to query) can display the
 * real numbers without a second, independently-drifting copy. If the SQL
 * function's own limits ever change, this object must change with it.
 */
export const FREE_PLAN_LIMITS = {
  accounts: 3,
  budgets: 5,
  recurringRules: 5,
  goals: 3,
  statementImportsPerMonth: 1,
  receiptOcrPerMonth: 10,
} as const
