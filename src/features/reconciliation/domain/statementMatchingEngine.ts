import { fromMinorUnits, toMinorUnits } from '@/features/finance/money'
import { daysBetween } from '@/features/finance/interestEstimate'
import { amountSign } from './transactionEffect'

/**
 * Deterministic, explainable statement-matching — NO AI, NO float money. A
 * candidate is eligible only if it is on the same account, in the same currency,
 * with a compatible sign. The score is a reproducible sum of explainable factors
 * (exact amount, date closeness, external/reference id, normalized text, a
 * penalty for an already-reconciled transaction). It never confirms a match;
 * confirmation is a separate, explicit user action.
 */

export interface MatchLine {
  account_id: string
  currency: string
  /** Normalized Moneiro-sign delta (decimal string). */
  balance_delta: string
  booking_date: string // YYYY-MM-DD
  description?: string | null
  merchant?: string | null
  external_id?: string | null
  reference?: string | null
}

export interface MatchCandidate {
  transaction_id: string
  account_id: string
  currency: string
  /** Signed effect of the transaction on this account (decimal string). */
  effect: string
  occurred_at: string // YYYY-MM-DD
  description?: string | null
  merchant?: string | null
  external_id?: string | null
  reference?: string | null
  already_reconciled?: boolean
}

export interface MatchSuggestion {
  transactionId: string
  /** 0..1, higher is better. */
  score: number
  reasons: string[]
  /** The amount that can be allocated (min of the two absolute magnitudes). */
  allocatedAmount: string
}

export interface MatchResult {
  suggestions: MatchSuggestion[]
  /** Line delta not covered by the best suggestion (absolute). */
  unmatchedAmount: string
}

export interface MatchOptions {
  /** Date tolerance in days (default ±3). */
  dateToleranceDays?: number
}

/** Lowercase, strip punctuation, collapse whitespace → stable token set. */
function tokens(...parts: (string | null | undefined)[]): Set<string> {
  const text = parts.filter(Boolean).join(' ').toLowerCase().replace(/[^a-z0-9\s]/g, ' ')
  return new Set(text.split(/\s+/).filter((w) => w.length > 1))
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0
  let inter = 0
  for (const t of a) if (b.has(t)) inter += 1
  return inter / (a.size + b.size - inter)
}

function absMinor(value: string): bigint {
  const v = toMinorUnits(value)
  return v < 0n ? -v : v
}

/** Deterministically scores candidate transactions for a statement line. */
export function suggestMatches(
  line: MatchLine,
  candidates: MatchCandidate[],
  options: MatchOptions = {},
): MatchResult {
  const tolerance = Math.max(0, Math.trunc(options.dateToleranceDays ?? 3))
  const lineAbs = absMinor(line.balance_delta)
  const lineSign = amountSign(line.balance_delta)
  const lineTokens = tokens(line.description, line.merchant)

  const suggestions: MatchSuggestion[] = []
  for (const c of candidates) {
    if (c.account_id !== line.account_id) continue
    if (c.currency !== line.currency) continue
    const effSign = amountSign(c.effect)
    // Compatible sign (either side zero is compatible).
    if (lineSign !== 0 && effSign !== 0 && lineSign !== effSign) continue

    const reasons: string[] = []
    let score = 0
    const effAbs = absMinor(c.effect)

    // Exact amount — the dominant signal.
    if (effAbs === lineAbs) {
      score += 0.5
      reasons.push('amount_exact')
    }

    // Date closeness within tolerance.
    const days = Math.abs(daysBetween(line.booking_date, c.occurred_at))
    if (days <= tolerance) {
      score += 0.2 * (1 - days / (tolerance + 1))
      reasons.push(days === 0 ? 'date_same' : 'date_close')
    }

    // External / reference id.
    const idA = (c.external_id ?? '').trim().toLowerCase()
    const idL = (line.external_id ?? '').trim().toLowerCase()
    const refA = (c.reference ?? '').trim().toLowerCase()
    const refL = (line.reference ?? '').trim().toLowerCase()
    if ((idA && idA === idL) || (refA && refA === refL)) {
      score += 0.2
      reasons.push('reference_match')
    }

    // Normalized text overlap.
    const sim = jaccard(lineTokens, tokens(c.description, c.merchant))
    if (sim > 0) {
      score += 0.1 * sim
      reasons.push('text_similar')
    }

    // Penalty for an already-reconciled transaction.
    if (c.already_reconciled) {
      score -= 0.3
      reasons.push('already_reconciled')
    }

    if (score <= 0 && reasons.length === 0) continue
    const allocated = effAbs < lineAbs ? effAbs : lineAbs
    suggestions.push({
      transactionId: c.transaction_id,
      score: Math.max(0, Math.min(1, Number(score.toFixed(4)))),
      reasons,
      allocatedAmount: fromMinorUnits(allocated),
    })
  }

  // Exact-amount matches first, then by score, then a stable id tiebreak.
  suggestions.sort((a, b) => {
    const ax = a.reasons.includes('amount_exact') ? 1 : 0
    const bx = b.reasons.includes('amount_exact') ? 1 : 0
    if (ax !== bx) return bx - ax
    if (b.score !== a.score) return b.score - a.score
    return a.transactionId < b.transactionId ? -1 : 1
  })

  const top = suggestions[0]
  const covered = top ? absMinor(top.allocatedAmount) : 0n
  const unmatched = lineAbs - covered
  return { suggestions, unmatchedAmount: fromMinorUnits(unmatched > 0n ? unmatched : 0n) }
}
