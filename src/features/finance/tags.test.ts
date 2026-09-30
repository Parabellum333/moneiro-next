import { describe, expect, it } from 'vitest'
import { MAX_TAGS_PER_TRANSACTION, addTag, categoryPathLabel, groupByParent, normalizeTag, tagDiff } from './tags'

/** Track C, CI-C2 — tags and subcategory helpers. */

describe('tags', () => {
  it('normalizes free text into a stored tag', () => {
    expect(normalizeTag('  #Vacanță Brașov ')).toBe('vacanță-brașov')
    expect(normalizeTag('WORK')).toBe('work')
    expect(normalizeTag('   ')).toBe('')
    expect(normalizeTag('x'.repeat(40))).toHaveLength(30)
  })

  it('adds each tag once, up to the limit', () => {
    expect(addTag(['work'], 'Work')).toEqual(['work'])
    expect(addTag(['work'], 'trip')).toEqual(['work', 'trip'])
    expect(addTag([], '  ')).toEqual([])
    const full = Array.from({ length: MAX_TAGS_PER_TRANSACTION }, (_, i) => `t${i}`)
    expect(addTag(full, 'more')).toEqual(full)
  })

  it('computes what to insert and delete', () => {
    expect(tagDiff(['a', 'b'], ['b', 'c'])).toEqual({ add: ['c'], remove: ['a'] })
    expect(tagDiff([], [])).toEqual({ add: [], remove: [] })
  })
})

describe('subcategories', () => {
  const cats = [
    { id: 'food', parent_id: null, name: 'Mâncare' },
    { id: 'fun', parent_id: null, name: 'Distracție' },
    { id: 'cafe', parent_id: 'food', name: 'Cafenele' },
    { id: 'cinema', parent_id: 'fun', name: 'Cinema' },
    { id: 'orphan', parent_id: 'gone', name: 'Orfan' },
  ]
  const label = (c: { name: string }) => c.name

  it('labels a subcategory with its parent', () => {
    expect(categoryPathLabel(cats[2]!, cats, label)).toBe('Mâncare › Cafenele')
    expect(categoryPathLabel(cats[0]!, cats, label)).toBe('Mâncare')
    expect(categoryPathLabel(cats[4]!, cats, label)).toBe('Orfan')
  })

  it('lists each parent followed by its children, keeping parent order', () => {
    expect(groupByParent(cats).map((c) => c.id)).toEqual(['food', 'cafe', 'fun', 'cinema', 'orphan'])
  })
})
