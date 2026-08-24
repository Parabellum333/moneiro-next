import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Premium 1.0 Gate 9b-e-e-b — the pagination contract, asserted against the
 * REAL source and the REAL diff rather than against intentions.
 *
 * Gate 9b-e-e-a demonstrated that the previous ordering was not total, that
 * `created_at` was ordered by and never selected, and that every filter ran
 * client-side over one capped page. These tests make each of those a permanent
 * property of the code rather than a fact about one afternoon.
 */
const ROOT = process.cwd()
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8')
const TRANSACTION_PAGE_GATE_COMMIT = '133b98503e7f8179aa7f4b39f784f678e378e7da'

/** SQL with comments stripped, so prose about a keyword never passes a check. */
function sqlCodeOnly(source: string): string {
  return source.replace(/--[^\n]*/g, '')
}

/** TypeScript with line and block comments stripped, for the same reason. */
function codeOnly(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
}

const MIGRATION = (() => {
  const dir = join(ROOT, 'supabase/migrations')
  const file = readdirSync(dir).find((f) => f.endsWith('_transactions_keyset_pagination.sql'))
  if (!file) throw new Error('the transactions pagination migration is missing')
  return sqlCodeOnly(readFileSync(join(dir, file), 'utf8')).toLowerCase()
})()

const SERVICE = codeOnly(read('src/features/money/transactionsPageService.ts'))
const HOOK = codeOnly(read('src/features/money/useTransactionsPage.ts'))
const LOOKUP = codeOnly(read('src/features/reconciliation/transactionLookupService.ts'))

describe('the read is keyset, never offset', () => {
  it('the migration uses no offset, no range and no count', () => {
    expect(MIGRATION).not.toMatch(/\boffset\s+\d/)
    expect(MIGRATION).not.toMatch(/\bcount\s*\(/)
    // The word "range" appears in the inverted-range refusal MESSAGE, which is
    // prose inside a RAISE rather than a range clause, so the check is for the
    // clause: PostgREST's `.range(` or SQL's `offset N`.
    expect(MIGRATION).not.toMatch(/\brange\s*\(/)
  })

  it('the client sends no offset, range or count parameter', () => {
    for (const source of [SERVICE, HOOK]) {
      expect(source).not.toMatch(/p_offset|\boffset\b|\.range\(/)
      expect(source).not.toMatch(/count:\s*['"]exact['"]/)
    }
  })

  it('the client never asks PostgREST for a total', () => {
    expect(SERVICE).not.toContain('head: true')
    expect(SERVICE).not.toMatch(/count:/)
  })
})

describe('the ordering is total', () => {
  it('the PAGE function orders by all three keys, descending', () => {
    // Scoped to the paginated function: `list_transaction_currencies` sorts a
    // small distinct label list, where a keyset order would be meaningless.
    const page = MIGRATION.slice(
      MIGRATION.indexOf('create or replace function public.list_transactions_page'),
      MIGRATION.indexOf('create or replace function public.list_transaction_currencies'),
    )
    const orders = page.match(/order by[^;]*/g) ?? []
    expect(orders.length).toBeGreaterThan(0)
    for (const clause of orders) {
      expect(clause, `not a total order: ${clause}`).toMatch(
        /t\.occurred_at desc, t\.created_at desc, t\.id desc/,
      )
    }
  })

  it('the cursor comparison uses all three columns as a row value', () => {
    expect(MIGRATION).toContain('(t.occurred_at, t.created_at, t.id)')
    expect(MIGRATION).toContain('(p_cursor_occurred_at, p_cursor_created_at, p_cursor_id)')
  })

  it('a partial cursor is refused rather than silently degraded', () => {
    expect(MIGRATION).toContain('v_cursor_parts not in (0, 3)')
    expect(MIGRATION).toContain("errcode = '22023'")
  })

  it('the client cursor carries all three coordinates', () => {
    expect(SERVICE).toContain('occurredAt')
    expect(SERVICE).toContain('createdAt')
    expect(SERVICE).toMatch(/id:\s*last\.id/)
  })
})

describe('created_at is returned — without it no cursor exists', () => {
  it('the RPC declares it in its return table', () => {
    expect(MIGRATION).toContain('created_at timestamptz')
  })

  it('the RPC selects it', () => {
    expect(MIGRATION).toContain('t.created_at')
  })

  it('the validator refuses a row without it', () => {
    expect(SERVICE).toContain('row.created_at')
  })
})

describe('the six structural filters live in the database', () => {
  it.each([
    'p_account_id', 'p_category_id', 'p_without_category',
    'p_type', 'p_currency', 'p_date_from', 'p_date_to',
  ])('the migration accepts %s', (param) => {
    expect(MIGRATION).toContain(param)
  })

  it('account and currency each test BOTH transfer legs', () => {
    expect(MIGRATION).toContain('t.account_id = p_account_id')
    expect(MIGRATION).toContain('t.to_account_id = p_account_id')
    expect(MIGRATION).toContain('t.currency = p_currency')
    expect(MIGRATION).toContain('t.to_currency = p_currency')
  })

  it('a transfer is never emitted twice — no union over the legs', () => {
    // The account ledger legitimately unions the two legs because a row there
    // is a LEG. A general list row is a TRANSACTION, so a union would double
    // every transfer that matched on both sides.
    expect(MIGRATION).not.toContain('union all')
  })

  it('archived rows are excluded and pending rows are not', () => {
    expect(MIGRATION).toContain('t.is_archived = false')
    expect(MIGRATION).not.toMatch(/t\.status\s*=\s*'cleared'/)
  })
})

describe('the client applies only the text filter', () => {
  const FILTERS = codeOnly(read('src/features/money/transactionFilters.ts'))

  it('exposes no client-side structural predicate any more', () => {
    for (const gone of ['matchesAccount', 'matchesCategory', 'matchesCurrency', 'matchesDateRange']) {
      expect(FILTERS).not.toContain(gone)
    }
  })

  it('still normalises diacritics for the text filter', () => {
    expect(FILTERS).toContain('normalize(')
    expect(FILTERS).toContain('Diacritic')
  })

  it('offers the four domain types statically, never derived from rows', () => {
    expect(FILTERS).toContain('TRANSACTION_TYPE_OPTIONS')
    expect(FILTERS).not.toContain('typesIn')
    expect(FILTERS).not.toContain('currenciesIn')
  })
})

describe('the id lookup is a POST body, not a giant URL', () => {
  it('never builds an `.in(...)` filter', () => {
    expect(LOOKUP).not.toMatch(/\.in\(/)
    expect(LOOKUP).toContain('get_transactions_by_ids')
  })

  it('caps at the real reconciliation bounds', () => {
    expect(LOOKUP).toContain('RECON_LIMITS.effects + RECON_LIMITS.matches')
    expect(MIGRATION).toContain('1500')
  })
})

describe('security', () => {
  it('every new function is SECURITY INVOKER with a pinned search_path', () => {
    const definitions = MIGRATION.match(/create or replace function[\s\S]*?\$\$/g) ?? []
    expect(definitions.length).toBe(3)
    for (const fn of definitions) {
      expect(fn).toContain('security invoker')
      expect(fn).toContain("set search_path = ''")
      expect(fn).not.toContain('security definer')
    }
  })

  it('never reaches for a service role or auth.role()', () => {
    expect(MIGRATION).not.toContain('service_role')
    expect(MIGRATION).not.toContain('auth.role()')
  })

  it('revokes EXECUTE from PUBLIC and anon, grants it to authenticated', () => {
    expect((MIGRATION.match(/revoke all on function/g) ?? []).length).toBe(3)
    expect((MIGRATION.match(/from public, anon/g) ?? []).length).toBe(3)
    expect((MIGRATION.match(/to authenticated/g) ?? []).length).toBe(3)
  })

  it('checks household membership in every function', () => {
    expect((MIGRATION.match(/public\.household_members m/g) ?? []).length).toBe(3)
    expect((MIGRATION.match(/errcode = '42501'/g) ?? []).length).toBeGreaterThanOrEqual(3)
  })

  it('refuses a foreign account or category paired with an own household', () => {
    expect(MIGRATION).toContain('account does not belong to this household')
    expect(MIGRATION).toContain('category does not belong to this household')
  })
})

describe('what this gate must NOT have touched', () => {
  const changed = execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n')
    .map((line) => line.slice(3).trim())
    .filter(Boolean)

  /**
   * Gate 9b-e-e-b asserted that `database.types.ts` was NOT touched, because
   * that gate deliberately used a boundary cast rather than regenerating a file
   * whose generation was known to be lossy (F-9b-e-4).
   *
   * Gate 9b-e-i removed the reason for that rule: generation is now lossless,
   * local-only and reproducible, so the file IS regenerated and the cast is
   * gone. Freezing the file would now freeze in the drift.
   *
   * The invariant that assertion really protected — "nobody hand-edits this
   * file, and it never comes from a remote project" — is stronger now and is
   * enforced where it belongs: `node scripts/db/generateTypes.mjs --check`
   * fails if the committed file differs from what the local migrations
   * generate, and `generateTypes.test.ts` pins the pipeline itself.
   */
  it('keeps database.types.ts machine-generated rather than hand-edited', () => {
    const types = readFileSync(join(ROOT, 'src/lib/supabase/database.types.ts'), 'utf8')
    expect(types).toContain('GENERATED — do not edit by hand')
    expect(types).toContain('node scripts/db/generateTypes.mjs')
    // The old header pointed at the linked REMOTE project. It must not return.
    expect(types).not.toContain('--linked')
  })

  it.each([
    'src/features/planning/safeToSpend.ts',
    'src/features/planning/domain/emergencyFund.ts',
    'src/features/money/useLedger.ts',
    'src/features/money/ledgerModel.ts',
    'src/features/reconciliation/domain/statementMatchingEngine.ts',
    'src/features/reconciliation/reconMatching.ts',
  ])('leaves %s alone', (file) => {
    expect(changed).not.toContain(file)
  })

  /**
   * `ledgerService.ts` left this frozen list in Gate 9b-e-j.
   *
   * It was frozen because Gate 9b-e-e-b had no business touching the ledger.
   * Gate 9b-e-j had exactly one piece of business there — deleting the
   * missing-RPC cast that Gate 9b-e-i had made obsolete but was forbidden to
   * remove — so the freeze is replaced by assertions on what actually had to
   * stay true. A file-level freeze was only ever a proxy for these.
   */
  it('keeps the ledger read behaviourally identical', () => {
    const ledger = read('src/features/money/ledgerService.ts')

    // The same RPC, with every argument it always had.
    expect(ledger).toContain("getSupabaseClient().rpc('list_account_ledger_page'")
    for (const arg of [
      'p_household_id', 'p_account_id', 'p_limit',
      'p_cursor_occurred_at', 'p_cursor_created_at', 'p_cursor_id',
    ]) {
      expect(ledger).toContain(arg)
    }

    // Cursor semantics, sentinel, validation and error propagation, unchanged.
    expect(ledger).toContain('export function cursorAfter')
    expect(ledger).toContain('function isLedgerRow')
    expect(ledger).toContain('rows.filter(isLedgerRow)')
    expect(ledger).toContain('ledger page contained a row of an unexpected shape')
    expect(ledger).toContain('if (error) throw error')
    expect(ledger).toContain('bounded(valid, limit)')

    // The cast, and nothing else, is gone.
    expect(ledger).not.toContain('rpc as unknown as')
  })

  /**
   * This is historical proof about the transaction-pagination gate itself,
   * not a permanent ban on future explicitly-authorized dependencies. Pin the
   * assertion to that gate's immutable commit instead of the current worktree.
   *
   * `package.json` is no longer frozen outright, because Gate 9b-e-i added
   * three script entries (`db:types`, `db:types:check`, `test:db:wire`). What
   * actually matters is asserted directly instead: no dependency moved, and the
   * lockfile is untouched. A frozen file was a proxy for that; this is the
   * thing itself.
   */
  it('leaves the workflows and the lockfile alone', () => {
    const gateFiles = execFileSync(
      'git',
      ['diff', '--name-only', `${TRANSACTION_PAGE_GATE_COMMIT}^`, TRANSACTION_PAGE_GATE_COMMIT],
      { cwd: ROOT, encoding: 'utf8' },
    ).split('\n').filter(Boolean)
    for (const file of gateFiles) {
      expect(file).not.toMatch(/^\.github\//)
      expect(file).not.toBe('package-lock.json')
    }
  })

  it('added no dependency in the transaction-pagination gate', () => {
    const pkg = JSON.parse(execFileSync(
      'git', ['show', `${TRANSACTION_PAGE_GATE_COMMIT}:package.json`],
      { cwd: ROOT, encoding: 'utf8' },
    )) as {
      dependencies: Record<string, string>
      devDependencies: Record<string, string>
    }
    const parent = JSON.parse(
      execFileSync('git', ['show', `${TRANSACTION_PAGE_GATE_COMMIT}^:package.json`], { cwd: ROOT, encoding: 'utf8' }),
    ) as { dependencies: Record<string, string>; devDependencies: Record<string, string> }

    expect(pkg.dependencies).toEqual(parent.dependencies)
    expect(pkg.devDependencies).toEqual(parent.devDependencies)
  })

  it('leaves Today functionally untouched', () => {
    // Today keeps the capped `useTransactions()` for now: its own bounded 6+1
    // query is Lot 2, deliberately not this gate.
    const today = read('src/features/today/TodayPage.tsx')
    expect(today).toContain('useTransactions')
    expect(today).not.toContain('useTransactionsPage')
    expect(read('src/features/today/todayModel.ts')).toContain('RECENT_TRANSACTIONS_LIMIT = 6')
  })
})
