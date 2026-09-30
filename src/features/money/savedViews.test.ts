import { describe, expect, it } from 'vitest'
import { EMPTY_FILTERS } from './transactionFilters'
import { addView, MAX_SAVED_VIEWS, readViews, removeView, sameFilters, writeViews } from './savedViews'

/** Track C, CI-C9 — saved Transactions views. */

const food = { ...EMPTY_FILTERS, categoryId: 'food', from: '2026-10-01' }
const card = { ...EMPTY_FILTERS, accountId: 'card' }

const memory = () => {
  const data = new Map<string, string>()
  return {
    data,
    storage: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    },
  }
}

describe('saved views', () => {
  it('adds a named view and refuses blank names, duplicate names and duplicate filters', () => {
    const one = addView([], '  Food  ', food, 'v1')!
    expect(one).toEqual([{ id: 'v1', name: 'Food', filters: food }])
    expect(addView(one, '   ', card, 'v2')).toBeNull()
    expect(addView(one, 'FOOD', card, 'v2')).toBeNull()
    expect(addView(one, 'Other', { ...food }, 'v2')).toBeNull()
    expect(addView(one, 'Card', card, 'v2')!.map((v) => v.id)).toEqual(['v1', 'v2'])
  })

  it('holds at most the limit and removes by id', () => {
    let views = [] as ReturnType<typeof removeView>
    for (let i = 0; i < MAX_SAVED_VIEWS; i += 1) {
      views = addView(views, `V${i}`, { ...EMPTY_FILTERS, text: `t${i}` }, `id${i}`)!
    }
    expect(addView(views, 'One more', card, 'x')).toBeNull()
    expect(removeView(views, 'id0')).toHaveLength(MAX_SAVED_VIEWS - 1)
  })

  it('compares every filter field', () => {
    expect(sameFilters(food, { ...food })).toBe(true)
    expect(sameFilters(food, { ...food, to: '2026-10-31' })).toBe(false)
  })

  it('round-trips through storage and drops malformed entries', () => {
    const { data, storage } = memory()
    writeViews([{ id: 'v1', name: 'Food', filters: food }], storage)
    expect(readViews(storage)).toEqual([{ id: 'v1', name: 'Food', filters: food }])
    data.set(
      'moneiro.saved-views.v1',
      JSON.stringify([
        { id: 'bad', name: 'Bad', filters: { ...food, type: 'loan' } },
        { id: 'v2', name: 'Card', filters: card },
        'junk',
      ]),
    )
    expect(readViews(storage).map((v) => v.id)).toEqual(['v2'])
    data.set('moneiro.saved-views.v1', '{oops')
    expect(readViews(storage)).toEqual([])
    expect(readViews(null)).toEqual([])
  })
})
