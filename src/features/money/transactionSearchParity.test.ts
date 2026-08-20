import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { searchKey } from './transactionFilters'

/**
 * Premium 1.0 Gate 9b-e-g — the TypeScript half of the folding contract.
 *
 * Server-side search only preserves the documented promise ("Alimentație" ≡
 * "alimentatie") if the database folds text exactly as this app always has.
 * Two implementations in two languages cannot be proved equal by inspection,
 * so they are pinned to a SHARED CORPUS instead:
 *
 *   * this suite asserts `searchKey(input) === expected` for every pair, and
 *   * `supabase/tests/transaction_search.test.sql` asserts
 *     `public.transaction_search_key(input) = expected` for the same pairs.
 *
 * If either implementation drifts, one of the two suites fails and names the
 * exact string that diverged. Neither can be "fixed" by editing the other.
 */

/**
 * Every pair here is also asserted in SQL. Keep the two lists in step: the
 * structural test below fails if a case exists here and not there.
 */
const CORPUS: { input: string; expected: string }[] = [
  { input: 'Alimentație', expected: 'alimentatie' },
  { input: 'ALIMENTAŢIE', expected: 'alimentatie' },
  { input: 'Kaufland', expected: 'kaufland' },
  { input: 'București', expected: 'bucuresti' },
  { input: 'Târgu Mureș', expected: 'targu mures' },
  { input: 'Café Ürünler ñandú', expected: 'cafe urunler nandu' },
  { input: 'Straße Ø đ', expected: 'straße ø đ' },
  { input: '', expected: '' },
]

describe('the folding contract, TypeScript side', () => {
  it.each(CORPUS)('folds "$input" to "$expected"', ({ input, expected }) => {
    expect(searchKey(input)).toBe(expected)
  })

  it('is idempotent — folding a folded key changes nothing', () => {
    for (const { input } of CORPUS) {
      expect(searchKey(searchKey(input))).toBe(searchKey(input))
    }
  })

  it('leaves characters that do not decompose alone', () => {
    // ß, ø, đ and æ have no NFD decomposition, so neither implementation may
    // "helpfully" transliterate them. A search for "strasse" must NOT find
    // "Straße", because that is not what this app has ever promised.
    expect(searchKey('Straße')).toBe('straße')
    expect(searchKey('Straße')).not.toBe('strasse')
    expect(searchKey('æther')).toBe('æther')
  })

  it('folds a decomposed input the same as a precomposed one', () => {
    const precomposed = 'ă'
    const decomposed = 'ă'
    expect(precomposed).not.toBe(decomposed)
    expect(searchKey(precomposed)).toBe(searchKey(decomposed))
    expect(searchKey(decomposed)).toBe('a')
  })
})

describe('the SQL side asserts the same corpus', () => {
  const sql = readFileSync('supabase/tests/transaction_search.test.sql', 'utf8')

  it.each(CORPUS)('SQL pins "$input" too', ({ input, expected }) => {
    // The empty string is asserted in SQL with a different literal form.
    if (input === '') {
      expect(sql).toContain("transaction_search_key('')")
      return
    }
    const escaped = input.replace(/'/g, "''")
    expect(
      sql.includes(`transaction_search_key('${escaped}')`),
      `supabase/tests/transaction_search.test.sql does not fold "${input}"`,
    ).toBe(true)
    expect(sql).toContain(`'${expected}'`)
  })

  it('asserts the SQL function is IMMUTABLE, which is what lets it be stored', () => {
    expect(sql).toContain("proname='transaction_search_key'), 'i'")
  })
})

describe('the migration implements the same definition this file documents', () => {
  const migration = readFileSync(
    'supabase/migrations/20260820150412_transaction_search.sql',
    'utf8',
  )

  it('folds with NFD normalisation, combining-mark removal, then lower', () => {
    expect(migration).toContain('normalize(p_value, nfd)')
    expect(migration).toContain('lower(regexp_replace(')
  })

  /**
   * The migration's prose explains at length WHY `unaccent` was rejected, so a
   * raw substring check would fail on the explanation. Stripping `--` comments
   * asserts what the code does without penalising it for saying why.
   */
  const code = migration
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n')

  it('does not use unaccent, which is only STABLE and cannot be stored', () => {
    // `comment on function ... is '...'` is executable SQL that legitimately
    // explains the rejection in prose, so the check is for a CALL and for an
    // install — the two things that would actually make unaccent load-bearing.
    expect(code).not.toContain('extensions.unaccent')
    expect(code).not.toContain('create extension')
    expect(code).not.toMatch(/\bunaccent\s*\(\s*(p_|t\.|merchant|description)/)
  })

  it('adds no index — the stored column made one unnecessary', () => {
    expect(code).not.toContain('create index')
  })

  it('keeps the function SECURITY INVOKER with a pinned search_path', () => {
    expect(code).toContain('security invoker')
    expect(code).not.toContain('security definer')
    expect(code).toContain("set search_path = ''")
  })

  it('revokes EXECUTE from public and anon, and grants only to authenticated', () => {
    expect(code).toContain('from public, anon')
    expect(code).toContain('to authenticated')
    expect(code).not.toContain('service_role')
    expect(code).not.toContain('auth.role()')
  })

  it('uses no dynamic SQL', () => {
    expect(code).not.toContain('execute format')
    expect(code).not.toMatch(/\bexecute\s+'/)
  })

  it('trims with a whitespace class, not btrim — btrim strips spaces only', () => {
    // The bug this pins: `btrim(x)` leaves tabs and newlines in place, so a
    // term of whitespace would have been a real search for whitespace while
    // the client treated it as no search at all. Caught by pgTAP, not review.
    expect(migration).toContain(String.raw`regexp_replace(coalesce(p_search, ''), '^\s+|\s+$', '', 'g')`)
    expect(migration).not.toContain('btrim(coalesce(p_search')
  })

  it('escapes backslash before the other LIKE metacharacters', () => {
    const body = migration.slice(migration.indexOf('v_pattern :='))
    // One backslash, built rather than typed: the character is hard to read in
    // a nested-quoting context and easy to miscount.
    const BS = '\\'
    const backslash = body.indexOf(`'${BS}', '${BS}${BS}'`)
    const percent = body.indexOf(`'%', '${BS}%'`)
    const underscore = body.indexOf(`'_', '${BS}_'`)
    expect(backslash, 'the backslash replace is missing').toBeGreaterThan(-1)
    expect(percent, 'the percent replace is missing').toBeGreaterThan(-1)
    expect(underscore, 'the underscore replace is missing').toBeGreaterThan(-1)
    // The INNERMOST replace runs first and appears leftmost in the source.
    // Backslash must be it: escaping it after % and _ would double-escape the
    // backslashes those two just introduced.
    expect(backslash).toBeLessThan(percent)
    expect(percent).toBeLessThan(underscore)
  })
})
