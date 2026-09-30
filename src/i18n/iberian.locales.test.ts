import { describe, expect, it } from 'vitest'
import { agreedTagFor, fallbackChain } from './localeContract'
import { directionForTag, intlLocaleFor, resolveLocale } from './localeRegistry'

/**
 * Gate 65 — Portuguese and Spanish regional variants.
 *
 * Same contract as Gate 64: mapping ready, translations not invented.
 * Regional formatting differences (first day, currency) are asserted from
 * the registry so a future dictionary drop cannot silently unify them.
 */

const VARIANTS = ['pt-PT', 'pt-BR', 'es-ES', 'es-419'] as const

const dictionaries = import.meta.glob('./locales/*/*.ts', { eager: false })

function hasDictionary(tag: string): boolean {
  return Object.keys(dictionaries).some((p) => p.startsWith(`./locales/${tag}/`))
}

describe('portuguese and spanish variants (Gate 65)', () => {
  it.each([...VARIANTS])('%s resolves with an English-ending chain', (tag) => {
    expect(agreedTagFor(tag)).toBe(tag)
    const chain = fallbackChain(tag)
    expect(chain[chain.length - 1]).toBe('en')
    expect(directionForTag(tag)).toBe('ltr')
  })

  it('keeps the regional chains distinct', () => {
    expect(fallbackChain('pt-BR')).toEqual(['pt-BR', 'pt-PT', 'en'])
    expect(fallbackChain('pt-PT')).toEqual(['pt-PT', 'en'])
    expect(fallbackChain('es-419')).toEqual(['es-419', 'es-ES', 'en'])
  })

  it('keeps regional formatting distinct (no silent unification)', () => {
    const ptPT = resolveLocale('pt-PT')!
    const ptBR = resolveLocale('pt-BR')!
    expect(ptPT.currencies).toEqual(['EUR'])
    expect(ptBR.currencies).toEqual(['BRL'])
    expect(ptPT.firstDay).toBe(1)
    expect(ptBR.firstDay).toBe(0)
    const esES = resolveLocale('es-ES')!
    const es419 = resolveLocale('es-419')!
    expect(esES.intlLocale).toBe('es-ES')
    expect(es419.intlLocale).toBe('es-419')
    expect(new Intl.NumberFormat('pt-PT').format(1234.5)).not.toBe(
      new Intl.NumberFormat('pt-BR').format(1234.5),
    )
  })

  it('routes Latin American requests to es-419, Spain to es-ES', () => {
    for (const tag of ['es-MX', 'es-AR', 'es-CO', 'es-CL']) {
      expect(agreedTagFor(tag)).toBe('es-419')
    }
    expect(agreedTagFor('es-ES')).toBe('es-ES')
  })

  it('formats currency per region without throwing', () => {
    expect(new Intl.NumberFormat(intlLocaleFor('pt-BR'), { style: 'currency', currency: 'BRL' }).format(1).length).toBeGreaterThan(0)
    expect(new Intl.NumberFormat(intlLocaleFor('es-419'), { style: 'currency', currency: 'MXN' }).format(1).length).toBeGreaterThan(0)
  })

  it('keeps every variant disabled with no dictionary files', () => {
    for (const tag of VARIANTS) {
      expect(resolveLocale(tag)!.enabled, `${tag} must stay disabled`).toBe(false)
      expect(hasDictionary(tag), `${tag} must ship no invented content`).toBe(false)
    }
  })
})
