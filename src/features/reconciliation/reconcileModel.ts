import { formatIsoDate } from '@/i18n/format'
import { describeSign } from './parsers/normalize'
import { isLineOpen, lineMatchesFilter, linePermissions } from './reconcileContract'
import type { LinePermissions, ReconcileLineFilter } from './reconcileContract'
import type { MatchCandidate, MatchSuggestion } from './domain/statementMatchingEngine'
import type { BankStatementLineRow, StatementMatchRow } from '@/lib/supabase/database.types'

/**
 * Premium 1.0 Gate 9b-c-a — the pure display model for the reconcile surface.
 *
 * Every function is total in its inputs: no hooks, no queries, no `Date.now()`,
 * no locale guessing. It derives NOTHING financial — the amounts it carries are
 * the exact decimal strings it was handed, the suggestions are whatever
 * `suggestMatches` returned, and the balance figures come from
 * `computeLiveReconciliation`. This module decides what a row SHOWS, never what
 * a number IS.
 */

export interface ReconcileLineView {
  id: string
  status: string
  /** Signed, exact decimal string — never a number, never pre-formatted. */
  amount: string
  currency: string
  /** The stored ISO day, kept for ordering and for tests. */
  bookingOn: string
  /** The same day, formatted for the reader's locale. */
  bookingLabel: string
  description: string
  merchant: string | null
  reference: string | null
  /** 'in' | 'out' | 'zero', plus the debt direction for a liability account. */
  direction: ReturnType<typeof describeSign>
  isOpen: boolean
  ignoredReason: string | null
  permissions: LinePermissions
  /** Confirmed matches already recorded against this line. */
  confirmedMatches: StatementMatchRow[]
}

export interface BuildLineViewsInput {
  lines: BankStatementLineRow[]
  matchesByLine: Map<string, StatementMatchRow[]>
  isLiability: boolean
  readOnly: boolean
  language: string
}

/**
 * Turns stored lines into what the list renders.
 *
 * The order is the query's order (Gate 9b-a: `booking_date desc, id desc`) —
 * this never re-sorts, because a capped page the client reorders would show a
 * different "most recent" than the one the cap kept.
 */
export function buildLineViews(input: BuildLineViewsInput): ReconcileLineView[] {
  const { lines, matchesByLine, isLiability, readOnly, language } = input
  const kind = isLiability ? 'liability' : 'asset'
  return lines.map((line) => {
    const amount = String(line.balance_delta)
    return {
      id: line.id,
      status: line.status,
      amount,
      currency: line.currency,
      bookingOn: line.booking_date,
      bookingLabel: formatIsoDate(line.booking_date, language),
      description: line.description,
      merchant: line.merchant,
      reference: line.reference,
      direction: describeSign(amount, kind),
      isOpen: isLineOpen(line.status),
      ignoredReason: line.ignored_reason,
      permissions: linePermissions(line.status, readOnly),
      confirmedMatches: (matchesByLine.get(line.id) ?? []).filter((m) => m.status === 'confirmed'),
    }
  })
}

/** Groups matches by the line they belong to, preserving the query's order. */
export function groupMatchesByLine(matches: StatementMatchRow[]): Map<string, StatementMatchRow[]> {
  const grouped = new Map<string, StatementMatchRow[]>()
  for (const match of matches) {
    const forLine = grouped.get(match.statement_line_id) ?? []
    forLine.push(match)
    grouped.set(match.statement_line_id, forLine)
  }
  return grouped
}

/** How many lines sit in each state. The same counts the header leads with. */
export interface LineTally {
  total: number
  open: number
  matched: number
  ignored: number
}

export function tallyLines(lines: { status: string }[]): LineTally {
  let open = 0
  let matched = 0
  let ignored = 0
  for (const line of lines) {
    if (isLineOpen(line.status)) open += 1
    else if (line.status === 'ignored') ignored += 1
    else matched += 1
  }
  return { total: lines.length, open, matched, ignored }
}

/**
 * Applies the list's filter and free-text search.
 *
 * Search covers description, merchant and reference — the three fields a bank
 * puts a recognizable name in — and is case-insensitive. It never searches the
 * amount: a user typing "50" means text, and silently matching `-1250.00` would
 * be a worse answer than none.
 */
export function filterLineViews(
  lines: ReconcileLineView[],
  filter: ReconcileLineFilter,
  search: string,
): ReconcileLineView[] {
  const query = search.trim().toLowerCase()
  return lines.filter((line) => {
    if (!lineMatchesFilter(line.status, filter)) return false
    if (query === '') return true
    return (
      line.description.toLowerCase().includes(query) ||
      (line.merchant ?? '').toLowerCase().includes(query) ||
      (line.reference ?? '').toLowerCase().includes(query)
    )
  })
}

/**
 * One scored candidate, as the inspector shows it.
 *
 * `score` and `reasons` are passed through from the engine untouched — this
 * gate does not rescore, re-rank or re-filter. `alreadyReconciled` and
 * `currency` are surfaced rather than hidden, because a candidate the user
 * cannot use should say so instead of silently disappearing.
 */
/**
 * Whether ONE-CLICK confirm is offered for a candidate.
 *
 * `already-reconciled` is not a guess: `buildCandidates` sets
 * `already_reconciled` when the transaction already has a CONFIRMED match on
 * this account, and `confirm_statement_match` caps the total at
 * `abs(effect)` — "the confirmed allocation exceeds the transaction effect on
 * this account". The inspector always offers the FULL amount
 * (`min(|effect|, |line|)`), so one-click confirm on such a transaction is
 * normally rejected by that cap.
 *
 * Offering it anyway would turn a database refusal into an ordinary-looking
 * button. A partial re-allocation is still possible — through the allocation
 * editor (`confirm_statement_allocations`), which is the surface built for
 * splitting an amount across lines. So the candidate is SHOWN, with its score
 * and reasons intact, and the one-click action is withheld with a stated
 * reason.
 */
export type CandidateEligibility = 'eligible' | 'already-reconciled'

export interface CandidateView {
  transactionId: string
  label: string
  score: number
  reasons: string[]
  allocatedAmount: string
  occurredOn: string
  occurredLabel: string
  currency: string
  accountId: string
  alreadyReconciled: boolean
  eligibility: CandidateEligibility
}

/** The single place the rule lives, so the view and the container agree. */
export function candidateEligibility(candidate: {
  alreadyReconciled: boolean
}): CandidateEligibility {
  return candidate.alreadyReconciled ? 'already-reconciled' : 'eligible'
}

export function canConfirmCandidate(candidate: { eligibility: CandidateEligibility }): boolean {
  return candidate.eligibility === 'eligible'
}

export interface BuildCandidateViewsInput {
  suggestions: MatchSuggestion[]
  candidates: MatchCandidate[]
  txLabel: (transactionId: string) => string
  language: string
}

/**
 * Joins the engine's suggestions back to their candidate rows for display.
 *
 * The engine's ORDER is preserved exactly — it already ranked them, and a view
 * that re-sorted would be showing a different answer than the one the confirm
 * flow acts on.
 */
export function buildCandidateViews(input: BuildCandidateViewsInput): CandidateView[] {
  const { suggestions, candidates, txLabel, language } = input
  const byId = new Map(candidates.map((candidate) => [candidate.transaction_id, candidate]))
  return suggestions.map((suggestion) => {
    const candidate = byId.get(suggestion.transactionId)
    const occurredOn = candidate?.occurred_at ?? ''
    const alreadyReconciled = candidate?.already_reconciled ?? false
    return {
      transactionId: suggestion.transactionId,
      label: txLabel(suggestion.transactionId),
      score: suggestion.score,
      reasons: suggestion.reasons,
      allocatedAmount: suggestion.allocatedAmount,
      occurredOn,
      occurredLabel: formatIsoDate(occurredOn.slice(0, 10), language),
      currency: candidate?.currency ?? '',
      accountId: candidate?.account_id ?? '',
      alreadyReconciled,
      eligibility: candidateEligibility({ alreadyReconciled }),
    }
  })
}

/**
 * The header's facts, in one place.
 *
 * Every figure is either a count of rows the client actually holds or a value
 * `computeLiveReconciliation` produced. Nothing here adds, subtracts or
 * converts money.
 */
export interface ReconcileSummaryView {
  /** Rows the client actually loaded — never presented as a statement total
   *  when the read was capped. */
  loadedCount: number
  tally: LineTally
  /** True when any read behind the figures hit its Gate 9b-a cap. */
  partial: boolean
}

export function summarize(lines: { status: string }[], partial: boolean): ReconcileSummaryView {
  return { loadedCount: lines.length, tally: tallyLines(lines), partial }
}

/**
 * Whether the client believes finalizing is possible.
 *
 * This is an EXPLANATION of `complete_account_reconciliation`'s own conditions
 * (no unresolved lines when an import is linked, and a zero difference), not a
 * second decision: the RPC re-derives both from the database and is the only
 * authority. A truncated local read is therefore never a reason to block the
 * button — it is a reason to say the local summary may be incomplete.
 */
export interface FinalizeReadiness {
  /** What the client can see; the server decides for real. */
  looksReady: boolean
  /** True when the local view cannot prove readiness either way. */
  uncertain: boolean
  blockingOpenLines: number
}

export function finalizeReadiness(input: {
  canComplete: boolean
  unresolvedLineCount: number
  partial: boolean
}): FinalizeReadiness {
  return {
    looksReady: input.canComplete,
    uncertain: input.partial,
    blockingOpenLines: input.unresolvedLineCount,
  }
}
