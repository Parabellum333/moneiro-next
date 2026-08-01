import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Etapa 7C.1a — structural guard against the export-household Edge
 * Function's real Deno entrypoint silently re-diverging from what this
 * hardening pass verified. Same rationale as `edgeFunctionParity.test.ts`
 * (5S.7c.1b) for fx-rates: this file is excluded from tsc/eslint (Deno,
 * not Node — see eslint.config.js), so a source-text read is the only
 * automated check that ever looks at it. Never invokes the file — Deno.serve
 * would need a real Deno runtime — this only proves shape, the same way
 * `edgeFunctionParity.test.ts` does for its own target.
 */

const INDEX_PATH = resolve(process.cwd(), 'supabase/functions/export-household/index.ts')
const source = readFileSync(INDEX_PATH, 'utf8')
const CONFIG_TOML_PATH = resolve(process.cwd(), 'supabase/config.toml')
const configToml = readFileSync(CONFIG_TOML_PATH, 'utf8')

/**
 * Strips `//`-to-end-of-line comments (this file's only comment style —
 * same convention as checkout-create/portal-link/fx-rates). The absence
 * checks below deliberately run against this stripped version: the
 * hardening's own explanatory comments legitimately name
 * `SUPABASE_SERVICE_ROLE_KEY`/`admin` when describing what was REMOVED —
 * a bare substring match against the full source would false-positive on
 * that prose. Presence checks (imports, `.order(`, etc.) still use the
 * full `source`, since matching inside a comment there is harmless.
 */
const codeOnly = source
  .split('\n')
  .map((line) => line.replace(/\/\/.*$/, ''))
  .join('\n')

describe('export-household Edge Function — no service_role client (Etapa 7C.1a)', () => {
  it('never reads SUPABASE_SERVICE_ROLE_KEY in actual code (only in explanatory comments, if at all)', () => {
    expect(codeOnly).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY/)
  })

  it('constructs exactly one Supabase client (userClient) — never a second, more-privileged one', () => {
    const calls = codeOnly.match(/\bcreateClient\s*\(/g) ?? []
    expect(calls).toHaveLength(1)
  })

  it('the one client is built with the anon key and the caller\'s own forwarded Authorization header', () => {
    const decl = source.match(/const\s+userClient\s*=\s*createClient\([^)]*\)[\s\S]*?\}\)/)
    expect(decl, 'userClient declaration not found').not.toBeNull()
    expect(decl![0]).toMatch(/anonKey/)
    expect(decl![0]).toMatch(/Authorization:\s*authHeader/)
  })

  it('no admin/service-role variable is ever declared in actual code', () => {
    expect(codeOnly).not.toMatch(/\b(?:const|let)\s+admin\b/)
    expect(codeOnly).not.toMatch(/\badmin\s*\./)
    expect(codeOnly).not.toMatch(/\b(?:const|let)\s+serviceKey\b/)
    expect(codeOnly).not.toMatch(/\b(?:const|let)\s+serviceRoleKey\b/i)
  })
})

describe('export-household Edge Function — deterministic row order (Etapa 7C.1a/7C.1b)', () => {
  it('every table fetch orders by created_at then id', () => {
    const call = source.match(/query\s*=\s*query\.order\([^)]*\)\.order\([^)]*\)/)
    expect(call, 'chained .order().order() call not found').not.toBeNull()
    expect(call![0]).toMatch(/order\(\s*['"]created_at['"]/)
    expect(call![0]).toMatch(/order\(\s*['"]id['"]/)
  })
})

describe('export-household Edge Function — real keyset pagination, never OFFSET (Etapa 7C.1b)', () => {
  it('uses a real keyset (.or() created_at/id compound) filter, never .range()/OFFSET pagination', () => {
    expect(codeOnly).toMatch(/\.or\(\s*`created_at\.gt\.\$\{cursor\.createdAt\}/)
    expect(codeOnly).not.toMatch(/\.range\s*\(/)
    expect(codeOnly).not.toMatch(/\boffset\b/i)
  })

  it('fetchPageViaUserClient takes and applies a pageSize-bounded .limit(), never one unbounded/very-large limit', () => {
    expect(codeOnly).toMatch(/\.limit\(\s*pageSize\s*\)/)
    // The 7C.1a-era single large fetch is gone — no `MAX_ROWS_PER_TABLE + 1`-shaped limit remains.
    expect(codeOnly).not.toMatch(/MAX_ROWS_PER_TABLE\s*\+\s*1/)
  })

  it('the fetch function is named for what it now does (one page, not one unbounded table read)', () => {
    expect(codeOnly).toMatch(/function\s+fetchPageViaUserClient\b/)
    expect(codeOnly).not.toMatch(/function\s+fetchTableViaUserClient\b/)
  })

  it('wires deps.fetchPage, not the retired deps.fetchTable', () => {
    expect(codeOnly).toMatch(/fetchPage\s*:/)
    expect(codeOnly).not.toMatch(/fetchTable\s*:/)
  })
})

describe('export-household Edge Function — imports and calls the shared handler', () => {
  it('imports handleExportHousehold from the shared, unit-tested module', () => {
    expect(source).toMatch(/import\s*\{[^}]*\bhandleExportHousehold\b[^}]*\}\s*from\s*['"][^'"]*\/features\/dataExport\/exportHandler\.ts['"]/)
  })

  it('actually calls handleExportHousehold(...) — not just importing it unused', () => {
    expect(source).toMatch(/\bhandleExportHousehold\(/)
  })

  it('does not re-implement the volume-limit or pagination constants locally', () => {
    for (const name of ['MAX_ROWS_PER_TABLE', 'MAX_TOTAL_ROWS', 'MAX_UNCOMPRESSED_BYTES', 'MAX_ZIP_BYTES', 'PAGE_SIZE', 'MAX_PAGES_PER_TABLE']) {
      expect(source, `found a local re-declaration of "${name}"`).not.toMatch(new RegExp(`\\bconst\\s+${name}\\b`))
    }
  })
})

describe('export-household Edge Function — verify_jwt stays at its default (true)', () => {
  it('config.toml has no [functions.export-household] section at all', () => {
    expect(configToml).not.toMatch(/\[functions\.export-household\]/)
  })
})

describe('export-household Edge Function — response/CORS discipline', () => {
  it('CORS is driven only by MONEIRO_ALLOWED_ORIGINS — never a wildcard', () => {
    expect(source).toMatch(/MONEIRO_ALLOWED_ORIGINS/)
    expect(source).not.toMatch(/Access-Control-Allow-Origin['"]?\s*:\s*['"]\*['"]/)
  })

  it('the success response Content-Type header value is literally application/octet-stream (never application/zip, which would corrupt the binary via the client SDK)', () => {
    // Scoped to the 200-response block specifically (the file's generic
    // `json()` helper sets its own, unrelated application/json Content-Type
    // for every OTHER status), and to code only — not the surrounding
    // explanatory comment, which legitimately names "application/zip" as
    // the format being deliberately avoided.
    const successBlock = codeOnly.match(/case 200:[\s\S]*?headers:\s*\{[\s\S]*?\n\s*\}/)
    expect(successBlock, '200 response block not found').not.toBeNull()
    const headerLine = successBlock![0].match(/'Content-Type':\s*'([^']+)'/)
    expect(headerLine, "'Content-Type' header assignment not found inside the 200 block").not.toBeNull()
    expect(headerLine![1]).toBe('application/octet-stream')
  })

  it('the catch-all error handler never logs anything beyond a short message string', () => {
    const catchBlock = source.match(/\} catch \(e\) \{[\s\S]*?\n\}\)/)
    expect(catchBlock, 'outer catch block not found').not.toBeNull()
    expect(catchBlock![0]).toMatch(/console\.error/)
    expect(catchBlock![0]).not.toMatch(/JSON\.stringify\(e\)/)
  })
})
