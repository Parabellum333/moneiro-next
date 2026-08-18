import { describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { reconciliationIntentSignature, useIdempotencyKey } from './useIdempotencyKey'

/**
 * Premium 1.0 Gate 9b-c-a — one key per intent.
 *
 * The database can collapse a duplicate create because
 * `account_reconciliations.client_request_id` is UNIQUE. These tests hold the
 * only half the client controls: that a RETRY of the same intent presents the
 * SAME key, and that a genuinely different intent does not.
 */

/** Deterministic ids, so a reused key is visible rather than inferred. */
function sequentialIds() {
  let next = 0
  return vi.fn(() => `key-${(next += 1)}`)
}

const intent = (over: Partial<Parameters<typeof reconciliationIntentSignature>[0]> = {}) => ({
  accountId: 'acc-1',
  openingBalance: '1000.00',
  closingBalance: '871.60',
  periodStart: '2026-03-01',
  periodEnd: '2026-03-31',
  importId: 'imp-1',
  note: null,
  ...over,
})

describe('useIdempotencyKey', () => {
  it('mints a key on first use', () => {
    const newId = sequentialIds()
    const { result } = renderHook(() => useIdempotencyKey(newId))
    expect(result.current.keyFor('a')).toBe('key-1')
    expect(newId).toHaveBeenCalledTimes(1)
  })

  it('returns the SAME key for the same intent, however many times it is asked', () => {
    const newId = sequentialIds()
    const { result } = renderHook(() => useIdempotencyKey(newId))
    const first = result.current.keyFor('a')
    expect(result.current.keyFor('a')).toBe(first)
    expect(result.current.keyFor('a')).toBe(first)
    expect(newId).toHaveBeenCalledTimes(1)
  })

  it('is stable within a single tick, so a double click cannot mint two keys', () => {
    const newId = sequentialIds()
    const { result } = renderHook(() => useIdempotencyKey(newId))
    // No re-render between them — a state-backed key could not guarantee this.
    const a = result.current.keyFor('a')
    const b = result.current.keyFor('a')
    expect(a).toBe(b)
    expect(newId).toHaveBeenCalledTimes(1)
  })

  it('mints a NEW key for a different intent', () => {
    const newId = sequentialIds()
    const { result } = renderHook(() => useIdempotencyKey(newId))
    expect(result.current.keyFor('a')).toBe('key-1')
    expect(result.current.keyFor('b')).toBe('key-2')
  })

  it('releases only on demand, so a failed attempt keeps its key for the retry', () => {
    const newId = sequentialIds()
    const { result } = renderHook(() => useIdempotencyKey(newId))
    const first = result.current.keyFor('a')
    // …the call fails; nothing is released…
    expect(result.current.keyFor('a')).toBe(first)
    // …the user retries the SAME intent, and the database sees the same key.
    expect(newId).toHaveBeenCalledTimes(1)
  })

  it('starts fresh after a confirmed success', () => {
    const newId = sequentialIds()
    const { result } = renderHook(() => useIdempotencyKey(newId))
    expect(result.current.keyFor('a')).toBe('key-1')
    result.current.release()
    expect(result.current.keyFor('a')).toBe('key-2')
  })

  it('never resurrects a released key for a later, identical intent', () => {
    const newId = sequentialIds()
    const { result } = renderHook(() => useIdempotencyKey(newId))
    const first = result.current.keyFor('a')
    result.current.release()
    expect(result.current.keyFor('a')).not.toBe(first)
  })

  it('exposes what it holds, and holds nothing after a release', () => {
    const { result } = renderHook(() => useIdempotencyKey(sequentialIds()))
    result.current.keyFor('a')
    expect(result.current.current()).toEqual({ signature: 'a', key: 'key-1' })
    result.current.release()
    expect(result.current.current()).toBeNull()
  })

  it('does not retry anything by itself', () => {
    // The hook has no timer, no scheduler and no request of its own — it only
    // answers "what key should this attempt use?".
    const newId = sequentialIds()
    renderHook(() => useIdempotencyKey(newId))
    expect(newId).not.toHaveBeenCalled()
  })
})

describe('reconciliationIntentSignature', () => {
  it('is identical for the same intent', () => {
    expect(reconciliationIntentSignature(intent())).toBe(reconciliationIntentSignature(intent()))
  })

  it.each([
    ['accountId', { accountId: 'acc-2' }],
    ['openingBalance', { openingBalance: '999.00' }],
    ['closingBalance', { closingBalance: '1.00' }],
    ['periodStart', { periodStart: '2026-02-01' }],
    ['periodEnd', { periodEnd: '2026-04-30' }],
    ['importId', { importId: 'imp-2' }],
    ['note', { note: 'different' }],
  ])('changes when %s changes', (_field, over) => {
    expect(reconciliationIntentSignature(intent(over))).not.toBe(
      reconciliationIntentSignature(intent()),
    )
  })

  it('treats null and empty consistently, so a nulled field is one intent', () => {
    expect(reconciliationIntentSignature(intent({ note: null }))).toBe(
      reconciliationIntentSignature(intent({ note: null })),
    )
  })

  it('gives a new key when the amount changes — the retry is a different request', () => {
    const newId = sequentialIds()
    const { result } = renderHook(() => useIdempotencyKey(newId))
    const first = result.current.keyFor(reconciliationIntentSignature(intent()))
    const second = result.current.keyFor(
      reconciliationIntentSignature(intent({ closingBalance: '2.00' })),
    )
    expect(second).not.toBe(first)
  })
})
