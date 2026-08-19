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
 */

const ROOT = process.cwd()
const read = (path: string) => readFileSync(resolve(ROOT, path), 'utf8')

const service = read('src/features/money/ledgerService.ts')
const model = read('src/features/money/ledgerModel.ts')
const hook = read('src/features/money/useLedger.ts')
const section = read('src/features/money/components/AccountLedgerSection.tsx')
const contract = read('src/features/money/ledgerContract.ts')

/** Source with block and line comments stripped — the prose here legitimately
 *  names the things the code must not do. */
function codeOnly(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

describe('the ledger read is scoped in the DATABASE', () => {
  it('filters by household_id', () => {
    expect(codeOnly(service)).toContain(".eq('household_id', householdId)")
  })

  it('filters by the account — both legs of a transfer', () => {
    expect(codeOnly(service)).toContain('account_id.eq.')
    expect(codeOnly(service)).toContain('to_account_id.eq.')
  })

  it('excludes archived rows in the query', () => {
    expect(codeOnly(service)).toContain(".eq('is_archived', false)")
  })

  it('never narrows by account in the client instead', () => {
    // A `.filter(...)`/`.find(...)` over rows here would mean the cap had
    // already been applied household-wide — the exact bug this service exists
    // to avoid.
    expect(codeOnly(service)).not.toMatch(/\.filter\(/)
    expect(codeOnly(service)).not.toMatch(/\.find\(/)
  })

  it('does not reuse the household-wide transactions list', () => {
    expect(codeOnly(service)).not.toContain('listTransactions')
  })

  it('asks for limit + 1 and returns a bounded page', () => {
    expect(codeOnly(service)).toContain('.limit(limit + 1)')
    expect(codeOnly(service)).toContain('bounded(')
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
    expect(codeOnly(hook)).toMatch(/queryKey:\s*\['transactions',/)
    const finance = read('src/features/finance/useFinance.ts')
    expect(finance).toContain("'transactions'")
  })

  it('is disabled until both ids exist', () => {
    expect(codeOnly(hook)).toContain('enabled: Boolean(householdId) && Boolean(accountId)')
  })
})

describe('no pagination was smuggled in — that is Gate 9b-e', () => {
  for (const [name, source] of Object.entries({ service, hook, model, section })) {
    it(`${name}: no cursor, offset, infinite query or count`, () => {
      const code = codeOnly(source)
      expect(code).not.toMatch(/useInfiniteQuery|getNextPageParam|\.range\(|offset|count:\s*'exact'/)
    })
  }
})
