import { fromMinorUnits, toMinorUnits } from '@/features/finance/money'

/**
 * The reconciliation balance identity — exact BigInt money, documented:
 *   calculated_closing = opening + Σ(signed reconciled movements)
 *   difference         = statement_closing − calculated_closing
 * The account is reconciled only when difference = 0. Pending/unconfirmed
 * movements and unresolved lines are reported separately (never hidden in the
 * difference).
 */

export interface ReconciliationInput {
  openingBalance: string
  /** Signed effects of the CONFIRMED reconciled transactions on the account. */
  confirmedMovements: string[]
  statementClosingBalance: string
  /** Signed effects of pending/unconfirmed movements (shown, not counted). */
  pendingMovements?: string[]
  /** Count of statement lines not yet matched/created/ignored. */
  unresolvedLineCount?: number
}

export interface ReconciliationResult {
  reconciledMovements: string
  calculatedClosingBalance: string
  /** statement_closing − calculated (may be negative). */
  difference: string
  balanced: boolean
  pendingTotal: string
  unresolvedLineCount: number
  /** True only when balanced AND every line is resolved. */
  canComplete: boolean
}

export function computeReconciliation(input: ReconciliationInput): ReconciliationResult {
  const opening = toMinorUnits(input.openingBalance)
  let movements = 0n
  for (const m of input.confirmedMovements) movements += toMinorUnits(m)
  const calculated = opening + movements
  const closing = toMinorUnits(input.statementClosingBalance)
  const difference = closing - calculated

  let pending = 0n
  for (const p of input.pendingMovements ?? []) pending += toMinorUnits(p)
  const unresolved = Math.max(0, input.unresolvedLineCount ?? 0)

  return {
    reconciledMovements: fromMinorUnits(movements),
    calculatedClosingBalance: fromMinorUnits(calculated),
    difference: fromMinorUnits(difference),
    balanced: difference === 0n,
    pendingTotal: fromMinorUnits(pending),
    unresolvedLineCount: unresolved,
    canComplete: difference === 0n && unresolved === 0,
  }
}
