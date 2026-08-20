import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildCandidates } from './reconMatching'
import { suggestMatches } from './domain/statementMatchingEngine'
import type { TransactionEffectRow, StatementMatchRow } from '@/lib/supabase/database.types'
import type { PagedTransaction } from '@/features/money/transactionsPageService'

/**
 * Premium 1.0 Gate 9b-e-e-b — the reconciliation enrichment lookup, and the
 * proof that finding F-9b-e-e-2 is actually fixed.
 *
 * The defect: `buildCandidates()` enriched account-scoped effects (bounded at
 * 1000) from the household-wide list capped at 100 newest rows. A transaction
 * older than that hundred arrived as `undefined`, so its candidate was built
 * with `description: null, merchant: null` — and `suggestMatches()` scores
 * normalised text overlap at `0.1 * jaccard`, so it silently lost up to 0.1 of
 * its score AND the `text_similar` reason the UI displays as justification.
 *
 * The second describe below reproduces the old behaviour and the new one side
 * by side, against the REAL engine, with no change to the engine at all.
 */
interface RecordedCall {
  fn: string
  args: Record<string, unknown>
}

const captured = vi.hoisted(() => ({
  calls: [] as RecordedCall[],
  data: null as unknown,
  error: null as { message: string } | null,
}))

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({
    rpc: (fn: string, args: Record<string, unknown>) => {
      captured.calls.push({ fn, args })
      return Promise.resolve({ data: captured.data, error: captured.error })
    },
  }),
}))

const { getTransactionsByIds, TRANSACTION_LOOKUP_LIMIT } = await import('./transactionLookupService')

const UUID_A = 'aaaaaaaa-1111-4111-8111-111111111111'
const UUID_B = 'bbbbbbbb-1111-4111-8111-111111111111'

const row = (over: Record<string, unknown> = {}) => ({
  id: UUID_A,
  type: 'expense',
  status: 'cleared',
  source: 'manual',
  account_id: '22222222-2222-4222-8222-222222222222',
  category_id: null,
  amount: '86.4000',
  currency: 'RON',
  to_account_id: null,
  to_amount: null,
  to_currency: null,
  merchant: 'Kaufland Bucuresti',
  description: 'Cumparaturi saptamanale',
  occurred_at: '2024-02-03',
  created_at: '2024-02-03T09:00:00.000Z',
  base_amount: '86.4000',
  is_archived: false,
  ...over,
})

describe('getTransactionsByIds', () => {
  beforeEach(() => {
    captured.calls = []
    captured.data = [row()]
    captured.error = null
  })

  it('calls the RPC by POST with the id array, not a giant URL filter', async () => {
    await getTransactionsByIds('hh-1', [UUID_A])
    expect(captured.calls[0]!.fn).toBe('get_transactions_by_ids')
    expect(captured.calls[0]!.args).toEqual({
      p_household_id: 'hh-1',
      p_transaction_ids: [UUID_A],
    })
  })

  it('deduplicates before sending', async () => {
    await getTransactionsByIds('hh-1', [UUID_A, UUID_A, UUID_B, UUID_A])
    expect(captured.calls[0]!.args.p_transaction_ids).toEqual([UUID_A, UUID_B])
  })

  it('answers an empty request locally, without a round trip', async () => {
    expect(await getTransactionsByIds('hh-1', [])).toEqual([])
    expect(captured.calls).toHaveLength(0)
  })

  it('caps at the real reconciliation bounds, not an invented number', async () => {
    // RECON_LIMITS.effects (1000) + RECON_LIMITS.matches (500).
    expect(TRANSACTION_LOOKUP_LIMIT).toBe(1500)
    const tooMany = Array.from({ length: 1501 }, (_, i) => `id-${i}`)
    await expect(getTransactionsByIds('hh-1', tooMany)).rejects.toThrow(/at most 1500/)
    expect(captured.calls).toHaveLength(0)
  })

  it('accepts exactly the cap', async () => {
    const exact = Array.from({ length: 1500 }, (_, i) => `id-${i}`)
    captured.data = []
    await expect(getTransactionsByIds('hh-1', exact)).resolves.toEqual([])
  })

  it('refuses a row of an unexpected shape', async () => {
    captured.data = [row(), { id: 'nope' }]
    await expect(getTransactionsByIds('hh-1', [UUID_A])).rejects.toThrow(/unexpected shape/)
  })

  it('refuses money that arrives as a number', async () => {
    captured.data = [row({ amount: 86.4 })]
    await expect(getTransactionsByIds('hh-1', [UUID_A])).rejects.toThrow(/unexpected shape/)
  })

  it('propagates an error rather than returning nothing', async () => {
    captured.error = { message: 'not a member of this household' }
    await expect(getTransactionsByIds('hh-1', [UUID_A])).rejects.toMatchObject({
      message: 'not a member of this household',
    })
  })
})

describe('F-9b-e-e-2 — an old transaction keeps its text, its score and its reason', () => {
  /**
   * One statement line and one effect pointing at a transaction that is FAR
   * older than the newest hundred in the household. The line's text overlaps
   * the transaction's, so `text_similar` should fire.
   */
  const effect = {
    transaction_id: UUID_A,
    account_id: '22222222-2222-4222-8222-222222222222',
    currency: 'RON',
    effect: '-86.4000',
    occurred_at: '2024-02-03',
  } as unknown as TransactionEffectRow

  const matches: StatementMatchRow[] = []

  const line = {
    account_id: '22222222-2222-4222-8222-222222222222',
    currency: 'RON',
    balance_delta: '-86.4000',
    booking_date: '2024-02-03',
    description: 'Cumparaturi saptamanale',
    merchant: 'Kaufland Bucuresti',
    external_id: null,
    reference: null,
  }

  // The literal widens to `string`; the cast is the fixture asserting it is
  // a valid row, which the validator tests above prove independently.
  const oldTransaction = row() as unknown as PagedTransaction

  it('the OLD behaviour: an absent transaction loses merchant and description', () => {
    // This is exactly what the capped list produced for an old row: the
    // effect was there, the transaction was not.
    const candidates = buildCandidates([effect], [], matches)
    expect(candidates).toHaveLength(1)
    expect(candidates[0]!.merchant).toBeNull()
    expect(candidates[0]!.description).toBeNull()
  })

  it('the OLD behaviour: the engine loses text_similar and up to 0.1 of the score', () => {
    const without = suggestMatches(line, buildCandidates([effect], [], matches)).suggestions
    const with_ = suggestMatches(
      line,
      buildCandidates([effect], [oldTransaction], matches),
    ).suggestions

    expect(without[0]!.reasons).not.toContain('text_similar')
    expect(with_[0]!.reasons).toContain('text_similar')
    expect(with_[0]!.score).toBeGreaterThan(without[0]!.score)
    // The text component is worth `0.1 * jaccard`; identical text is a full
    // overlap, so the gap is the whole 0.1.
    expect(with_[0]!.score - without[0]!.score).toBeCloseTo(0.1, 10)
  })

  it('the NEW behaviour: the lookup supplies exactly those two fields', async () => {
    captured.calls = []
    captured.error = null
    captured.data = [oldTransaction]

    const fetched = await getTransactionsByIds('hh-1', [UUID_A])
    const candidates = buildCandidates([effect], fetched, matches)

    expect(candidates[0]!.merchant).toBe('Kaufland Bucuresti')
    expect(candidates[0]!.description).toBe('Cumparaturi saptamanale')
  })

  it('the NEW behaviour: the score and the reasons are the engine own, unchanged', async () => {
    captured.calls = []
    captured.data = [oldTransaction]
    const fetched = await getTransactionsByIds('hh-1', [UUID_A])

    const viaLookup = suggestMatches(line, buildCandidates([effect], fetched, matches)).suggestions
    // The reference result: the same engine, fed the transaction directly.
    const viaDirect = suggestMatches(
      line,
      buildCandidates([effect], [oldTransaction], matches),
    ).suggestions

    expect(viaLookup).toEqual(viaDirect)
    expect(viaLookup[0]!.reasons).toContain('amount_exact')
    expect(viaLookup[0]!.reasons).toContain('date_same')
    expect(viaLookup[0]!.reasons).toContain('text_similar')
  })

  it('candidate ELIGIBILITY is untouched — only the two text fields changed', async () => {
    captured.calls = []
    captured.data = [oldTransaction]
    const fetched = await getTransactionsByIds('hh-1', [UUID_A])

    const enriched = buildCandidates([effect], fetched, matches)[0]!
    const bare = buildCandidates([effect], [], matches)[0]!

    expect(enriched.transaction_id).toBe(bare.transaction_id)
    expect(enriched.account_id).toBe(bare.account_id)
    expect(enriched.currency).toBe(bare.currency)
    expect(enriched.effect).toBe(bare.effect)
    expect(enriched.already_reconciled).toBe(bare.already_reconciled)
  })

  it('does not repair reference_match — that finding stays separate', () => {
    // `buildCandidates` still never populates `external_id`/`reference`, so
    // the engine's reference branch cannot fire. Out of scope here, and NOT
    // claimed as fixed.
    const candidates = buildCandidates([effect], [oldTransaction], matches)
    expect((candidates[0] as { external_id?: unknown }).external_id).toBeUndefined()
    expect((candidates[0] as { reference?: unknown }).reference).toBeUndefined()
    const suggestions = suggestMatches(
      { ...line, external_id: 'X1', reference: 'R1' },
      candidates,
    ).suggestions
    expect(suggestions[0]!.reasons).not.toContain('reference_match')
  })
})
