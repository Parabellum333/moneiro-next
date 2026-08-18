import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Premium 1.0 Gate 9b-a — finding F-9b-1.
 *
 * Every Statements/Reconciliation list used to be household-wide and unbounded,
 * with the narrowing done in the client. These tests assert the three
 * properties that replaced that, at the QUERY level, for every list:
 *
 *  1. the scope reaches the DATABASE (not a `.filter()` after the fact),
 *  2. the order is explicit and has a tiebreaker, so a capped page is stable,
 *  3. the cap is `LIMIT + 1` — the sentinel that makes truncation measurable.
 *
 * They assert on the query the service BUILDS, which is the only place those
 * properties exist; a passing row-level assertion would not distinguish a
 * database filter from a client one, which is exactly the bug.
 */

interface Recorded {
  table: string
  select: string
  filters: { op: string; column: string; value: unknown }[]
  order: { column: string; ascending: boolean }[]
  limit: number | null
  maybeSingle: boolean
}

const captured = vi.hoisted(() => ({
  queries: [] as Recorded[],
  rows: [] as unknown[],
}))

vi.mock('@/lib/supabase/client', () => {
  const makeBuilder = (record: Recorded) => {
    const result = () => Promise.resolve({ data: captured.rows, error: null })
    const builder: Record<string, unknown> = {
      select: (select: string) => {
        record.select = select
        return builder
      },
      eq: (column: string, value: unknown) => {
        record.filters.push({ op: 'eq', column, value })
        return builder
      },
      in: (column: string, value: unknown) => {
        record.filters.push({ op: 'in', column, value })
        return builder
      },
      order: (column: string, opts?: { ascending?: boolean }) => {
        record.order.push({ column, ascending: opts?.ascending !== false })
        return builder
      },
      limit: (n: number) => {
        record.limit = n
        return builder
      },
      returns: () => builder,
      maybeSingle: () => {
        record.maybeSingle = true
        return Promise.resolve({ data: captured.rows[0] ?? null, error: null })
      },
      then: (...args: unknown[]) =>
        (result().then as (...a: unknown[]) => unknown).apply(result(), args),
    }
    return builder
  }

  return {
    getSupabaseClient: () => ({
      from: (table: string) => {
        const record: Recorded = { table, select: '', filters: [], order: [], limit: null, maybeSingle: false }
        captured.queries.push(record)
        return makeBuilder(record)
      },
    }),
  }
})

import {
  getImport,
  listAccountFingerprints,
  listAudit,
  listImportLineCounts,
  listImports,
  listLines,
  listMatches,
  listReconciliationItems,
  listReconciliations,
  listTransactionEffects,
} from './reconciliationService'
import { RECON_LIMITS } from './queryScope'

beforeEach(() => {
  captured.queries = []
  captured.rows = []
})

const only = (): Recorded => {
  expect(captured.queries).toHaveLength(1)
  const q = captured.queries[0]
  if (!q) throw new Error('no query was built')
  return q
}

const eqOf = (q: Recorded, column: string) =>
  q.filters.find((f) => f.op === 'eq' && f.column === column)?.value

/** Every list must end its ordering on a unique column, or a capped page can
 *  drop and duplicate rows between two identical requests. */
const expectStableOrder = (q: Recorded, first: string, tiebreaker: string) => {
  expect(q.order.length).toBeGreaterThanOrEqual(2)
  expect(q.order.at(0)?.column).toBe(first)
  expect(q.order.at(-1)?.column).toBe(tiebreaker)
}

describe('listImports', () => {
  it('scopes to the household, orders deterministically and asks for LIMIT + 1', async () => {
    await listImports('h1')
    const q = only()
    expect(q.table).toBe('bank_statement_imports')
    expect(eqOf(q, 'household_id')).toBe('h1')
    expectStableOrder(q, 'created_at', 'id')
    expect(q.limit).toBe(RECON_LIMITS.imports + 1)
  })

  it('pushes the account filter into the database when the caller has one', async () => {
    await listImports('h1', 'a1')
    expect(eqOf(only(), 'account_id')).toBe('a1')
  })

  it('does not add an account filter when there is none — the statements list is household-wide by design', async () => {
    await listImports('h1')
    expect(eqOf(only(), 'account_id')).toBeUndefined()
  })

  it('returns the first LIMIT rows and flags truncation when the sentinel comes back', async () => {
    captured.rows = Array.from({ length: RECON_LIMITS.imports + 1 }, (_, i) => ({ id: `i${i}` }))
    const result = await listImports('h1')
    expect(result.rows).toHaveLength(RECON_LIMITS.imports)
    expect(result.isTruncated).toBe(true)
  })

  it('does not flag truncation when exactly LIMIT rows come back', async () => {
    captured.rows = Array.from({ length: RECON_LIMITS.imports }, (_, i) => ({ id: `i${i}` }))
    const result = await listImports('h1')
    expect(result.loadedCount).toBe(RECON_LIMITS.imports)
    expect(result.isTruncated).toBe(false)
  })
})

describe('getImport', () => {
  it('asks for the single row by id instead of scanning the capped list', async () => {
    captured.rows = [{ id: 'imp1' }]
    const result = await getImport('imp1')
    const q = only()
    expect(q.table).toBe('bank_statement_imports')
    expect(eqOf(q, 'id')).toBe('imp1')
    expect(q.maybeSingle).toBe(true)
    expect(result).toEqual({ id: 'imp1' })
  })

  it('returns null for an import the caller cannot see, rather than throwing', async () => {
    captured.rows = []
    expect(await getImport('nope')).toBeNull()
  })
})

describe('listLines', () => {
  it('never drops the household or the archived filter', async () => {
    await listLines('h1', { importId: 'imp1' })
    const q = only()
    expect(q.table).toBe('bank_statement_lines')
    expect(eqOf(q, 'household_id')).toBe('h1')
    expect(eqOf(q, 'is_archived')).toBe(false)
  })

  it('pushes the import scope into the database', async () => {
    await listLines('h1', { importId: 'imp1' })
    expect(eqOf(only(), 'import_id')).toBe('imp1')
  })

  it('pushes the account scope into the database', async () => {
    await listLines('h1', { accountId: 'a1' })
    expect(eqOf(only(), 'account_id')).toBe('a1')
  })

  it('applies both when both are known', async () => {
    await listLines('h1', { importId: 'imp1', accountId: 'a1' })
    const q = only()
    expect(eqOf(q, 'import_id')).toBe('imp1')
    expect(eqOf(q, 'account_id')).toBe('a1')
  })

  it('orders by booking date with an id tiebreaker and caps at LIMIT + 1', async () => {
    await listLines('h1', { importId: 'imp1' })
    const q = only()
    expectStableOrder(q, 'booking_date', 'id')
    expect(q.limit).toBe(RECON_LIMITS.lines + 1)
  })
})

describe('listMatches', () => {
  it('requires and applies the account scope in the database', async () => {
    await listMatches('h1', 'a1')
    const q = only()
    expect(q.table).toBe('statement_transaction_matches')
    expect(eqOf(q, 'household_id')).toBe('h1')
    expect(eqOf(q, 'account_id')).toBe('a1')
  })

  it('gains the deterministic order it previously had none of, and a cap', async () => {
    await listMatches('h1', 'a1')
    const q = only()
    expectStableOrder(q, 'created_at', 'id')
    expect(q.limit).toBe(RECON_LIMITS.matches + 1)
  })
})

describe('listTransactionEffects', () => {
  it('scopes candidates to the account being reconciled, without touching status or date', async () => {
    await listTransactionEffects('h1', 'a1')
    const q = only()
    expect(q.table).toBe('transaction_effects')
    expect(eqOf(q, 'household_id')).toBe('h1')
    expect(eqOf(q, 'account_id')).toBe('a1')
    expect(eqOf(q, 'is_archived')).toBe(false)
    // Date and amount are the matching engine's SCORING dimensions — filtering
    // on them would drop candidates the engine is meant to weigh.
    expect(q.filters.map((f) => f.column)).not.toContain('occurred_at')
    expect(q.filters.map((f) => f.column)).not.toContain('status')
  })

  it('orders newest-first with a transaction tiebreaker and caps at LIMIT + 1', async () => {
    await listTransactionEffects('h1', 'a1')
    const q = only()
    expectStableOrder(q, 'occurred_at', 'transaction_id')
    expect(q.limit).toBe(RECON_LIMITS.effects + 1)
  })
})

describe('listReconciliations', () => {
  it('applies the account scope when given one', async () => {
    await listReconciliations('h1', 'a1')
    expect(eqOf(only(), 'account_id')).toBe('a1')
  })

  it('stays household-wide when not, still ordered and capped', async () => {
    await listReconciliations('h1')
    const q = only()
    expect(eqOf(q, 'account_id')).toBeUndefined()
    expectStableOrder(q, 'created_at', 'id')
    expect(q.limit).toBe(RECON_LIMITS.reconciliations + 1)
  })
})

describe('listReconciliationItems', () => {
  it('keeps the archived filter and adds the account scope', async () => {
    await listReconciliationItems('h1', 'a1')
    const q = only()
    expect(eqOf(q, 'is_archived')).toBe(false)
    expect(eqOf(q, 'account_id')).toBe('a1')
    expectStableOrder(q, 'created_at', 'id')
    expect(q.limit).toBe(RECON_LIMITS.items + 1)
  })
})

describe('listAudit', () => {
  it('narrows to the given reconciliations with an IN filter', async () => {
    await listAudit('h1', ['r1', 'r2'])
    const q = only()
    expect(q.table).toBe('reconciliation_audit_events')
    expect(q.filters).toContainEqual({ op: 'in', column: 'reconciliation_id', value: ['r1', 'r2'] })
    expectStableOrder(q, 'created_at', 'id')
    expect(q.limit).toBe(RECON_LIMITS.audit + 1)
  })

  it('issues NO request at all for an empty id list, and reports an empty complete result', async () => {
    const result = await listAudit('h1', [])
    expect(captured.queries).toHaveLength(0)
    expect(result.rows).toEqual([])
    expect(result.isTruncated).toBe(false)
  })

  it('keeps the household trail available when no ids are given', async () => {
    await listAudit('h1')
    const q = only()
    expect(eqOf(q, 'household_id')).toBe('h1')
    expect(q.filters.some((f) => f.op === 'in')).toBe(false)
  })
})

describe('listAccountFingerprints', () => {
  it('reads one column, for one account, non-archived, ordered and capped', async () => {
    await listAccountFingerprints('h1', 'a1')
    const q = only()
    expect(q.table).toBe('bank_statement_lines')
    expect(q.select).toBe('fingerprint')
    expect(eqOf(q, 'household_id')).toBe('h1')
    expect(eqOf(q, 'account_id')).toBe('a1')
    expect(eqOf(q, 'is_archived')).toBe(false)
    expect(q.order.at(0)).toEqual({ column: 'fingerprint', ascending: true })
    expect(q.limit).toBe(RECON_LIMITS.fingerprints + 1)
  })
})

describe('listImportLineCounts', () => {
  it('reads one column, restricted to the imports on screen, ordered so truncation stays usable', async () => {
    await listImportLineCounts('h1', ['i1', 'i2'])
    const q = only()
    expect(q.select).toBe('import_id')
    expect(q.filters).toContainEqual({ op: 'in', column: 'import_id', value: ['i1', 'i2'] })
    expect(eqOf(q, 'is_archived')).toBe(false)
    expect(q.order.at(0)).toEqual({ column: 'import_id', ascending: true })
    expect(q.limit).toBe(RECON_LIMITS.lineCounts + 1)
  })

  it('issues no request when there are no imports to count', async () => {
    const result = await listImportLineCounts('h1', [])
    expect(captured.queries).toHaveLength(0)
    expect(result.rows).toEqual([])
  })
})

describe('no list is left unbounded (F-9b-1 regression guard)', () => {
  it('every list query carries a household filter, an explicit limit and an order', async () => {
    await listImports('h1')
    await listLines('h1', { importId: 'imp1' })
    await listMatches('h1', 'a1')
    await listTransactionEffects('h1', 'a1')
    await listReconciliations('h1')
    await listReconciliationItems('h1')
    await listAudit('h1', ['r1'])
    await listAccountFingerprints('h1', 'a1')
    await listImportLineCounts('h1', ['i1'])

    expect(captured.queries).toHaveLength(9)
    for (const q of captured.queries) {
      expect(eqOf(q, 'household_id'), q.table).toBe('h1')
      expect(q.limit, q.table).not.toBeNull()
      expect(q.order.length, q.table).toBeGreaterThan(0)
    }
  })

  it('builds an identical query when called twice with the same arguments', async () => {
    await listLines('h1', { importId: 'imp1', accountId: 'a1' })
    await listLines('h1', { importId: 'imp1', accountId: 'a1' })
    expect(captured.queries.at(0)).toEqual(captured.queries.at(1))
  })
})
