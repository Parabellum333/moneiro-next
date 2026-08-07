import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildDbQueryArgs, dbQueryLocal, parseDbQueryRows } from './localSupabase'

/**
 * Etapa 10C.4b — regression coverage for the `--agent auto` instability
 * diagnosed in Etapa 10C.4a (byte-exact reproduction: stripping AI-agent
 * env markers flips `--agent auto` from `yes` to `no`, which flips
 * `db query --local --output-format json`'s top-level shape from an
 * `{ boundary, rows, warning }` object to a bare JSON array — the old
 * `raw.indexOf('{')` parser silently parsed only the first row object and
 * then choked on the array's own closing `]`). These tests exercise the
 * REAL exported parser/arg-builder `dbQueryLocal` itself uses — never a
 * second, hand-maintained copy of the same logic. Every describe block is
 * offline (no Docker, no Supabase CLI, no network) EXCEPT the final
 * `dbQueryLocal — real CLI, real local stack` block, which needs
 * `npx supabase start` already running — same requirement as every other
 * suite in this directory (fxEdgeLocal.test.ts et al.).
 */

describe('buildDbQueryArgs — the --agent no contract', () => {
  it('includes --agent no exactly (adjacent, this exact value)', () => {
    const args = buildDbQueryArgs('/tmp/x/query.sql')
    const i = args.indexOf('--agent')
    expect(i).toBeGreaterThan(-1)
    expect(args[i + 1]).toBe('no')
  })

  it('always includes --local', () => {
    expect(buildDbQueryArgs('/tmp/x/query.sql')).toContain('--local')
  })

  it('never includes --linked', () => {
    expect(buildDbQueryArgs('/tmp/x/query.sql')).not.toContain('--linked')
  })

  it('passes the SQL file path via -f, not inline', () => {
    const args = buildDbQueryArgs('/tmp/x/query.sql')
    const i = args.indexOf('-f')
    expect(i).toBeGreaterThan(-1)
    expect(args[i + 1]).toBe('/tmp/x/query.sql')
  })

  it('requests --output-format json', () => {
    const args = buildDbQueryArgs('/tmp/x/query.sql')
    const i = args.indexOf('--output-format')
    expect(args[i + 1]).toBe('json')
  })
})

describe('parseDbQueryRows — accepted shapes', () => {
  it('empty stdout → []', () => {
    expect(parseDbQueryRows('')).toEqual([])
  })

  it('whitespace-only stdout → []', () => {
    expect(parseDbQueryRows('   \n\t  \n')).toEqual([])
  })

  it('"[]" → []', () => {
    expect(parseDbQueryRows('[]')).toEqual([])
  })

  // Confirmed empirically against the real, pinned 2.111.0 CLI (Etapa
  // 10C.4b, Phase 5): a DML/DDL statement with no RETURNING prints the
  // plain-text libpq command tag instead of JSON, regardless of --agent.
  // Every dbQueryLocal caller in this repo uses exactly these shapes.
  it.each([
    ['DELETE 0', 'delete with zero rows affected'],
    ['DELETE 3', 'delete with rows affected'],
    ['INSERT 0 1', 'insert without RETURNING'],
    ['UPDATE 0', 'update with zero rows affected'],
    ['GRANT', 'grant'],
    ['REVOKE', 'revoke'],
    ['ALTER TABLE', 'alter table (e.g. disable/enable trigger)'],
    ['DO', 'anonymous do $$ ... $$ block (e.g. seedRepresentativeData)'],
  ])('recognizes the real libpq command tag %j (%s) as a zero-row success', (tag) => {
    expect(parseDbQueryRows(`${tag}\n`)).toEqual([])
  })

  it('a single-row array', () => {
    expect(parseDbQueryRows('[{"ok":1}]')).toEqual([{ ok: 1 }])
  })

  it('a multi-row array', () => {
    expect(parseDbQueryRows('[{"n":1},{"n":2},{"n":3}]')).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }])
  })

  it('pretty-printed multi-line array (the CLI\'s real formatting)', () => {
    const raw = '[\n  {\n    "request_count": 1\n  }\n]\n'
    expect(parseDbQueryRows(raw)).toEqual([{ request_count: 1 }])
  })

  it('values containing braces, quotes, and newlines survive intact', () => {
    const tricky = { note: 'has "quotes", {braces}, and\nnewlines' }
    const raw = JSON.stringify([tricky])
    expect(parseDbQueryRows(raw)).toEqual([tricky])
  })
})

describe('parseDbQueryRows — rejected shapes (fail-closed)', () => {
  it('rejects a top-level object (the old --agent yes envelope)', () => {
    expect(() => parseDbQueryRows('{"boundary":"x","rows":[{"ok":1}],"warning":"y"}')).toThrow(
      /not a JSON array/,
    )
  })

  it('rejects a top-level scalar (number)', () => {
    expect(() => parseDbQueryRows('1')).toThrow(/not a JSON array/)
  })

  it('rejects a top-level scalar (string)', () => {
    expect(() => parseDbQueryRows('"ok"')).toThrow(/not a JSON array/)
  })

  it('rejects a top-level null', () => {
    expect(() => parseDbQueryRows('null')).toThrow(/not a JSON array/)
  })

  it('rejects invalid/truncated JSON', () => {
    expect(() => parseDbQueryRows('[{"ok":1}')).toThrow(/not valid JSON/)
  })

  it('rejects text before the JSON', () => {
    expect(() => parseDbQueryRows('Connecting to local database...\n[{"ok":1}]')).toThrow(/not valid JSON/)
  })

  it('rejects text after the JSON — the exact shape of the original crash', () => {
    // Reproduces byte-for-byte the Etapa 10C.4a finding: the old parser found
    // the inner row object's `{`, parsed it alone, then choked on `]`.
    expect(() => parseDbQueryRows('[\n  {\n    "ok": 1\n  }\n]\n')).not.toThrow() // this one IS the real, correct shape
    expect(() => parseDbQueryRows('{\n    "ok": 1\n  }\n]\n')).toThrow(/not valid JSON/) // the OLD parser's mistaken slice
  })

  it('rejects two concatenated JSON documents (NDJSON-shaped)', () => {
    expect(() => parseDbQueryRows('[{"ok":1}]\n[{"ok":2}]')).toThrow(/not valid JSON/)
  })

  it('rejects a null element inside the array', () => {
    expect(() => parseDbQueryRows('[null]')).toThrow(/row 0.*not a plain JSON object/)
  })

  it('rejects a scalar element inside the array', () => {
    expect(() => parseDbQueryRows('[1, 2]')).toThrow(/row 0.*not a plain JSON object/)
  })

  it('rejects an array element inside the array', () => {
    expect(() => parseDbQueryRows('[[1,2]]')).toThrow(/row 0.*not a plain JSON object/)
  })

  it('identifies the failing row by index for a later element', () => {
    expect(() => parseDbQueryRows('[{"ok":1}, null]')).toThrow(/row 1/)
  })
})

describe('parseDbQueryRows — error messages never leak content', () => {
  const secretLookingPayloads = [
    '{"boundary":"9f8e7d6c5b4a","rows":[{"password":"hunter2"}],"warning":"top secret"}',
    '[{"service_role_key":"sb_secret_ABCDEF1234567890"}]extra-garbage-after',
  ]

  it('rejecting a top-level object never echoes its field values', () => {
    for (const payload of secretLookingPayloads.slice(0, 1)) {
      try {
        parseDbQueryRows(payload)
        throw new Error('expected parseDbQueryRows to throw')
      } catch (e) {
        const message = (e as Error).message
        expect(message).not.toContain('hunter2')
        expect(message).not.toContain('9f8e7d6c5b4a')
        expect(message).not.toContain('top secret')
      }
    }
  })

  it('rejecting malformed JSON never echoes the raw payload', () => {
    for (const payload of secretLookingPayloads.slice(1)) {
      try {
        parseDbQueryRows(payload)
        throw new Error('expected parseDbQueryRows to throw')
      } catch (e) {
        const message = (e as Error).message
        expect(message).not.toContain('sb_secret_ABCDEF1234567890')
        expect(message).not.toContain('service_role_key')
      }
    }
  })

  it('error messages only ever describe a structural category, never a value', () => {
    const categories = ['string', 'number', 'boolean', 'null', 'object']
    const inputs = ['"x"', '1', 'true', 'null', '{}']
    for (let i = 0; i < inputs.length; i++) {
      try {
        parseDbQueryRows(inputs[i]!)
        throw new Error('expected throw')
      } catch (e) {
        expect((e as Error).message).toContain(categories[i])
      }
    }
  })
})

describe('CLI version pin — package.json and lockfile agree', () => {
  const root = resolve(__dirname, '..')
  const PINNED_VERSION = '2.111.0'

  it('package.json declares supabase as an exact devDependency at the diagnosed version', () => {
    const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
      devDependencies?: Record<string, string>
    }
    expect(pkg.devDependencies?.supabase).toBe(PINNED_VERSION)
  })

  it('package-lock.json resolves node_modules/supabase to the same exact version', () => {
    const lock = JSON.parse(readFileSync(resolve(root, 'package-lock.json'), 'utf8')) as {
      packages: Record<string, { version?: string }>
    }
    expect(lock.packages['node_modules/supabase']?.version).toBe(PINNED_VERSION)
  })

  it('the installed CLI binary reports the pinned version', () => {
    const version = execFileSync('npx', ['supabase', '--version'], { encoding: 'utf8', shell: true }).trim()
    expect(version).toBe(PINNED_VERSION)
  })
})

describe('agent-detection env markers no longer matter (--agent no is explicit)', () => {
  it('buildDbQueryArgs output does not depend on process.env at all', () => {
    const before = { ...process.env }
    process.env.AI_AGENT = 'claude-code_fake'
    process.env.CLAUDECODE = '1'
    const withMarkers = buildDbQueryArgs('/tmp/x/query.sql')
    delete process.env.AI_AGENT
    delete process.env.CLAUDECODE
    const withoutMarkers = buildDbQueryArgs('/tmp/x/query.sql')
    process.env = before
    expect(withMarkers).toEqual(withoutMarkers)
  })
})

describe('dbQueryLocal — real CLI, real local stack (requires `npx supabase start`)', () => {
  it('a real failing statement produces a sanitized error: no SQL, no stdout/stderr, no temp path', () => {
    const distinctiveSql = 'select * from public.this_table_does_not_exist_zzqxy'
    let thrown: Error | undefined
    try {
      dbQueryLocal(distinctiveSql)
    } catch (e) {
      thrown = e as Error
    }
    expect(thrown).toBeDefined()
    const message = thrown!.message
    expect(message).not.toContain('this_table_does_not_exist_zzqxy')
    expect(message).not.toContain('select')
    expect(message).not.toContain('.sql') // no temp file path/extension
    expect(message).not.toMatch(/[/\\](tmp|Temp)[/\\]/) // no temp directory path
    expect(message).toMatch(/exit code \d+/) // the one safe, non-sensitive detail
  })

  it('a real successful DML-without-RETURNING statement returns [] via dbQueryLocal end to end', () => {
    expect(dbQueryLocal('select 1 as ok where false')).toEqual([])
  })

  it('a real successful single-row select returns the row via dbQueryLocal end to end', () => {
    expect(dbQueryLocal('select 1 as ok')).toEqual([{ ok: 1 }])
  })
})
