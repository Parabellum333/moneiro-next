import { describe, expect, it } from 'vitest'
import { suggestMatches } from './domain/statementMatchingEngine'
import { buildCandidates, lineToMatchLine } from './reconMatching'
import { computeLiveReconciliation } from './reconLiveMath'
import type {
  AccountReconciliationRow,
  BankStatementLineRow,
  StatementMatchRow,
  TransactionEffectRow,
} from '@/lib/supabase/database.types'
import type { TransactionView } from '@/features/finance/model'

/**
 * Premium 1.0 Gate 9b-a — THE INVARIANCE PROOF.
 *
 * Gate 9b-a moves filters that ran in the client into the database. That is
 * only legitimate if the two produce the same answer, so these tests run the
 * REAL engine and the REAL live-reconciliation math twice — once over the
 * household-wide set the client used to receive, once over the DB-scoped set it
 * receives now — and require the results to be identical.
 *
 * If a future change makes a scope narrower than the semantics it replaced,
 * these fail. That is the point: no scope may cost a valid match.
 */

const effect = (
  transaction_id: string,
  account_id: string,
  value: string,
  occurred_at = '2026-03-10',
  currency = 'RON',
): TransactionEffectRow =>
  ({
    transaction_id,
    account_id,
    currency,
    effect: value,
    status: 'posted',
    occurred_at,
    is_archived: false,
  }) as unknown as TransactionEffectRow

const tx = (id: string, description: string, occurred_at = '2026-03-10'): TransactionView =>
  ({ id, description, merchant: null, occurred_at }) as unknown as TransactionView

const line = (over: Record<string, unknown> = {}): BankStatementLineRow =>
  ({
    id: 'l1',
    household_id: 'h1',
    import_id: 'imp1',
    account_id: 'a1',
    external_id: null,
    booking_date: '2026-03-10',
    value_date: null,
    description: 'Grocery store',
    merchant: null,
    reference: null,
    raw_amount: '-120.00',
    balance_delta: '-120.00',
    currency: 'RON',
    balance_after: null,
    fingerprint: 'fp1',
    status: 'unmatched',
    ignored_reason: null,
    is_archived: false,
    created_at: '2026-03-10T00:00:00Z',
    ...over,
  }) as unknown as BankStatementLineRow

describe('scoping transaction effects by account cannot cost a match', () => {
  // What the client used to receive: every effect in the household.
  const householdWide: TransactionEffectRow[] = [
    effect('t1', 'a1', '-120.00'),
    effect('t2', 'a2', '-120.00'), // same amount, same day, WRONG account
    effect('t3', 'a2', '-99.00'),
    effect('t4', 'a1', '-119.00'),
    effect('t5', 'a3', '-120.00'),
  ]
  // What it receives now: the database applied `account_id = 'a1'`.
  const accountScoped = householdWide.filter((e) => e.account_id === 'a1')

  const transactions = [tx('t1', 'Grocery store'), tx('t2', 'Grocery store'), tx('t4', 'Groceries')]

  it('produces byte-for-byte identical suggestions', () => {
    const target = lineToMatchLine(line())
    const wide = suggestMatches(target, buildCandidates(householdWide, transactions, []))
    const scoped = suggestMatches(target, buildCandidates(accountScoped, transactions, []))
    expect(scoped).toEqual(wide)
  })

  it('removes only candidates the engine rejects on its first eligibility test', () => {
    const target = lineToMatchLine(line())
    const wide = suggestMatches(target, buildCandidates(householdWide, transactions, []))
    const suggested = new Set(wide.suggestions.map((s) => s.transactionId))
    // Nothing from another account ever appears, with or without the DB filter.
    expect(suggested.has('t2')).toBe(false)
    expect(suggested.has('t3')).toBe(false)
    expect(suggested.has('t5')).toBe(false)
    expect(suggested.has('t1')).toBe(true)
  })

  it('keeps the unmatched remainder unchanged', () => {
    const target = lineToMatchLine(line())
    expect(suggestMatches(target, buildCandidates(accountScoped, transactions, [])).unmatchedAmount).toBe(
      suggestMatches(target, buildCandidates(householdWide, transactions, [])).unmatchedAmount,
    )
  })

  it('keeps BOTH legs of a transfer reachable — each leg is a row on its own account', () => {
    // transaction_effects emits one row per (transaction, account): the source
    // leg on a1 and the destination leg on a2. Scoping by account keeps exactly
    // the leg that touches the account being reconciled, whichever side it is.
    const transfer = [effect('tr1', 'a1', '-250.00'), effect('tr1', 'a2', '250.00')]
    const txs = [tx('tr1', 'Transfer to savings')]

    const outgoing = suggestMatches(
      lineToMatchLine(line({ account_id: 'a1', balance_delta: '-250.00', raw_amount: '-250.00' })),
      buildCandidates(transfer.filter((e) => e.account_id === 'a1'), txs, []),
    )
    const incoming = suggestMatches(
      lineToMatchLine(line({ account_id: 'a2', balance_delta: '250.00', raw_amount: '250.00' })),
      buildCandidates(transfer.filter((e) => e.account_id === 'a2'), txs, []),
    )

    expect(outgoing.suggestions.map((s) => s.transactionId)).toContain('tr1')
    expect(incoming.suggestions.map((s) => s.transactionId)).toContain('tr1')
  })

  it('still marks an already-reconciled candidate, because matches are scoped to the same account', () => {
    const confirmed = [
      { transaction_id: 't1', account_id: 'a1', status: 'confirmed' } as unknown as StatementMatchRow,
    ]
    const scoped = buildCandidates(accountScoped, transactions, confirmed)
    expect(scoped.find((c) => c.transaction_id === 't1')?.already_reconciled).toBe(true)
  })
})

describe('scoping the live reconciliation inputs cannot change a figure', () => {
  const recon: AccountReconciliationRow = {
    id: 'r1',
    household_id: 'h1',
    account_id: 'a1',
    import_id: 'imp1',
    status: 'draft',
    statement_opening_balance: '1000.00',
    statement_closing_balance: '880.00',
    completed_at: null,
    created_at: '2026-03-01T00:00:00Z',
  } as unknown as AccountReconciliationRow

  const matches = [
    { id: 'm1', account_id: 'a1', transaction_id: 't1', statement_line_id: 'l1', status: 'confirmed', allocated_amount: '120.00' },
    { id: 'm2', account_id: 'a2', transaction_id: 't9', statement_line_id: 'l9', status: 'confirmed', allocated_amount: '500.00' },
  ] as unknown as StatementMatchRow[]

  const effects = [effect('t1', 'a1', '-120.00'), effect('t9', 'a2', '-500.00')]

  const lines = [
    line({ id: 'l1', status: 'matched' }),
    line({ id: 'l9', import_id: 'imp9', account_id: 'a2', status: 'unmatched' }),
  ]

  it('gives the same result from the household-wide sets and the account-scoped ones', () => {
    const wide = computeLiveReconciliation(recon, matches, effects, lines)
    const scoped = computeLiveReconciliation(
      recon,
      matches.filter((m) => m.account_id === 'a1'),
      effects.filter((e) => e.account_id === 'a1'),
      lines.filter((l) => l.import_id === 'imp1'),
    )
    expect(scoped).toEqual(wide)
  })

  it('counts the movement once, from the account being reconciled', () => {
    const scoped = computeLiveReconciliation(
      recon,
      matches.filter((m) => m.account_id === 'a1'),
      effects.filter((e) => e.account_id === 'a1'),
      lines.filter((l) => l.import_id === 'imp1'),
    )
    // Compared numerically: the money engine's own scale is not this test's
    // subject — the figure is.
    expect(Number(scoped.reconciledMovements)).toBe(-120)
    expect(Number(scoped.calculatedClosingBalance)).toBe(880)
    expect(scoped.balanced).toBe(true)
  })

  it('counts unresolved rows from the import alone, exactly as before', () => {
    const withUnresolved = [...lines, line({ id: 'l2', status: 'unmatched' })]
    const wide = computeLiveReconciliation(recon, matches, effects, withUnresolved)
    const scoped = computeLiveReconciliation(
      recon,
      matches.filter((m) => m.account_id === 'a1'),
      effects.filter((e) => e.account_id === 'a1'),
      withUnresolved.filter((l) => l.import_id === 'imp1'),
    )
    expect(scoped.unresolvedLineCount).toBe(1)
    expect(scoped.unresolvedLineCount).toBe(wide.unresolvedLineCount)
    expect(scoped.canComplete).toBe(wide.canComplete)
  })
})
