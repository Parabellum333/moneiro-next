import type { BankStatementLineRow, StatementMatchRow, TransactionEffectRow } from '@/lib/supabase/database.types'
import type { TransactionView } from '@/features/finance/model'
import type { MatchCandidate, MatchLine } from './domain/statementMatchingEngine'

/**
 * Adapters between the stored rows and the deterministic matching engine. Money
 * columns arrive as strings (selected with ::text) though the generated types
 * say number, so they are coerced through String().
 */

export function lineToMatchLine(line: BankStatementLineRow): MatchLine {
  return {
    account_id: line.account_id,
    currency: line.currency,
    balance_delta: String(line.balance_delta),
    booking_date: line.booking_date,
    description: line.description,
    merchant: line.merchant,
    external_id: line.external_id,
    reference: line.reference,
  }
}

/** Builds engine candidates from account effects, enriched with transaction text. */
export function buildCandidates(
  effects: TransactionEffectRow[],
  transactions: TransactionView[],
  matches: StatementMatchRow[],
): MatchCandidate[] {
  const txById = new Map(transactions.map((t) => [t.id, t]))
  const reconciled = new Set(
    matches.filter((m) => m.status === 'confirmed').map((m) => m.transaction_id),
  )
  const candidates: MatchCandidate[] = []
  for (const e of effects) {
    if (!e.transaction_id || !e.account_id || !e.currency || e.effect == null) continue
    const tx = txById.get(e.transaction_id)
    candidates.push({
      transaction_id: e.transaction_id,
      account_id: e.account_id,
      currency: e.currency,
      effect: String(e.effect),
      occurred_at: e.occurred_at ?? tx?.occurred_at ?? '',
      description: tx?.description ?? null,
      merchant: tx?.merchant ?? null,
      already_reconciled: reconciled.has(e.transaction_id),
    })
  }
  return candidates
}
