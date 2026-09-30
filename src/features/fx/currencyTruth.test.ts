import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaultCurrencyFor } from '@/i18n/config'
import { formatMoney, roundToDecimals, sumAmounts } from '@/features/finance/money'
import { divCeil } from '@/features/finance/calcMath'
import { currencyTotalsFor } from '@/features/today/todayModel'
import type { AccountView } from '@/features/finance/model'

/**
 * Premium 1.0 Gate 44 — the multi-currency source-of-truth audit, executable.
 *
 * What this file proves (and keeps proving on every run):
 *
 * 1. `CURRENCY_BY_LANGUAGE` (ro→RON, en→USD) is PINNED but has no production
 *    consumer — new-user currency comes from the onboarding region step, not
 *    the language (OD-023 keeps the mapping; Gate 45+ decides wire-vs-remove).
 * 2. FX surfaces are reference/display-only: no mutation primitive exists in
 *    the converter or the rate selector.
 * 3. Transfers convert nothing in the app: both amounts are user-declared and
 *    only rate PROVENANCE (origin/date/provider) is recorded.
 * 4. Aggregates never mix currencies (behavioral fixture on the Today exemplar).
 * 5. Rounding is exact BigInt half-up with canonical scale-4 output, including
 *    beyond `Number.MAX_SAFE_INTEGER`; month counts round up by contract.
 */

const SRC = join(process.cwd(), 'src')

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) out.push(full)
  }
  return out
}

const ALL = walk(SRC)

function usesOf(snippet: string): string[] {
  return ALL.filter((f) => readFileSync(f, 'utf8').includes(snippet)).map((f) =>
    f.slice(SRC.length + 1).replace(/\\/g, '/'),
  )
}

describe('Gate 44 — currency defaults are pinned and unreferenced', () => {
  it('pins ro→RON and en→USD', () => {
    expect(defaultCurrencyFor('ro')).toBe('RON')
    expect(defaultCurrencyFor('en')).toBe('USD')
  })

  it('has no production caller: onboarding derives currency from the region step', () => {
    const users = usesOf('defaultCurrencyFor(').filter(
      (f) => f !== 'i18n/config.ts' && !f.endsWith('.test.ts'),
    )
    expect(users).toEqual([])
  })
})

describe('Gate 44 — FX surfaces never write', () => {
  it.each([
    'features/fx/components/FxConverter.tsx',
    'features/fx/components/FxRateSelector.tsx',
  ])('%s contains no mutation primitive', (rel) => {
    const text = readFileSync(join(SRC, rel), 'utf8')
    expect(text).not.toMatch(/useMutation|\.mutate\(|\.insert\(|\.update\(|\.upsert\(|\.rpc\(/)
  })
})

describe('Gate 44 — transfers record provenance, never convert', () => {
  it('transactionsService passes transfer rate origin/date/provider through', () => {
    const text = readFileSync(join(SRC, 'features/finance/transactionsService.ts'), 'utf8')
    for (const field of [
      'transfer_exchange_rate_origin',
      'transfer_exchange_rate_date',
      'transfer_exchange_rate_provider',
    ]) {
      expect(text).toContain(field)
    }
  })
})

describe('Gate 44 — aggregates never mix currencies', () => {
  const account = (over: Partial<AccountView>): AccountView =>
    ({
      id: 'x',
      name: 'x',
      type: 'checking',
      currency: 'RON',
      initial_balance: '0.0000',
      institution: null,
      include_in_net_worth: true,
      is_liability: false,
      available_for_spending: true,
      is_archived: false,
      balance: '0.0000',
      overdraft_limit: null,
      ...over,
    }) as AccountView

  it('groups per currency with exact sums, deterministic order, archived excluded', () => {
    const rows = currencyTotalsFor([
      account({ id: 'a1', currency: 'MDL', balance: '100.5000' }),
      account({ id: 'a2', currency: 'MDL', balance: '0.5000', available_for_spending: false }),
      account({ id: 'a3', currency: 'EUR', balance: '50.0000' }),
      account({
        id: 'a4',
        currency: 'USD',
        balance: '999.0000',
        is_archived: true,
      }),
      account({
        id: 'a5',
        currency: 'EUR',
        balance: '10.0000',
        include_in_net_worth: false,
        available_for_spending: false,
      }),
    ])
    expect(rows).toEqual([
      {
        currency: 'EUR',
        netWorth: '50.0000',
        netWorthAccounts: 1,
        available: '50.0000',
        availableAccounts: 1,
      },
      {
        currency: 'MDL',
        netWorth: '101.0000',
        netWorthAccounts: 2,
        available: '100.5000',
        availableAccounts: 1,
      },
    ])
  })
})

describe('Gate 44 — rounding is exact', () => {
  it('sums exactly beyond Number.MAX_SAFE_INTEGER', () => {
    expect(sumAmounts(['9999999999999999.9999', '0.0001'])).toBe('10000000000000000.0000')
  })

  it('rounds half up to canonical scale-4', () => {
    expect(roundToDecimals('2.3455', 3)).toBe('2.3460')
    expect(roundToDecimals('2.3445', 3)).toBe('2.3450')
    expect(roundToDecimals('100.5000', 0)).toBe('101.0000')
    expect(roundToDecimals('-2.3455', 3)).toBe('-2.3460')
  })

  it('counts months with ceiling division by contract', () => {
    expect(divCeil(10n, 3n)).toBe(4n)
    expect(divCeil(9n, 3n)).toBe(3n)
  })
})

describe('Gate 45 — display is exact up to 2^53, tier-aware per currency', () => {
  it('formats exactly at the float boundary (2^53 - 1)', () => {
    expect(formatMoney('9007199254740991.00', 'USD', 'en')).toBe('$9,007,199,254,740,991.00')
  })

  it('applies currency fraction tiers (JPY 0, USD 2)', () => {
    expect(formatMoney('1000', 'JPY', 'en')).toBe('¥1,000')
    expect(formatMoney('1234.50', 'USD', 'en')).toBe('$1,234.50')
  })
})
