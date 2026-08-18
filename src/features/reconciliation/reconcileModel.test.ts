import { describe, expect, it } from 'vitest'
import {
  buildCandidateViews,
  canConfirmCandidate,
  candidateEligibility,
  buildLineViews,
  filterLineViews,
  groupMatchesByLine,
  summarize,
  tallyLines,
  finalizeReadiness,
} from './reconcileModel'
import { isLineOpen, linePermissions, NO_LINE_PERMISSIONS } from './reconcileContract'
import type { BankStatementLineRow, StatementMatchRow } from '@/lib/supabase/database.types'
import type { MatchCandidate, MatchSuggestion } from './domain/statementMatchingEngine'

/**
 * Premium 1.0 Gate 9b-c-a — the pure display model.
 *
 * These tests are why the surface can be reshaped without re-arguing what a row
 * MEANS. The model derives no money: it carries the exact decimal strings it
 * was handed and the engine's own scores and reasons.
 */

const line = (over: Record<string, unknown> & { id: string }): BankStatementLineRow =>
  ({
    household_id: 'h1',
    import_id: 'imp-1',
    account_id: 'acc-1',
    external_id: null,
    booking_date: '2026-03-02',
    value_date: null,
    description: 'Grocery store',
    merchant: 'Market',
    reference: null,
    raw_amount: '-128.40',
    balance_delta: '-128.40',
    currency: 'RON',
    balance_after: null,
    fingerprint: `fp-${over.id}`,
    status: 'unmatched',
    ignored_reason: null,
    is_archived: false,
    created_at: '2026-03-04T09:00:00Z',
    ...over,
  }) as unknown as BankStatementLineRow

const match = (over: Record<string, unknown> & { id: string }): StatementMatchRow =>
  ({
    account_id: 'acc-1',
    transaction_id: 'tx-1',
    statement_line_id: 'l1',
    status: 'confirmed',
    allocated_amount: '128.40',
    ...over,
  }) as unknown as StatementMatchRow

const views = (lines: BankStatementLineRow[], over: Record<string, unknown> = {}) =>
  buildLineViews({
    lines,
    matchesByLine: new Map(),
    isLiability: false,
    readOnly: false,
    language: 'en',
    ...over,
  } as Parameters<typeof buildLineViews>[0])

describe('buildLineViews', () => {
  it('keeps the amount an exact decimal STRING, never a number', () => {
    const [view] = views([line({ id: 'l1' })])
    expect(view?.amount).toBe('-128.40')
    expect(typeof view?.amount).toBe('string')
  })

  it('localizes the booking date and keeps the ISO day alongside it', () => {
    const [view] = views([line({ id: 'l1' })])
    expect(view?.bookingOn).toBe('2026-03-02')
    expect(view?.bookingLabel).not.toBe('2026-03-02')
    expect(view?.bookingLabel).toMatch(/2026/)
  })

  it('preserves the query order — a capped page is never re-sorted', () => {
    const result = views([
      line({ id: 'newer', booking_date: '2026-03-09' }),
      line({ id: 'older', booking_date: '2026-03-01' }),
    ])
    expect(result.map((view) => view.id)).toEqual(['newer', 'older'])
  })

  it('reads the direction from the shared sign helper, for an asset account', () => {
    const [view] = views([line({ id: 'l1' })])
    expect(view?.direction.direction).toBe('out')
  })

  it('flips the meaning for a liability account without touching the amount', () => {
    const [view] = views([line({ id: 'l1' })], { isLiability: true })
    expect(view?.amount).toBe('-128.40')
    expect(view?.direction.debtEffect).toBeDefined()
  })

  it('marks suggested as still open — a suggestion is not a decision', () => {
    const [view] = views([line({ id: 'l1', status: 'suggested' })])
    expect(view?.isOpen).toBe(true)
  })

  it('attaches only CONFIRMED matches to a row', () => {
    const [view] = views([line({ id: 'l1' })], {
      matchesByLine: new Map([
        ['l1', [match({ id: 'm1' }), match({ id: 'm2', status: 'proposed' })]],
      ]),
    })
    expect(view?.confirmedMatches.map((m) => m.id)).toEqual(['m1'])
  })

  it('grants no action at all when the reconciliation is read-only', () => {
    const [view] = views([line({ id: 'l1' })], { readOnly: true })
    expect(view?.permissions).toEqual(NO_LINE_PERMISSIONS)
  })

  it('carries the stored ignore reason rather than inventing one', () => {
    const [view] = views([line({ id: 'l1', status: 'ignored', ignored_reason: 'Recorded manually' })])
    expect(view?.ignoredReason).toBe('Recorded manually')
  })
})

describe('linePermissions follows the real statuses', () => {
  it('lets an open row be confirmed, split, ignored or turned into a transaction', () => {
    expect(linePermissions('unmatched', false)).toEqual({
      confirm: true,
      split: true,
      unconfirm: false,
      ignore: true,
      restore: false,
      createTransaction: true,
    })
  })

  it('treats suggested exactly like unmatched', () => {
    expect(linePermissions('suggested', false)).toEqual(linePermissions('unmatched', false))
  })

  it('lets a matched row be unconfirmed or re-split, never re-confirmed', () => {
    const permissions = linePermissions('matched', false)
    expect(permissions.unconfirm).toBe(true)
    expect(permissions.split).toBe(true)
    expect(permissions.confirm).toBe(false)
  })

  it('offers no unconfirm for a row whose own transaction it created', () => {
    expect(linePermissions('created', false).unconfirm).toBe(false)
  })

  it('offers only restore for an ignored row', () => {
    const permissions = linePermissions('ignored', false)
    expect(permissions.restore).toBe(true)
    expect(permissions.confirm).toBe(false)
    expect(permissions.ignore).toBe(false)
  })

  it('grants nothing at all once read-only, whatever the status', () => {
    for (const status of ['unmatched', 'suggested', 'matched', 'created', 'ignored']) {
      expect(linePermissions(status, true)).toEqual(NO_LINE_PERMISSIONS)
    }
  })
})

describe('tallyLines', () => {
  it('counts open, matched and ignored without double-counting', () => {
    expect(
      tallyLines([
        { status: 'unmatched' },
        { status: 'suggested' },
        { status: 'matched' },
        { status: 'created' },
        { status: 'ignored' },
      ]),
    ).toEqual({ total: 5, open: 2, matched: 2, ignored: 1 })
  })

  it('is all zeroes for an empty reconciliation', () => {
    expect(tallyLines([])).toEqual({ total: 0, open: 0, matched: 0, ignored: 0 })
  })

  it('agrees with isLineOpen about what "open" means', () => {
    for (const status of ['unmatched', 'suggested']) expect(isLineOpen(status)).toBe(true)
    for (const status of ['matched', 'created', 'ignored']) expect(isLineOpen(status)).toBe(false)
  })
})

describe('filterLineViews', () => {
  const rows = views([
    line({ id: 'a', status: 'unmatched', description: 'Grocery store' }),
    line({ id: 'b', status: 'suggested', description: 'Salary', merchant: null }),
    line({ id: 'c', status: 'matched', description: 'Transport' }),
    line({ id: 'd', status: 'created', description: 'Pharmacy' }),
    line({ id: 'e', status: 'ignored', description: 'Bank fee' }),
  ])

  it('returns everything under "all"', () => {
    expect(filterLineViews(rows, 'all', '')).toHaveLength(5)
  })

  it('groups unmatched and suggested under "open"', () => {
    expect(filterLineViews(rows, 'open', '').map((row) => row.id)).toEqual(['a', 'b'])
  })

  it('groups matched and created under "matched"', () => {
    expect(filterLineViews(rows, 'matched', '').map((row) => row.id)).toEqual(['c', 'd'])
  })

  it('isolates ignored rows', () => {
    expect(filterLineViews(rows, 'ignored', '').map((row) => row.id)).toEqual(['e'])
  })

  it('searches description, merchant and reference, case-insensitively', () => {
    expect(filterLineViews(rows, 'all', 'GROCERY').map((row) => row.id)).toEqual(['a'])
    expect(filterLineViews(rows, 'all', 'market').length).toBeGreaterThan(0)
    const withReference = views([line({ id: 'r', reference: 'INV-9912' })])
    expect(filterLineViews(withReference, 'all', 'inv-99').map((row) => row.id)).toEqual(['r'])
  })

  it('never searches the amount — "50" must not match -1250.00', () => {
    const rows = views([line({ id: 'x', balance_delta: '-1250.00', description: 'Rent' })])
    expect(filterLineViews(rows, 'all', '50')).toEqual([])
  })

  it('combines the filter and the search rather than choosing one', () => {
    expect(filterLineViews(rows, 'ignored', 'grocery')).toEqual([])
  })
})

describe('groupMatchesByLine', () => {
  it('groups by line and preserves the query order inside each group', () => {
    const grouped = groupMatchesByLine([
      match({ id: 'm1', statement_line_id: 'l1' }),
      match({ id: 'm2', statement_line_id: 'l2' }),
      match({ id: 'm3', statement_line_id: 'l1' }),
    ])
    expect(grouped.get('l1')?.map((m) => m.id)).toEqual(['m1', 'm3'])
    expect(grouped.get('l2')?.map((m) => m.id)).toEqual(['m2'])
  })
})

describe('buildCandidateViews', () => {
  const suggestion = (over: Partial<MatchSuggestion> = {}): MatchSuggestion => ({
    transactionId: 'tx-1',
    score: 0.87,
    reasons: ['amount_exact', 'date_same'],
    allocatedAmount: '128.40',
    ...over,
  })

  const candidate = (over: Partial<MatchCandidate> = {}): MatchCandidate => ({
    transaction_id: 'tx-1',
    account_id: 'acc-1',
    currency: 'RON',
    effect: '-128.40',
    occurred_at: '2026-03-02',
    already_reconciled: false,
    ...over,
  })

  const build = (suggestions: MatchSuggestion[], candidates: MatchCandidate[]) =>
    buildCandidateViews({ suggestions, candidates, txLabel: (id) => `label:${id}`, language: 'en' })

  it('passes the engine score through untouched', () => {
    expect(build([suggestion()], [candidate()])[0]?.score).toBe(0.87)
  })

  it('passes the engine reasons through untouched, in order', () => {
    expect(build([suggestion()], [candidate()])[0]?.reasons).toEqual(['amount_exact', 'date_same'])
  })

  it('preserves the engine ranking exactly', () => {
    const result = build(
      [suggestion({ transactionId: 'tx-2', score: 0.4 }), suggestion({ transactionId: 'tx-1', score: 0.9 })],
      [candidate({ transaction_id: 'tx-1' }), candidate({ transaction_id: 'tx-2' })],
    )
    // Deliberately NOT re-sorted by score: the engine already ranked them.
    expect(result.map((view) => view.transactionId)).toEqual(['tx-2', 'tx-1'])
  })

  it('keeps the allocated amount an exact string', () => {
    expect(build([suggestion()], [candidate()])[0]?.allocatedAmount).toBe('128.40')
  })

  it('surfaces the currency and the account rather than hiding them', () => {
    const [view] = build([suggestion()], [candidate({ currency: 'EUR', account_id: 'acc-9' })])
    expect(view?.currency).toBe('EUR')
    expect(view?.accountId).toBe('acc-9')
  })

  it('shows an already-reconciled candidate as such instead of dropping it', () => {
    const [view] = build([suggestion()], [candidate({ already_reconciled: true })])
    expect(view?.alreadyReconciled).toBe(true)
  })

  it('localizes the candidate date', () => {
    const [view] = build([suggestion()], [candidate()])
    expect(view?.occurredOn).toBe('2026-03-02')
    expect(view?.occurredLabel).not.toBe('2026-03-02')
  })

  it('survives a suggestion whose candidate row is missing', () => {
    const [view] = build([suggestion({ transactionId: 'ghost' })], [])
    expect(view?.currency).toBe('')
    expect(view?.occurredLabel).toBe('')
  })
})

describe('summarize', () => {
  it('reports the rows actually loaded, plus the tally', () => {
    const result = summarize([{ status: 'unmatched' }, { status: 'matched' }], false)
    expect(result.loadedCount).toBe(2)
    expect(result.tally.total).toBe(2)
    expect(result.partial).toBe(false)
  })

  it('carries the partial flag when a read was capped', () => {
    expect(summarize([], true).partial).toBe(true)
  })
})

describe('finalizeReadiness', () => {
  it('mirrors the engine, and says so when the local view is uncertain', () => {
    expect(finalizeReadiness({ canComplete: true, unresolvedLineCount: 0, partial: false })).toEqual({
      looksReady: true,
      uncertain: false,
      blockingOpenLines: 0,
    })
  })

  it('is uncertain — not blocked — when a read was capped', () => {
    const readiness = finalizeReadiness({ canComplete: true, unresolvedLineCount: 0, partial: true })
    expect(readiness.looksReady).toBe(true)
    expect(readiness.uncertain).toBe(true)
  })

  it('reports how many rows the engine says still block', () => {
    expect(
      finalizeReadiness({ canComplete: false, unresolvedLineCount: 3, partial: false })
        .blockingOpenLines,
    ).toBe(3)
  })
})

describe('candidateEligibility', () => {
  it('an ordinary candidate is eligible', () => {
    expect(candidateEligibility({ alreadyReconciled: false })).toBe('eligible')
  })

  it('a transaction already matched on this account is not', () => {
    expect(candidateEligibility({ alreadyReconciled: true })).toBe('already-reconciled')
  })

  it('canConfirmCandidate follows it exactly', () => {
    expect(canConfirmCandidate({ eligibility: 'eligible' })).toBe(true)
    expect(canConfirmCandidate({ eligibility: 'already-reconciled' })).toBe(false)
  })

  it('buildCandidateViews derives it, so the view never has to', () => {
    const built = buildCandidateViews({
      suggestions: [
        { transactionId: 'tx-ok', score: 0.9, reasons: ['amount_exact'], allocatedAmount: '10.00' },
        { transactionId: 'tx-done', score: 0.5, reasons: ['already_reconciled'], allocatedAmount: '10.00' },
      ],
      candidates: [
        {
          transaction_id: 'tx-ok',
          account_id: 'acc-1',
          currency: 'RON',
          effect: '-10.00',
          occurred_at: '2026-03-02',
          already_reconciled: false,
        },
        {
          transaction_id: 'tx-done',
          account_id: 'acc-1',
          currency: 'RON',
          effect: '-10.00',
          occurred_at: '2026-03-02',
          already_reconciled: true,
        },
      ],
      txLabel: (id) => id,
      language: 'en',
    })
    expect(built[0]?.eligibility).toBe('eligible')
    expect(built[1]?.eligibility).toBe('already-reconciled')
  })

  it('still keeps the ineligible candidate, with its engine score and reasons', () => {
    const built = buildCandidateViews({
      suggestions: [
        { transactionId: 'tx-done', score: 0.55, reasons: ['amount_exact', 'already_reconciled'], allocatedAmount: '10.00' },
      ],
      candidates: [
        {
          transaction_id: 'tx-done',
          account_id: 'acc-1',
          currency: 'RON',
          effect: '-10.00',
          occurred_at: '2026-03-02',
          already_reconciled: true,
        },
      ],
      txLabel: (id) => id,
      language: 'en',
    })
    expect(built).toHaveLength(1)
    expect(built[0]?.score).toBe(0.55)
    expect(built[0]?.reasons).toEqual(['amount_exact', 'already_reconciled'])
  })
})
