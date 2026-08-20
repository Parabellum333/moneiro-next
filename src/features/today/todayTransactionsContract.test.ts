import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RECENT_TRANSACTIONS_LIMIT } from './todayModel'

/**
 * Premium 1.0 Gate 9b-e-f-b — the Today read contract, enforced statically.
 *
 * The behavioural tests prove the hook and the service do the right thing. What
 * they cannot prove is that nobody LATER reintroduces the household-wide capped
 * read, or bolts pagination onto a surface that is defined as a fixed summary.
 * Those are the two regressions this file exists to make impossible to merge
 * quietly.
 */

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|tsx)$/.test(p)) out.push(p.replace(/\\/g, '/'))
  }
  return out
}

const TODAY_SOURCES = walk('src/features/today').filter(
  (f) => !f.endsWith('.test.ts') && !f.endsWith('.test.tsx'),
)

const read = (file: string) => readFileSync(file, 'utf8')

/**
 * The file with its PROSE removed.
 *
 * Every check below is about what the code does, and this gate's comments
 * necessarily name the very things the code must no longer contain ("replaced
 * `useTransactions()`", "NOT `useInfiniteQuery`", "`hasMore` replaces
 * `totalAvailable`"). Matching raw text would turn an accurate explanation
 * into a test failure and quietly pressure the next author to delete the
 * explanation rather than keep the invariant.
 *
 * Only whole-line comments and block comments are removed, so no string
 * literal is ever damaged.
 */
function code(file: string): string {
  return read(file)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\*)/.test(line))
    .join('\n')
}

describe('Today no longer reads the household-wide capped list', () => {
  it('no Today source calls useTransactions()', () => {
    const offenders = TODAY_SOURCES.filter((f) => /\buseTransactions\s*\(/.test(code(f)))
    expect(
      offenders,
      `Today must read the bounded query, not the 100-row household list:\n${offenders.join('\n')}`,
    ).toEqual([])
  })

  it('no Today source calls listTransactions()', () => {
    const offenders = TODAY_SOURCES.filter((f) => /\blistTransactions\s*\(/.test(code(f)))
    expect(offenders, offenders.join('\n')).toEqual([])
  })

  it('the container reads useTodayTransactions() instead', () => {
    const page = read('src/features/today/TodayPage.tsx')
    expect(page).toContain("from './useTodayTransactions'")
    expect(page).toContain('useTodayTransactions()')
  })
})

describe('Today reads the paginated RPC through its own bounded service', () => {
  it('the service calls list_transactions_page and no other transaction read', () => {
    const service = code('src/features/today/todayTransactionsService.ts')
    expect(service).toContain('listTransactionsPage')
    // It reuses Money's boundary rather than owning a second copy of the RPC
    // contract, the boundary cast and the row validator.
    expect(service).toContain("from '@/features/money/transactionsPageService'")
    expect(service).not.toContain('.rpc(')
    expect(service).not.toContain('.from(')
  })

  it('the service asks for the display limit, with no cursor', () => {
    const service = code('src/features/today/todayTransactionsService.ts')
    expect(service).toContain('RECENT_TRANSACTIONS_LIMIT')
    expect(service).toContain('TODAY_RECENT_FILTERS, null, limit')
  })

  it('the display limit is still 6', () => {
    expect(RECENT_TRANSACTIONS_LIMIT).toBe(6)
  })
})

describe('Today is a fixed summary, not a second paginated surface', () => {
  const FORBIDDEN: { pattern: RegExp; why: string }[] = [
    { pattern: /useInfiniteQuery/, why: 'Today must never use an infinite query' },
    { pattern: /useTransactionsPage/, why: 'Money pagination must not be mounted on Today' },
    { pattern: /fetchNextPage/, why: 'Today has no next page to fetch' },
    { pattern: /getNextPageParam/, why: 'Today has no cursor plumbing' },
    { pattern: /\bcursorAfter\b/, why: 'Today builds no cursor' },
    { pattern: /\bp_cursor_/, why: 'Today sends no cursor to the RPC' },
  ]

  it.each(FORBIDDEN)('never uses $why', ({ pattern, why }) => {
    const offenders = TODAY_SOURCES.filter((f) => pattern.test(code(f)))
    expect(offenders, `${why}:\n${offenders.join('\n')}`).toEqual([])
  })

  it('states no total and derives none from a length', () => {
    const dashboard = code('src/features/today/TodayDashboard.tsx')
    const card = code('src/features/today/components/RecentTransactionsCard.tsx')
    expect(dashboard).not.toContain('totalAvailable')
    expect(card).not.toContain('totalAvailable')
    expect(card).toContain('hasMore')
  })
})

describe('the onward link points at the transactions history', () => {
  it('RecentTransactionsCard links to the Money transactions tab', () => {
    const card = code('src/features/today/components/RecentTransactionsCard.tsx')
    expect(card).toContain('/app/money?tab=transactions')
    expect(card).toContain('viewAllTransactions')
  })

  it('the label is translated, never hardcoded', () => {
    const card = code('src/features/today/components/RecentTransactionsCard.tsx')
    expect(card).toContain("t('money:today.viewAllTransactions')")
    expect(card).not.toContain('View all transactions')
    expect(card).not.toContain('Vezi toate')
  })

  it('both shipped locales define the key', async () => {
    const en = (await import('@/i18n/locales/en/money')).default
    const ro = (await import('@/i18n/locales/ro/money')).default
    expect(en.today.viewAllTransactions).toBe('View all transactions')
    expect(ro.today.viewAllTransactions).toBe('Vezi toate tranzacțiile')
  })

  /**
   * The href alone only proves Today EMITS a URL. What proves the destination
   * opens the Transactions tab is `MoneyPage.test.tsx`'s existing deep-link
   * test — and that test is only relevant if it uses the SAME string. Pinning
   * the two together means neither can drift without the other failing.
   */
  it('emits exactly the URL MoneyPage is tested to resolve to the Transactions tab', () => {
    const DEEP_LINK = '/app/money?tab=transactions'
    expect(code('src/features/today/components/RecentTransactionsCard.tsx')).toContain(DEEP_LINK)

    const moneyPageTest = read('src/features/money/MoneyPage.test.tsx')
    expect(moneyPageTest).toContain(`render('${DEEP_LINK}')`)
    expect(moneyPageTest).toContain('opens the Transactions tab from a deep link')
  })

  it('the other two "View accounts" links are untouched — they really do go to accounts', () => {
    expect(read('src/features/today/components/NetWorthCard.tsx')).toContain(
      "t('money:today.viewAccounts')",
    )
    expect(read('src/features/today/components/ShortcutsCard.tsx')).toContain(
      "t('money:today.viewAccounts')",
    )
  })
})

describe('the migration and the RPC are reused, not changed', () => {
  /**
   * Gate 9b-e-f (Lot 2) added no migration, and this asserted it by checking
   * that nothing followed the keyset one. Gate 9b-e-g legitimately does add a
   * migration — for SEARCH, which Today does not use — so the blanket claim no
   * longer holds and would only be kept by freezing unrelated work.
   *
   * What the assertion was really protecting is unchanged and is what it
   * checks now: Today rides the shared RPC without a migration of its own, and
   * nothing under `src/features/today/` reaches for SQL.
   */
  it('Today itself introduces no migration and no SQL of its own', () => {
    const stamps = readdirSync('supabase/migrations')
      .filter((f) => f.endsWith('.sql'))
      .map((f) => /^(\d+)/.exec(f)?.[1] ?? '')
    expect(stamps).toContain('20260819215044')

    const named = readdirSync('supabase/migrations').filter((f) => /today/i.test(f))
    expect(named, `no migration belongs to Today:\n${named.join('\n')}`).toEqual([])

    const sqlish = TODAY_SOURCES.filter((f) => /\bcreate (or replace )?function\b|\bselect .* from public\./i.test(code(f)))
    expect(sqlish, sqlish.join('\n')).toEqual([])
  })

  it('the keyset migration still normalises any requested limit into range', () => {
    const sql = read('supabase/migrations/20260819215044_transactions_keyset_pagination.sql')
    expect(sql).toContain('least(greatest(coalesce(p_limit, 100), 1), 100)')
    // …which is what makes `p_limit := 6` legal without touching the function.
    expect(RECENT_TRANSACTIONS_LIMIT).toBeGreaterThanOrEqual(1)
    expect(RECENT_TRANSACTIONS_LIMIT).toBeLessThanOrEqual(100)
  })
})
