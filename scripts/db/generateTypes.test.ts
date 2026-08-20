import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Premium 1.0 Gate 9b-e-i — the type-generation pipeline, pinned.
 *
 * These are structural tests, not a second implementation of the generator.
 * They run without Docker, so they can guard the pipeline in CI where the
 * database is not available: what they assert is that the generated file has
 * the properties the pipeline promises, and that the pipeline still contains
 * the guards which make it fail loudly instead of drifting.
 *
 * The generation itself is proved where it can be — against the local stack —
 * by `node scripts/db/generateTypes.mjs --check`, which regenerates twice and
 * compares byte-for-byte with the committed file.
 */

const ROOT = process.cwd()
const TYPES = readFileSync(join(ROOT, 'src/lib/supabase/database.types.ts'), 'utf8')
const SCRIPT = readFileSync(join(ROOT, 'scripts/db/generateTypes.mjs'), 'utf8')
const ALIASES = readFileSync(join(ROOT, 'scripts/db/typeAliases.ts.txt'), 'utf8')

describe('the generated file is machine-made and local-only', () => {
  it('says it is generated and names the one command that makes it', () => {
    expect(TYPES).toContain('GENERATED — do not edit by hand')
    expect(TYPES).toContain('node scripts/db/generateTypes.mjs')
  })

  /**
   * The defect at the root of F-9b-e-4: the committed file used to be produced
   * with `--linked`, against the remote project, so it described a schema the
   * migrations did not define and drifted 18 RPCs behind them.
   */
  it('is not generated from a remote project', () => {
    expect(TYPES).not.toContain('--linked')
    expect(SCRIPT).toContain("'npx supabase gen types typescript --local --schema public'")
    expect(SCRIPT).toContain('refused: --linked would contact a remote project')
  })

  it('contacts no host and reads no secret', () => {
    expect(SCRIPT).not.toMatch(/https?:\/\/(?!localhost|127\.0\.0\.1)/)
    expect(SCRIPT).not.toContain('SUPABASE_ACCESS_TOKEN')
    expect(SCRIPT).not.toContain('service_role')
    expect(SCRIPT).not.toContain('sb_secret')
  })
})

describe('the pipeline refuses to drift silently', () => {
  it('fails when a correction no longer matches instead of skipping it', () => {
    // Every correction routes through `must`, which throws.
    expect(SCRIPT).toContain('function must(condition, message)')
    expect(SCRIPT).toContain("throw new Error(`generateTypes: ${message}`)")
  })

  it.each([
    ['a target that vanished', 'not found in the generated Returns — it may have been renamed'],
    ['an argument that vanished', 'not found in the generated Args — it may have been renamed'],
    ['a correction that became unnecessary', 'is already nullable — remove this correction'],
    ['the generator starting to emit the field itself', 'remove this correction rather than double it'],
    ['a stale row-shape mapping', 'the row-shape mapping is stale'],
    ['an alias for a dropped table', 'which the schema no longer has'],
    ['a shape change that matches nothing', 'the generator output shape changed'],
  ])('has a hard failure for %s', (_case, message) => {
    expect(SCRIPT).toContain(message)
  })

  it('proves determinism on every run rather than claiming it', () => {
    expect(SCRIPT).toContain('two consecutive generations differed')
    expect(SCRIPT).toContain('const second = build()')
  })

  it('verifies the row-shape claim against the catalog instead of assuming it', () => {
    expect(SCRIPT).toContain('information_schema.columns')
    expect(SCRIPT).toContain('is not a column of public.')
  })
})

describe('the corrections the generator cannot make itself', () => {
  it('carries the PostgrestVersion the installed client reads', () => {
    expect(TYPES).toContain('__InternalSupabase: {')
    expect(TYPES).toMatch(/PostgrestVersion: "\d+\.\d+"/)
  })

  it('keeps nullable RPC result columns nullable', () => {
    const page = TYPES.slice(TYPES.indexOf('      list_transactions_page: {'))
    expect(page).toContain('base_amount: string | null')
    expect(page).toContain('to_amount: string | null')
    expect(page).toContain('merchant: string | null')
    // …and does NOT weaken the ones that are genuinely non-null.
    expect(page).toContain('amount: string\n')
    expect(page).toContain('id: string\n')
  })

  it('lets optional RPC arguments be passed as an explicit null', () => {
    const page = TYPES.slice(TYPES.indexOf('      list_transactions_page: {'))
    expect(page).toContain('p_search?: string | null')
    expect(page).toContain('p_account_id?: string | null')
    // The household is never nullable: a caller passing null is a real bug.
    expect(page).toContain('p_household_id: string\n')
  })

  it('keeps the convenience aliases the app imports', () => {
    expect(TYPES).toContain("export type ProfileRow = Tbl['profiles']['Row']")
    expect(TYPES).toContain("export type TransactionRow = Tbl['transactions']['Row']")
    expect(ALIASES).toContain("type Tbl = Database['public']['Tables']")
  })
})

describe('every RPC the application calls is typed', () => {
  it.each([
    'list_transactions_page',
    'list_transaction_currencies',
    'get_transactions_by_ids',
    'list_account_ledger_page',
    'summarize_essential_spend',
    'transaction_search_key',
    'get_household_entitlements',
    'household_plan_snapshot',
    'record_receipt_expense',
    'update_receipt_expense',
    'ensure_personal_setup',
  ])('%s is present', (fn) => {
    expect(TYPES).toContain(`      ${fn}: {`)
  })

  it('list_transactions_page carries p_search', () => {
    const page = TYPES.slice(TYPES.indexOf('      list_transactions_page: {'))
    expect(page.slice(0, page.indexOf('Returns'))).toContain('p_search')
  })

  it('the generated search columns are represented', () => {
    const txn = TYPES.slice(TYPES.indexOf('      transactions: {'))
    expect(txn).toContain('merchant_search: string | null')
    expect(txn).toContain('description_search: string | null')
  })
})

describe('RPC money is typed as the exact decimal string it now is', () => {
  /**
   * Finding F-9b-e-h-1. These three used to return `numeric`, which PostgREST
   * serialises as a JSON number — so the generated type said `number` and was
   * telling the truth about a schema that was itself wrong. The migration made
   * them `text`; these assertions make a silent revert impossible.
   */
  it.each(['list_transactions_page', 'get_transactions_by_ids', 'list_account_ledger_page'])(
    '%s returns money as string',
    (fn) => {
      const block = TYPES.slice(TYPES.indexOf(`      ${fn}: {`))
      const returns = block.slice(block.indexOf('Returns: {'), block.indexOf('\n      }'))
      expect(returns).toContain('amount: string')
      expect(returns).toContain('base_amount: string | null')
      expect(returns).toContain('to_amount: string | null')
      expect(returns).not.toMatch(/\bamount: number/)
    },
  )

  it('the transactions TABLE keeps generator-native numeric typing', () => {
    // The column really is `numeric`. The app reads it through `MONEY_SELECT`,
    // which casts `amount::text` in the query and types the result itself, so
    // overriding the table row here would describe the column incorrectly.
    const txn = TYPES.slice(TYPES.indexOf('      transactions: {'))
    expect(txn.slice(0, txn.indexOf('Insert:'))).toContain('amount: number')
  })

  it('the receipts table no longer carries an inconsistent manual override', () => {
    // These are `numeric(20,4)`, exactly like `transactions.amount`. The old
    // file typed them `string` while typing transactions `number` — one
    // convention applied to one table.
    const receipts = TYPES.slice(TYPES.indexOf('      receipts: {'))
    expect(receipts.slice(0, receipts.indexOf('Insert:'))).toContain('receipt_total: number')
  })
})

describe('the missing-RPC boundary casts are gone and must not return', () => {
  /**
   * All four consumers, with no exception left.
   *
   * Gate 9b-e-i removed three and had to leave the ledger's in place: that gate
   * protected `ledgerService.ts` from modification while also asking for its
   * obsolete cast to go. Gate 9b-e-j resolved the conflict by explicit owner
   * authorisation, so the list is complete and F-9b-e-2 closes with it.
   */
  const CONSUMERS = [
    'src/features/money/transactionsPageService.ts',
    'src/features/reconciliation/transactionLookupService.ts',
    'src/features/planning/essentialSpendService.ts',
    'src/features/money/ledgerService.ts',
  ]

  it.each(CONSUMERS)('%s no longer casts the rpc client', (file) => {
    const src = readFileSync(join(ROOT, file), 'utf8')
    expect(src).not.toContain('rpc as unknown as')
    expect(src).toContain("getSupabaseClient().rpc('")
  })

  /**
   * Removing a cast must not become an excuse to remove the check. A static
   * type is a promise about the schema; a validator is a check on the response.
   * F-9b-e-h-1 is precisely what the second one catches and the first cannot.
   */
  it('keeps the runtime money validation that static types cannot replace', () => {
    const service = readFileSync(join(ROOT, 'src/features/money/transactionsPageService.ts'), 'utf8')
    expect(service).toContain('function isMoneyString')
    expect(service).toContain("typeof value === 'string'")
    expect(service).toContain('transactions page contained a row of an unexpected shape')
  })

  it('the ledger calls list_account_ledger_page through the generated contract', () => {
    const src = readFileSync(join(ROOT, 'src/features/money/ledgerService.ts'), 'utf8')
    expect(src).toContain("getSupabaseClient().rpc('list_account_ledger_page'")
    expect(src).not.toContain('rpc as unknown as')
    // Every argument survives the removal — the cast went, the call did not.
    for (const arg of [
      'p_household_id', 'p_account_id', 'p_limit',
      'p_cursor_occurred_at', 'p_cursor_created_at', 'p_cursor_id',
    ]) {
      expect(src).toContain(arg)
    }
  })

  it('the ledger keeps its runtime validation, sentinel and error propagation', () => {
    const src = readFileSync(join(ROOT, 'src/features/money/ledgerService.ts'), 'utf8')
    expect(src).toContain('function isLedgerRow')
    expect(src).toContain('rows.filter(isLedgerRow)')
    expect(src).toContain('ledger page contained a row of an unexpected shape')
    expect(src).toContain('if (error) throw error')
    expect(src).toContain('bounded(valid, limit)')
  })

  /**
   * The ledger's money is typed `string` by `LedgerTransaction`, and since
   * Gate 9b-e-i the RPC really returns `numeric(20,4)::text`. The generated
   * Returns block is what now makes that claim checkable at compile time —
   * before, the cast erased it and a JSON number passed unnoticed.
   */
  it('the generated ledger contract types money as an exact decimal string', () => {
    const block = TYPES.slice(TYPES.indexOf('      list_account_ledger_page: {'))
    const returns = block.slice(block.indexOf('Returns: {'), block.indexOf('\n      }'))
    expect(returns).toContain('amount: string')
    expect(returns).toContain('base_amount: string | null')
    expect(returns).toContain('to_amount: string | null')
    expect(returns).not.toMatch(/\bamount: number/)
  })

  it('still refuses money that arrives as a number', () => {
    const service = readFileSync(join(ROOT, 'src/features/money/transactionsPageService.ts'), 'utf8')
    // The validator must not have been loosened to `typeof v === 'number'`.
    expect(service).not.toMatch(/typeof\s+\w+\.amount\s*===\s*'number'/)
    expect(service).toContain('DECIMAL.test(value)')
  })
})
