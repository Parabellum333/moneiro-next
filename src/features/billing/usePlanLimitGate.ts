import { useState } from 'react'
import { useHouseholdRole } from '@/features/finance/useFinance'
import { useEntitlements } from './useEntitlements'
import { parseEntitlementLimitError } from './entitlementError'
import type { EntitlementFeature, EntitlementLimitType } from './entitlementError'
import type { PlanLimitDialogProps } from './components/PlanLimitDialog'

/** A real "manage your existing X" destination for every gated feature — the
 *  dialog never renders this action without one. */
const MANAGE_HREF: Record<EntitlementFeature, string> = {
  accounts: '/app/money',
  budgets: '/app/plans?tab=budget',
  recurring_rules: '/app/plans?tab=recurring',
  goals: '/app/plans?tab=goals',
  statement_imports: '/app/money/statements',
  receipt_ocr: '/app/documents',
}

type LimitField = 'accountsLimit' | 'budgetsLimit' | 'recurringRulesLimit' | 'goalsLimit' | 'statementImportsLimit' | 'receiptOcrLimit'

const LIMIT_FIELD: Record<EntitlementFeature, LimitField> = {
  accounts: 'accountsLimit',
  budgets: 'budgetsLimit',
  recurring_rules: 'recurringRulesLimit',
  goals: 'goalsLimit',
  statement_imports: 'statementImportsLimit',
  receipt_ocr: 'receiptOcrLimit',
}

interface DialogState {
  feature: EntitlementFeature
  limitType: EntitlementLimitType
  limit: number
  current: number | null
}

/**
 * Etapa 6A.3b — the one reusable gate every entitlement-limited flow shares.
 * It never decides anything on its own: `checkActiveCount` is a pure UX
 * shortcut against already-fetched list data (skips an obviously-impossible
 * request), and `handleError` is what actually matters — the server (6A.3a)
 * remains the sole authority, so every flow must call `handleError` from its
 * mutation's `onError` regardless of what the pre-check said, covering stale
 * cache, another tab, and real concurrency.
 */
export function usePlanLimitGate() {
  const entitlements = useEntitlements()
  const role = useHouseholdRole()
  const [state, setState] = useState<DialogState | null>(null)

  function limitFor(feature: EntitlementFeature): number | null {
    const data = entitlements.data
    if (!data) return null
    return data[LIMIT_FIELD[feature]]
  }

  /**
   * Client-side pre-check for the four active-count features (accounts,
   * budgets, recurring rules, goals) — reactivation must be checked exactly
   * like creation, so pass the count that WOULD be active if this row is
   * (re)activated minus itself, i.e. the count of every OTHER currently
   * active row. Returns true to proceed, false if the dialog was opened
   * instead. Deliberately not used for statement_imports/receipt_ocr — a
   * correct client-side "successful this UTC month" count isn't available
   * from already-fetched data, and 6A.3a's own scope note forbids adding an
   * RPC just to decorate a counter; those two rely on `handleError` alone.
   */
  function checkActiveCount(feature: EntitlementFeature, activeCount: number): boolean {
    const limit = limitFor(feature)
    if (limit === null) return true // Pro, or entitlements not loaded yet — the server stays authoritative regardless
    if (activeCount >= limit) {
      setState({ feature, limitType: 'active_count', limit, current: activeCount })
      return false
    }
    return true
  }

  /**
   * Call from every gated mutation's error path. Returns true when `error`
   * was this exact entitlement-limit rejection (and the dialog is now open,
   * with the server's own authoritative current/limit) — the caller should
   * skip its normal error handling in that case. Returns false for every
   * other error, which must keep using the existing handling unchanged.
   */
  function handleError(error: unknown): boolean {
    const parsed = parseEntitlementLimitError(error)
    if (!parsed) return false
    setState({
      feature: parsed.feature,
      limitType: parsed.limitType,
      limit: parsed.limit,
      current: parsed.current,
    })
    return true
  }

  const closeDialog = () => setState(null)

  const dialogProps: PlanLimitDialogProps | null = state
    ? {
        open: true,
        onClose: closeDialog,
        feature: state.feature,
        limitType: state.limitType,
        limit: state.limit,
        current: state.current,
        role: role.data,
        manageHref: MANAGE_HREF[state.feature],
      }
    : null

  return { checkActiveCount, handleError, dialogProps, closeDialog }
}
