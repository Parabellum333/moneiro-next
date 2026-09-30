import { describe, expect, it } from 'vitest'
import { matchRule, normalizeForMatch, ruleMatches, suggestPattern } from './categorizationRules'
import type { CategorizationRule } from './categorizationRules'

const rule = (over: Partial<CategorizationRule> & { id: string; pattern: string }): CategorizationRule => ({
  match_field: 'any',
  category_id: `cat-${over.id}`,
  priority: 100,
  enabled: true,
  created_at: '2026-10-01T00:00:00Z',
  ...over,
})

describe('categorization rule matching', () => {
  it('matches case- and diacritic-insensitively inside the chosen field', () => {
    expect(normalizeForMatch('  Ștefan   CEL Mare ')).toBe('stefan cel mare')
    const linella = rule({ id: 'l', pattern: 'linella', match_field: 'merchant' })
    expect(ruleMatches(linella, { merchant: 'LINELLA #42', description: null })).toBe(true)
    expect(ruleMatches(linella, { merchant: null, description: 'linella' })).toBe(false)
    const any = rule({ id: 'a', pattern: 'Farmacie' })
    expect(ruleMatches(any, { merchant: null, description: 'Plata farmacie familiei' })).toBe(true)
  })

  it('ignores disabled rules and blank inputs', () => {
    expect(ruleMatches(rule({ id: 'd', pattern: 'x', enabled: false }), { merchant: 'x', description: null })).toBe(false)
    expect(ruleMatches(rule({ id: 'b', pattern: '  ' }), { merchant: 'x', description: null })).toBe(false)
    expect(matchRule([rule({ id: 'n', pattern: 'net' })], { merchant: null, description: null })).toBeNull()
  })

  it('prefers the lowest priority, then the longer pattern, then the older rule', () => {
    const subject = { merchant: 'Netflix.com', description: null }
    const broad = rule({ id: 'broad', pattern: 'net' })
    const specific = rule({ id: 'specific', pattern: 'netflix' })
    const urgent = rule({ id: 'urgent', pattern: 'net', priority: 5 })
    expect(matchRule([broad, specific], subject)!.id).toBe('specific')
    expect(matchRule([broad, specific, urgent], subject)!.id).toBe('urgent')
    const older = rule({ id: 'older', pattern: 'netflix', created_at: '2026-01-01T00:00:00Z' })
    expect(matchRule([specific, older], subject)!.id).toBe('older')
  })

  it('suggests a pattern without trailing reference numbers', () => {
    expect(suggestPattern({ merchant: 'NETFLIX.COM 4431', description: null })).toBe('NETFLIX.COM')
    expect(suggestPattern({ merchant: 'Linella #12', description: null })).toBe('Linella')
    expect(suggestPattern({ merchant: null, description: 'Chirie octombrie' })).toBe('Chirie octombrie')
    expect(suggestPattern({ merchant: null, description: null })).toBe('')
  })
})
