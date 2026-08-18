import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'

/**
 * Premium 1.0 Gate 9b-a — the hook-level half of finding F-9b-1.
 *
 * A scoped service is only half a fix. The hooks must (1) carry the scope in
 * the query key, or one account's cache would answer for another's, and
 * (2) stay IDLE until a required scope exists, instead of falling back to the
 * household-wide read they replaced. Both are asserted here against the real
 * React Query cache.
 */

const household = vi.hoisted(() => ({ current: 'h1' as string | undefined }))
vi.mock('@/features/finance/useFinance', () => ({
  useHousehold: () => ({ data: household.current }),
}))

const calls = vi.hoisted(() => ({ list: [] as { fn: string; args: unknown[] }[] }))
const record = vi.hoisted(() => (fn: string) => (...args: unknown[]) => {
  calls.list.push({ fn, args })
  return Promise.resolve({ rows: [], limit: 1, loadedCount: 0, isTruncated: false })
})

vi.mock('./reconciliationService', () => ({
  getImport: record('getImport'),
  listAccountFingerprints: record('listAccountFingerprints'),
  listAudit: record('listAudit'),
  listImportLineCounts: record('listImportLineCounts'),
  listImports: record('listImports'),
  listLines: record('listLines'),
  listMatches: record('listMatches'),
  listReconciliationItems: record('listReconciliationItems'),
  listReconciliations: record('listReconciliations'),
  listTransactionEffects: record('listTransactionEffects'),
  // Unused here, but the module's other exports must still resolve.
  addLines: vi.fn(),
  completeReconciliation: vi.fn(),
  confirmAllocations: vi.fn(),
  confirmMatch: vi.fn(),
  createAdjustment: vi.fn(),
  createImport: vi.fn(),
  createReconciliation: vi.fn(),
  createTransactionFromLine: vi.fn(),
  ignoreLine: vi.fn(),
  importsWithHash: vi.fn(),
  proposeMatch: vi.fn(),
  reopenReconciliation: vi.fn(),
  restoreLine: vi.fn(),
  unconfirmMatch: vi.fn(),
}))

import {
  useAccountFingerprints,
  useImportLineCounts,
  useReconciliationAudit,
  useReconciliationItems,
  useReconciliations,
  useStatementImport,
  useStatementImports,
  useStatementLines,
  useStatementMatches,
  useTransactionEffects,
} from './useReconciliation'

let queryClient: QueryClient

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

beforeEach(() => {
  household.current = 'h1'
  calls.list = []
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
})

afterEach(() => {
  queryClient.clear()
})

const keys = () => queryClient.getQueryCache().getAll().map((q) => q.queryKey)
const called = (fn: string) => calls.list.filter((c) => c.fn === fn)

describe('the scope is part of the query key', () => {
  it('keys statement lines by import and account', async () => {
    renderHook(() => useStatementLines({ importId: 'imp1', accountId: 'a1' }), { wrapper })
    await waitFor(() => expect(called('listLines')).toHaveLength(1))
    expect(keys().at(0)).toEqual(['statement-lines', 'h1', 'imp1', 'a1'])
  })

  it('keys matches and effects by account', async () => {
    renderHook(() => useStatementMatches('a1'), { wrapper })
    renderHook(() => useTransactionEffects('a1'), { wrapper })
    await waitFor(() => expect(called('listMatches')).toHaveLength(1))
    expect(keys()).toContainEqual(['statement-matches', 'h1', 'a1'])
    expect(keys()).toContainEqual(['transaction-effects', 'h1', 'a1'])
  })

  it('gives two accounts two different cache entries', async () => {
    renderHook(() => useStatementMatches('a1'), { wrapper })
    renderHook(() => useStatementMatches('a2'), { wrapper })
    await waitFor(() => expect(called('listMatches')).toHaveLength(2))
    expect(keys()).toHaveLength(2)
    expect(called('listMatches').map((c) => c.args[1])).toEqual(['a1', 'a2'])
  })

  it('keys the audit trail by the reconciliations it covers, order-independently', async () => {
    renderHook(() => useReconciliationAudit(['r2', 'r1']), { wrapper })
    await waitFor(() => expect(called('listAudit')).toHaveLength(1))
    expect(keys().at(0)).toEqual(['reconciliation-audit', 'h1', 'r1,r2'])
  })

  it('keeps the invalidation prefixes intact so a write still refreshes every scoped variant', async () => {
    renderHook(() => useStatementLines({ importId: 'imp1' }), { wrapper })
    renderHook(() => useStatementLines({ accountId: 'a1' }), { wrapper })
    await waitFor(() => expect(called('listLines')).toHaveLength(2))
    const matching = queryClient.getQueryCache().findAll({ queryKey: ['statement-lines'] })
    expect(matching).toHaveLength(2)
  })
})

describe('a required scope gates the request', () => {
  it('does not fetch matches without an account', async () => {
    renderHook(() => useStatementMatches(null), { wrapper })
    await Promise.resolve()
    expect(called('listMatches')).toHaveLength(0)
  })

  it('does not fetch effects without an account', async () => {
    renderHook(() => useTransactionEffects(undefined), { wrapper })
    await Promise.resolve()
    expect(called('listTransactionEffects')).toHaveLength(0)
  })

  it('does not fetch statement lines with no scope at all — the old household-wide read is unreachable', async () => {
    renderHook(() => useStatementLines({}), { wrapper })
    await Promise.resolve()
    expect(called('listLines')).toHaveLength(0)
  })

  it('does not fetch fingerprints without an account', async () => {
    renderHook(() => useAccountFingerprints(null), { wrapper })
    await Promise.resolve()
    expect(called('listAccountFingerprints')).toHaveLength(0)
  })

  it('does not fetch a single import without an id', async () => {
    renderHook(() => useStatementImport(null), { wrapper })
    await Promise.resolve()
    expect(called('getImport')).toHaveLength(0)
  })

  it('fetches nothing at all before the household resolves', async () => {
    household.current = undefined
    renderHook(() => useStatementImports(), { wrapper })
    renderHook(() => useReconciliations('a1'), { wrapper })
    renderHook(() => useReconciliationItems('a1'), { wrapper })
    await Promise.resolve()
    expect(calls.list).toHaveLength(0)
  })
})

describe('optional scopes are passed through as given', () => {
  it('asks for the household imports when no account is given', async () => {
    renderHook(() => useStatementImports(), { wrapper })
    await waitFor(() => expect(called('listImports')).toHaveLength(1))
    expect(called('listImports').at(0)?.args).toEqual(['h1', undefined])
  })

  it('asks for the imports of one account when it is', async () => {
    renderHook(() => useStatementImports('a1'), { wrapper })
    await waitFor(() => expect(called('listImports')).toHaveLength(1))
    expect(called('listImports').at(0)?.args).toEqual(['h1', 'a1'])
  })

  it('passes the reconciliation account through', async () => {
    renderHook(() => useReconciliations('a1'), { wrapper })
    await waitFor(() => expect(called('listReconciliations')).toHaveLength(1))
    expect(called('listReconciliations').at(0)?.args).toEqual(['h1', 'a1'])
  })

  it('passes the import ids the counts are for', async () => {
    renderHook(() => useImportLineCounts(['i2', 'i1']), { wrapper })
    await waitFor(() => expect(called('listImportLineCounts')).toHaveLength(1))
    expect(called('listImportLineCounts').at(0)?.args).toEqual(['h1', ['i2', 'i1']])
    expect(keys().at(0)).toEqual(['statement-lines', 'counts', 'h1', 'i1,i2'])
  })
})
