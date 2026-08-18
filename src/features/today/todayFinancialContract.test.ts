import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { computeSafeToSpend } from '@/features/planning/safeToSpend'

/**
 * Premium 1.0 Gate 8a — the non-negotiable financial contract, enforced
 * statically rather than by review alone:
 *
 *  1. `safeToSpend.ts` holds the ONLY implementation of the calculation.
 *  2. Today consumes that engine (through `useSafeToSpend()`); it never calls
 *     the pure function itself and never re-derives a "simplified" variant.
 *  3. No file under `src/features/today/` performs money arithmetic of its
 *     own beyond the exact, BigInt-based helpers `finance/money.ts` exposes.
 */

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|tsx)$/.test(p)) out.push(p.replace(/\\/g, '/'))
  }
  return out
}

const TODAY_SOURCES = walk('src/features/today').filter((f) => !f.endsWith('.test.ts') && !f.endsWith('.test.tsx'))
const ALL_SOURCES = walk('src')

describe('Safe-to-Spend has exactly one implementation', () => {
  it('only src/features/planning/safeToSpend.ts declares computeSafeToSpend', () => {
    const declarers = ALL_SOURCES.filter((f) =>
      /(export\s+)?function\s+computeSafeToSpend\s*\(/.test(readFileSync(f, 'utf8')),
    )
    expect(declarers).toEqual(['src/features/planning/safeToSpend.ts'])
  })

  it('no file under src/features/today declares or calls computeSafeToSpend', () => {
    const offenders = TODAY_SOURCES.filter((f) => readFileSync(f, 'utf8').includes('computeSafeToSpend'))
    expect(
      offenders,
      `Today must consume useSafeToSpend(), never the engine directly:\n${offenders.join('\n')}`,
    ).toEqual([])
  })

  it('Today reads the engine result through the shared useSafeToSpend hook', () => {
    const page = readFileSync('src/features/today/TodayPage.tsx', 'utf8')
    expect(page).toContain("from '@/features/planning/useSafeToSpend'")
    expect(page).toContain('useSafeToSpend()')
  })

  it('the dashboard renders the engine result it was given, and derives no result of its own', () => {
    const dashboard = readFileSync('src/features/today/TodayDashboard.tsx', 'utf8')
    expect(dashboard).toContain('safeToSpend.result')
    expect(dashboard).not.toContain('computeSafeToSpend')
  })
})

describe('Today performs no money arithmetic of its own', () => {
  /**
   * `sumAmounts` (BigInt, exact) is the one permitted money helper — Today
   * uses it for the per-currency balance totals, which are not part of the
   * Safe-to-Spend calculation. Anything that turns money into a `number`, or
   * applies a raw operator to it, is a defect.
   */
  const FORBIDDEN: { pattern: RegExp; why: string }[] = [
    { pattern: /parseFloat\s*\(/, why: 'money must never go through parseFloat' },
    { pattern: /\bNumber\s*\(\s*(?:amount|balance|total|safe)/i, why: 'money must never be cast to Number' },
    { pattern: /toFixed\s*\(/, why: 'money must never be rounded with toFixed' },
  ]

  it.each(FORBIDDEN)('never uses $why', ({ pattern, why }) => {
    const offenders = TODAY_SOURCES.filter((f) => pattern.test(readFileSync(f, 'utf8')))
    expect(offenders, `${why}:\n${offenders.join('\n')}`).toEqual([])
  })

  it('imports only the exact BigInt money helpers from finance/money', () => {
    const imported = new Set<string>()
    for (const file of TODAY_SOURCES) {
      const src = readFileSync(file, 'utf8')
      const match = /import\s*\{([^}]*)\}\s*from\s*'@\/features\/finance\/money'/.exec(src)
      if (!match) continue
      for (const name of match[1]!.split(',')) {
        const trimmed = name.trim()
        if (trimmed) imported.add(trimmed)
      }
    }
    expect([...imported].sort()).toEqual(['formatMoney', 'sumAmounts'])
  })
})

describe('the engine itself still behaves as Today assumes', () => {
  it('clamps a negative result to zero and reports the shortfall as a deficit', () => {
    const result = computeSafeToSpend({
      baseCurrency: 'RON',
      today: '2026-08-18',
      accounts: [
        {
          id: 'a',
          currency: 'RON',
          balance: '100.0000',
          is_liability: false,
          is_archived: false,
          available_for_spending: true,
        },
      ],
      nextIncomeDueDate: '2026-09-05',
      budgetReserves: [],
      recurringBills: [
        { category_id: null, due_date: '2026-08-20', amount: '250.0000', currency: 'RON' },
      ],
      scheduledDebtPayments: [],
    })
    expect(result.safeToSpend).toBe('0.0000')
    expect(result.deficit).toBe('150.0000')
  })

  it('excludes a foreign-currency account from the base-currency figure and records the exclusion', () => {
    const result = computeSafeToSpend({
      baseCurrency: 'RON',
      today: '2026-08-18',
      accounts: [
        { id: 'a', currency: 'RON', balance: '100.0000', is_liability: false, is_archived: false, available_for_spending: true },
        { id: 'b', currency: 'EUR', balance: '900.0000', is_liability: false, is_archived: false, available_for_spending: true },
      ],
      nextIncomeDueDate: '2026-09-05',
      budgetReserves: [],
      recurringBills: [],
      scheduledDebtPayments: [],
    })
    expect(result.availableBalance).toBe('100.0000')
    expect(result.exclusions).toEqual([{ reason: 'foreign_account', currency: 'EUR', count: 1 }])
  })
})
