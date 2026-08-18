import { describe, expect, it } from 'vitest'
import { anyTruncated, bounded, emptyBounded, lineCountsByImport, RECON_LIMITS } from './queryScope'

/**
 * Premium 1.0 Gate 9b-a — the truncation contract itself.
 *
 * Everything in this gate rests on one claim: a bounded read can never be
 * mistaken for a complete one. These tests hold that claim to the exact
 * boundary — `limit` rows is complete, `limit + 1` rows is not — because an
 * off-by-one here would silently reintroduce the very thing F-9b-1 is about.
 */

describe('bounded()', () => {
  it('drops the sentinel and reports truncation when one more row than the limit came back', () => {
    const rows = [1, 2, 3, 4]
    const result = bounded(rows, 3)
    expect(result.rows).toEqual([1, 2, 3])
    expect(result.limit).toBe(3)
    expect(result.loadedCount).toBe(3)
    expect(result.isTruncated).toBe(true)
  })

  it('does NOT claim truncation for a set that fits exactly — no false positive at the boundary', () => {
    const result = bounded([1, 2, 3], 3)
    expect(result.rows).toEqual([1, 2, 3])
    expect(result.loadedCount).toBe(3)
    expect(result.isTruncated).toBe(false)
  })

  it('reports a short set as complete', () => {
    const result = bounded([1], 3)
    expect(result.rows).toEqual([1])
    expect(result.loadedCount).toBe(1)
    expect(result.isTruncated).toBe(false)
  })

  it('reports an empty set as complete, not as truncated', () => {
    expect(bounded([], 3)).toEqual({ rows: [], limit: 3, loadedCount: 0, isTruncated: false })
  })

  it('never returns more rows than the limit, however many arrive', () => {
    const result = bounded(Array.from({ length: 50 }, (_, i) => i), 10)
    expect(result.rows).toHaveLength(10)
    expect(result.rows[9]).toBe(9)
    expect(result.isTruncated).toBe(true)
  })

  it('keeps the order it was given — the caller ordered the query, this never reorders', () => {
    expect(bounded(['c', 'a', 'b', 'z'], 3).rows).toEqual(['c', 'a', 'b'])
  })
})

describe('emptyBounded()', () => {
  it('is an empty, complete page carrying its limit', () => {
    expect(emptyBounded(42)).toEqual({ rows: [], limit: 42, loadedCount: 0, isTruncated: false })
  })
})

describe('anyTruncated()', () => {
  const full = bounded([1, 2, 3, 4], 3)
  const partialNone = bounded([1], 3)

  it('is false when every page is complete', () => {
    expect(anyTruncated(partialNone, emptyBounded(3))).toBe(false)
  })

  it('is true when any single page hit its cap', () => {
    expect(anyTruncated(partialNone, full)).toBe(true)
  })

  it('treats a page that has not loaded yet as not-truncated rather than as a claim', () => {
    expect(anyTruncated(undefined)).toBe(false)
  })
})

describe('RECON_LIMITS', () => {
  it('caps every list this gate bounds', () => {
    expect(Object.keys(RECON_LIMITS).sort()).toEqual([
      'audit',
      'effects',
      'fingerprints',
      'imports',
      'items',
      'lineCounts',
      'lines',
      'matches',
      'reconciliations',
    ])
  })

  it('is entirely positive and finite — no cap is a disguised "unbounded"', () => {
    for (const [name, value] of Object.entries(RECON_LIMITS)) {
      expect(Number.isInteger(value), name).toBe(true)
      expect(value, name).toBeGreaterThan(0)
      expect(value, name).toBeLessThanOrEqual(5000)
    }
  })
})

describe('lineCountsByImport()', () => {
  const scan = (ids: string[], limit: number) => bounded(ids.map((import_id) => ({ import_id })), limit)

  it('counts each import when the scan finished', () => {
    const result = lineCountsByImport(scan(['a', 'a', 'b'], 10), ['a', 'b'])
    expect(result.counts.get('a')).toBe(2)
    expect(result.counts.get('b')).toBe(1)
    expect(result.exactFor.has('a')).toBe(true)
    expect(result.exactFor.has('b')).toBe(true)
  })

  it('reports a requested import the scan never saw as an exact zero', () => {
    const result = lineCountsByImport(scan(['a'], 10), ['a', 'b'])
    expect(result.counts.get('b')).toBe(0)
    expect(result.exactFor.has('b')).toBe(true)
  })

  it('keeps counts exact only for imports the truncated scan finished, never for the one it was cut in', () => {
    // Ordered by import_id: 'a' is complete, 'b' is where the cut fell.
    const result = lineCountsByImport(scan(['a', 'a', 'b', 'b'], 3), ['a', 'b', 'c'])
    expect(result.exactFor.has('a')).toBe(true)
    expect(result.counts.get('a')).toBe(2)
    expect(result.exactFor.has('b')).toBe(false)
    expect(result.exactFor.has('c')).toBe(false)
  })

  it('does not invent a zero for an import beyond the cut', () => {
    const result = lineCountsByImport(scan(['a', 'a', 'b', 'b'], 3), ['a', 'b', 'c'])
    expect(result.exactFor.has('c')).toBe(false)
    expect(result.counts.has('c')).toBe(false)
  })
})
