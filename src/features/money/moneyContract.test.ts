import { readdirSync, readFileSync, statSync } from 'node:fs'

import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { isMoneyTab, MONEY_TABS, TRANSACTIONS_QUERY_LIMIT } from './moneyContract'



/**

 * Premium 1.0 Gate 9a — the safety contract, enforced statically rather than

 * by review:

 *

 *  1. Money adds NO query, NO service call and NO Supabase access of its own —

 *     every surface reads a household-scoped hook that already existed.

 *  2. Money duplicates no business logic: one transaction form, one list, one

 *     account wizard, one archive path.

 *  3. Nothing in Money restores an archived row (out of scope for Gate 9).

 *  4. Money performs no float money arithmetic and no currency conversion.

 */



function walk(dir: string, out: string[] = []): string[] {

  for (const name of readdirSync(dir)) {

    const p = join(dir, name)

    if (statSync(p).isDirectory()) walk(p, out)

    else if (/\.(ts|tsx)$/.test(p)) out.push(p.replace(/\\/g, '/'))

  }

  return out

}



const ALL = walk('src/features/money')

const SOURCES = ALL.filter((f) => !f.endsWith('.test.ts') && !f.endsWith('.test.tsx'))

/**
 * Gate 9b-d-a — the deliberate read exceptions, named file by file.
 * Gate 9b-e-e-b — the list grew from two to four, and here is why.
 *
 * Gate 9a's rule was that Money must not smuggle in ad-hoc reads. Two gates
 * have since needed a read Money genuinely did not have, and in BOTH cases for
 * the same underlying reason: the household-wide transactions query caps at
 * 100 rows BEFORE any narrowing, so filtering it client-side shows a fraction
 * of the data and presents it as the data.
 *
 *   * 9b-d-a — the per-account ledger.
 *   * 9b-e-e-b — the general list itself. Once the six structural filters move
 *     into the database, Money owns a real paginated read: `useInfiniteQuery`,
 *     a keyset cursor, and a household-scoped currency list for the filter
 *     options.
 *
 * So the rule is narrowed, not dropped. Exactly four files may read, they are
 * named here, and `ledgerScope.test.ts` plus
 * `transactionsPageService.test.ts` hold them to being household-scoped,
 * bounded by a `limit + 1` sentinel, and free of client-side narrowing. Every
 * other file in Money is still forbidden from querying at all.
 */
const LEDGER_READ_EXCEPTIONS = [
  'src/features/money/ledgerService.ts',
  'src/features/money/useLedger.ts',
  'src/features/money/transactionsPageService.ts',
  'src/features/money/useTransactionsPage.ts',
]

const NON_LEDGER_SOURCES = SOURCES.filter((f) => !LEDGER_READ_EXCEPTIONS.includes(f))

const read = (file: string) => readFileSync(file, 'utf8')



describe('the read exceptions are exactly four files, and they exist', () => {

  it('every excepted path is a real source file', () => {

    for (const path of LEDGER_READ_EXCEPTIONS) {

      expect(SOURCES, `${path} is not a Money source file`).toContain(path)

    }

  })



  it('the exception is exactly the four named files', () => {

    // It grew once, deliberately, in Gate 9b-e-e-b. Any further growth must be
    // a decision, not an accident, which is what this number enforces.

    expect(LEDGER_READ_EXCEPTIONS).toHaveLength(4)

  })



  it('the named exceptions are the only files in Money that query at all', () => {

    const querying = SOURCES.filter((f) =>

      /getSupabaseClient|\buseQuery\(|\buseMutation\(|\buseInfiniteQuery\b/.test(read(f)),

    )

    expect(querying.sort()).toEqual([...LEDGER_READ_EXCEPTIONS].sort())

  })

})



describe('Money touches the database only through the hooks that already existed', () => {

  it('never imports the Supabase client, and never issues a query of its own', () => {

    const offenders = NON_LEDGER_SOURCES.filter((f) =>

      /getSupabaseClient|supabase\s*\.\s*from\(|\.rpc\(/.test(read(f)),

    )

    expect(

      offenders,

      `Money must not query directly:\n${offenders.join('\n')}`,

    ).toEqual([])

  })



  it('never declares its own useQuery/useMutation — no new query key, no new cache entry', () => {

    const offenders = NON_LEDGER_SOURCES.filter((f) => /\buseQuery\(|\buseMutation\(/.test(read(f)))

    expect(offenders).toEqual([])

  })



  it('reads accounts, transactions and categories from the shared, household-scoped hooks', () => {

    const page = read('src/features/money/MoneyPage.tsx')

    expect(page).toContain("from '@/features/finance/useFinance'")

    // Gate 9b-e-e-b — `useTransactions` is gone from Money on purpose: the
    // capped household-wide list is exactly what pagination replaces. Accounts
    // and categories still come from the shared hooks.

    for (const hook of ['useAccounts', 'useCategories']) {

      expect(page).toContain(hook)

    }

    expect(page).not.toContain('useTransactions(')

    expect(page).toContain('useTransactionsPage')

  })



  it('the hooks it uses are all scoped by household id and disabled without one', () => {

    const hooks = read('src/features/finance/useFinance.ts')

    for (const block of ['useAccounts', 'useCategories']) {

      const start = hooks.indexOf(`export function ${block}(`)

      expect(start, `${block} not found`).toBeGreaterThan(-1)

      const body = hooks.slice(start, start + 400)

      expect(body, `${block} must key on the household`).toContain('householdId')

      expect(body, `${block} must not run without a household`).toContain('enabled: Boolean(householdId)')

    }

  })



  it('the transactions query keeps its explicit, deterministic limit and ordering', () => {

    const service = read('src/features/finance/transactionsService.ts')

    expect(service).toContain('limit = 100')

    expect(service).toContain('.eq(\'household_id\', householdId)')

    expect(service).toContain('.limit(limit)')

    expect(service).toContain(".order('occurred_at', { ascending: false })")

    // The UI's disclosure must quote the real cap, never a stale copy of it.

    expect(TRANSACTIONS_QUERY_LIMIT).toBe(100)

  })

})



describe('Money duplicates no business logic', () => {

  it('reuses the one transaction form rather than defining a second schema', () => {

    const offenders = SOURCES.filter((f) => /zodResolver|z\.object\(/.test(read(f)))

    expect(offenders).toEqual([])

    expect(read('src/features/money/components/TransactionsTab.tsx')).toContain(

      "from '@/features/finance/components/TransactionFormModal'",

    )

  })



  it('reuses the one transaction list and the one account wizard', () => {

    expect(read('src/features/money/components/TransactionsTab.tsx')).toContain(

      "from '@/features/finance/components/TransactionList'",

    )

    expect(read('src/features/money/components/AccountsTab.tsx')).toContain(

      "from '@/features/finance/components/AccountWizard'",

    )

  })



  it('leaves the canonical account detail route as the only full detail surface', () => {

    expect(read('src/features/money/components/AccountsTab.tsx')).toContain('/app/money/${account.id}')

  })

})



describe('Money never restores, converts or float-rounds', () => {

  it('contains no restore/unarchive action (explicitly out of Gate 9 scope)', () => {

    // Identifier-shaped matches only, and deliberately case-SENSITIVE: with
    // the `i` flag `[A-Z]` also matches lowercase, so the prose word
    // "restores" in a doc comment would trip `restore[A-Z]`.

    // selection") is not an action and must not trip this.

    const offenders = SOURCES.filter((f) =>

      /restore\s*\(|restore[A-Z]|useRestore|unArchive|unarchive|reactivate/.test(read(f)),
    )

    expect(offenders, `Gate 9 must not ship a restore path: ${offenders.join(', ')}`).toEqual([])

  })



  it('never converts between currencies', () => {

    const offenders = SOURCES.filter((f) =>

      /convertAmount|useFxConversion|exchangeRate\s*\*/.test(read(f)),

    )

    expect(offenders).toEqual([])

  })



  it('never turns money into a float', () => {

    const offenders = SOURCES.filter((f) => /parseFloat\(|toFixed\(/.test(read(f)))

    expect(offenders).toEqual([])

  })



  it('imports only the exact money helpers from finance/money', () => {

    const imported = new Set<string>()

    for (const file of SOURCES) {

      const match = /import\s*\{([^}]*)\}\s*from\s*'@\/features\/finance\/money'/.exec(read(file))

      if (!match) continue

      for (const name of match[1]!.split(',')) {

        const trimmed = name.trim()

        if (trimmed) imported.add(trimmed)

      }

    }

    expect([...imported].sort()).toEqual(['formatMoney', 'fromMinorUnits', 'sumAmounts', 'toMinorUnits'])

  })



  it('renders no raw ISO date: every displayed day goes through the shared formatter', () => {

    const offenders = SOURCES.filter((f) => /\{\s*\w+\.occurred_at\s*\}/.test(read(f)))

    expect(offenders).toEqual([])

  })

})



describe('Money tab contract', () => {

  it('keeps Debts and Savings out of Money (they belong to Plans, Gate 3a)', () => {

    expect(MONEY_TABS).toEqual(['accounts', 'transactions'])

    expect(MONEY_TABS as readonly string[]).not.toContain('debts')

    expect(MONEY_TABS as readonly string[]).not.toContain('savings')

  })



  it('recognises only the real tabs', () => {

    expect(isMoneyTab('accounts')).toBe(true)

    expect(isMoneyTab('transactions')).toBe(true)

    expect(isMoneyTab('debts')).toBe(false)

    expect(isMoneyTab(null)).toBe(false)

  })

})
