import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Premium 1.0 Gate 9b-d-a — the ledger's structural contract, read from the
 * source itself.
 *
 * Behavioural tests can prove the query is scoped TODAY. They cannot prove
 * that the ledger never grew a second, unscoped path, that the pure view never
 * reached for Supabase, or that a float helper never crept into the money
 * maths. Those are properties of the FILES, so they are asserted on the files
 * — the same convention `reconcileFinancialContract.test.ts` uses.
 *
 * Gate 9b-e-b moved the read from a single PostgREST page to a keyset RPC, so
 * the scope assertions moved with it: the narrowing now lives in
 * `list_account_ledger_page`, and the SQL contract itself is proved against
 * real PostgreSQL in `supabase/tests/ledger_keyset_pagination.test.sql`. What
 * is asserted here is that the CLIENT still cannot bypass it.
 */

const ROOT = process.cwd()
const read = (path: string) => readFileSync(resolve(ROOT, path), 'utf8')

const service = read('src/features/money/ledgerService.ts')
const model = read('src/features/money/ledgerModel.ts')
const hook = read('src/features/money/useLedger.ts')
const section = read('src/features/money/components/AccountLedgerSection.tsx')
const contract = read('src/features/money/ledgerContract.ts')
const migration = read('supabase/migrations/20260819140812_ledger_keyset_pagination.sql')

/** Source with block and line comments stripped — the prose here legitimately
 *  names the things the code must not do. */
function codeOnly(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

/** SQL needs its own stripper: `--` is a comment there, and the prose in this
 *  migration legitimately names the things the statements must not do. */
function sqlCodeOnly(source: string): string {
  return source.replace(/^\s*--.*$/gm, '')
}

describe('the ledger read is scoped in the DATABASE', () => {
  it('goes through the account-scoped RPC, never a raw table read', () => {
    const code = codeOnly(service)
    expect(code).toContain("'list_account_ledger_page'")
    // No `.from('transactions')` — that would be a second, unscoped path.
    expect(code).not.toMatch(/\.from\(/)
  })

  it('passes the household AND the account to the database', () => {
    const code = codeOnly(service)
    expect(code).toContain('p_household_id: householdId')
    expect(code).toContain('p_account_id: accountId')
  })

  it('never narrows in the client instead', () => {
    const code = codeOnly(service)
    // `.filter(isLedgerRow)` is a SHAPE check, not a narrowing of scope; any
    // `.find()` or account/household comparison here would be the real bug.
    expect(code).not.toMatch(/\.find\(/)
    // A real scope comparison here would be the bug; `typeof row.account_id
    // === 'string'` in the shape check is not one.
    expect(code).not.toMatch(/row\.account_id === accountId|row\.household_id === householdId/)
  })

  it('does not reuse the household-wide transactions list', () => {
    expect(codeOnly(service)).not.toContain('listTransactions')
  })

  it('the SQL scopes household, account, both legs and archived rows', () => {
    const code = sqlCodeOnly(migration)
    expect(code).toContain('t.household_id = p_household_id')
    expect(code).toContain('t.account_id = p_account_id')
    expect(code).toContain('t.to_account_id = p_account_id')
    expect(code).toContain('t.is_archived = false')
  })

  it('the SQL uses UNION ALL for the two legs, never a deduplicating UNION', () => {
    const code = sqlCodeOnly(migration)
    expect(code).toMatch(/union all/i)
    expect(code).not.toMatch(/\bunion\s+(?!all)/i)
  })

  it('the SQL orders by the full total order, on the union', () => {
    expect(sqlCodeOnly(migration)).toMatch(
      /order by page\.occurred_at desc, page\.created_at desc, page\.id desc/i,
    )
  })

  it('the SQL asks for limit + 1 so truncation is measured by a sentinel', () => {
    expect(sqlCodeOnly(migration)).toMatch(/limit v_limit \+ 1/i)
  })

  it('the SQL caps the limit in the DATABASE, not only in the client', () => {
    expect(sqlCodeOnly(migration)).toMatch(/least\(greatest\(coalesce\(p_limit, 100\), 1\), 100\)/i)
  })

  it('the SQL refuses a partial cursor rather than degrading the keyset', () => {
    const code = sqlCodeOnly(migration)
    expect(code).toMatch(/v_cursor_parts not in \(0, 3\)/i)
    expect(code).toMatch(/raise exception/i)
  })

  it('the function is SECURITY INVOKER with a pinned search_path', () => {
    const code = sqlCodeOnly(migration)
    expect(code).toMatch(/security invoker/i)
    expect(code).toMatch(/set search_path = ''/i)
    expect(code).not.toMatch(/security definer/i)
  })

  it('privileges are least-privilege: no PUBLIC, no anon, EXECUTE for authenticated', () => {
    const code = sqlCodeOnly(migration)
    expect(code).toMatch(/revoke all on function[\s\S]*from public, anon/i)
    expect(code).toMatch(/grant execute on function[\s\S]*to authenticated/i)
    expect(code).not.toMatch(/to anon/i)
    expect(code).not.toMatch(/service_role/i)
  })

  it('the migration adds an index per leg, in the keyset order', () => {
    const code = sqlCodeOnly(migration)
    expect(code).toContain('transactions_ledger_source_idx')
    expect(code).toContain('transactions_ledger_destination_idx')
    expect(code).toMatch(/occurred_at desc,\s*created_at desc,\s*id desc/i)
    // Existing indexes are left alone — deciding they are redundant needs
    // EXPLAIN against real data, not an assumption.
    expect(code).not.toMatch(/drop index/i)
  })
})

describe('the money maths is exact, and there is only one of it', () => {
  const financialSources = { model, contract }

  for (const [name, source] of Object.entries(financialSources)) {
    it(`${name}: no float arithmetic on money`, () => {
      const code = codeOnly(source)
      expect(code, 'Number() on money').not.toMatch(/\bNumber\(/)
      expect(code, 'parseFloat').not.toMatch(/parseFloat/)
      expect(code, 'parseInt').not.toMatch(/parseInt/)
      expect(code, 'toFixed').not.toMatch(/toFixed/)
    })
  }

  it('the model uses the existing exact helpers, not a new parallel one', () => {
    expect(model).toContain("from '@/features/finance/money'")
    expect(codeOnly(model)).toContain('toMinorUnits')
    expect(codeOnly(model)).toContain('fromMinorUnits')
  })

  it('the signed effect comes from the canonical helper, never re-derived', () => {
    expect(model).toContain("effectOnAccount")
    expect(model).toContain("from '@/features/reconciliation/domain/transactionEffect'")
    // No local sign table: that would be a second source of truth for the very
    // thing `transaction_effects` already defines.
    const code = codeOnly(model)
    expect(code).not.toMatch(/case 'income'/)
    expect(code).not.toMatch(/type === 'income'/)
  })

  it('no currency conversion anywhere in the ledger', () => {
    for (const source of [model, section, service, contract]) {
      const code = codeOnly(source)
      expect(code).not.toMatch(/exchange_rate|convertMoney|toBaseCurrency|base_amount\s*\*/)
    }
  })
})

describe('the view is pure', () => {
  it('the section never touches Supabase, a query or a mutation', () => {
    const code = codeOnly(section)
    expect(code).not.toMatch(/getSupabaseClient|supabase/)
    expect(code).not.toMatch(/useQuery|useMutation|useQueryClient/)
  })

  it('the section does no routing of its own', () => {
    const code = codeOnly(section)
    expect(code).not.toMatch(/useNavigate|useParams|useSearchParams/)
  })

  it('the section derives no balance — it renders the model it is given', () => {
    const code = codeOnly(section)
    expect(code).not.toMatch(/toMinorUnits|fromMinorUnits|effectOnAccount/)
  })
})

describe('the query key is scoped, and reachable by the existing invalidation', () => {
  it('includes the household and the account', () => {
    expect(hook).toContain('householdId')
    expect(hook).toContain('accountId')
  })

  it('starts with the transactions prefix that useInvalidateFinance already invalidates', () => {
    expect(codeOnly(hook)).toMatch(/\[\s*'transactions',/)
    const finance = read('src/features/finance/useFinance.ts')
    expect(finance).toContain("'transactions'")
  })

  it('an invalidation of that prefix RESETS the pages, it does not refetch them', () => {
    // TanStack refetches every loaded page on invalidation, each with the
    // cursor it was originally fetched with — and those cursors can be stale.
    const code = codeOnly(hook)
    expect(code).toContain('resetQueries')
  })

  it('carries a contract version, so a Gate 9b-d cache entry cannot be reused', () => {
    expect(codeOnly(hook)).toContain('CONTRACT_VERSION')
  })

  it('is disabled until both ids exist', () => {
    expect(codeOnly(hook)).toContain('enabled: Boolean(householdId) && Boolean(accountId)')
  })
})

describe('the pagination is KEYSET — never offset, never a count', () => {
  for (const [name, source] of Object.entries({ service, hook, model, section, migration })) {
    it(`${name}: no offset, no range, no exact count`, () => {
      const code = codeOnly(source)
      expect(code).not.toMatch(/\.range\(/)
      expect(code).not.toMatch(/\boffset\b/i)
      expect(code).not.toMatch(/count:\s*'exact'/)
      expect(code).not.toMatch(/count\(\*\)/i)
    })
  }

  it('the cursor is a typed triple, never a bare string', () => {
    const code = codeOnly(service)
    expect(code).toMatch(/interface LedgerCursor\s*\{[\s\S]*occurredAt: string[\s\S]*createdAt: string[\s\S]*id: string/)
  })

  it('the next cursor comes from the last row, never from a count or an index', () => {
    expect(codeOnly(service)).toContain('rows.at(-1)')
    expect(codeOnly(hook)).toContain('cursorAfter(lastPage.rows)')
  })

  it('the model still withholds the running balance while the history is partial', () => {
    // The rule is unchanged by pagination: only its SOURCE moved, from one
    // page's sentinel to "more pages exist".
    expect(codeOnly(model)).toContain('canShowRunningBalance')
    expect(codeOnly(contract)).toMatch(/return !list\.isTruncated/)
  })
})
