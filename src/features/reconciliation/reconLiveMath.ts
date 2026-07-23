import { toMinorUnits } from '@/features/finance/money'
import { computeReconciliation } from './domain/reconciliationMath'
import type { ReconciliationResult } from './domain/reconciliationMath'
import type {
  AccountReconciliationRow,
  BankStatementLineRow,
  StatementMatchRow,
  TransactionEffectRow,
} from '@/lib/supabase/database.types'

/**
 * Live reconciliation summary — mirrors complete_account_reconciliation exactly:
 *   movements   = Σ sign(effect) · allocated_amount over CONFIRMED matches on the
 *                 account (scoped to the import, if any)
 *   calculated  = opening + movements
 *   difference  = closing − calculated
 * Proposed (unconfirmed) matches are surfaced as pending, never counted. When the
 * reconciliation is tied to an import, unresolved rows block completion.
 */

export function computeLiveReconciliation(
  reconciliation: AccountReconciliationRow,
  matches: StatementMatchRow[],
  effects: TransactionEffectRow[],
  lines: BankStatementLineRow[],
): ReconciliationResult {
  const accountId = reconciliation.account_id
  const importId = reconciliation.import_id

  const effectByKey = new Map<string, string>()
  for (const e of effects) {
    if (e.transaction_id && e.account_id && e.effect != null) {
      effectByKey.set(`${e.transaction_id}|${e.account_id}`, String(e.effect))
    }
  }
  const importOfLine = new Map(lines.map((l) => [l.id, l.import_id]))

  const confirmedMovements: string[] = []
  const pendingMovements: string[] = []
  for (const m of matches) {
    if (m.account_id !== accountId) continue
    if (importId != null && importOfLine.get(m.statement_line_id) !== importId) continue
    const effect = effectByKey.get(`${m.transaction_id}|${m.account_id}`)
    if (effect == null) continue
    const signed = applySign(effect, String(m.allocated_amount))
    if (m.status === 'confirmed') confirmedMovements.push(signed)
    else if (m.status === 'proposed') pendingMovements.push(signed)
  }

  let unresolvedLineCount = 0
  if (importId != null) {
    unresolvedLineCount = lines.filter(
      (l) => l.import_id === importId && !l.is_archived && (l.status === 'unmatched' || l.status === 'suggested'),
    ).length
  }

  return computeReconciliation({
    openingBalance: String(reconciliation.statement_opening_balance),
    confirmedMovements,
    statementClosingBalance: String(reconciliation.statement_closing_balance),
    pendingMovements,
    unresolvedLineCount,
  })
}

/** Applies the effect's sign to a positive allocation magnitude. */
function applySign(effect: string, allocation: string): string {
  const sign = toMinorUnits(effect)
  const magnitude = allocation.startsWith('-') ? allocation.slice(1) : allocation
  if (sign < 0n) return `-${magnitude}`
  if (sign === 0n) return '0'
  return magnitude
}
