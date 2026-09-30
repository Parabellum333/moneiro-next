import { describe, expect, it } from 'vitest'
import { orderByUsage, usageFromReport } from './categoryUsage'

/** Track C, CI-C13 — most-used categories first. */

const cats = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]

describe('category usage ordering', () => {
  it('puts the most used first and keeps ties and unused ones in their original order', () => {
    const usage = new Map([
      ['c', 12],
      ['a', 3],
      ['d', 3],
    ])
    expect(orderByUsage(cats, usage).map((c) => c.id)).toEqual(['c', 'a', 'd', 'b'])
  })

  it('leaves the order untouched without usage data', () => {
    expect(orderByUsage(cats, undefined).map((c) => c.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(orderByUsage(cats, new Map()).map((c) => c.id)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('sums report rows per category across currencies and ignores uncategorized', () => {
    expect(
      usageFromReport([
        { categoryId: 'a', transactionCount: 2 },
        { categoryId: 'a', transactionCount: 5 },
        { categoryId: null, transactionCount: 9 },
        { categoryId: 'b', transactionCount: 1 },
      ]),
    ).toEqual(new Map([
      ['a', 7],
      ['b', 1],
    ]))
  })
})
