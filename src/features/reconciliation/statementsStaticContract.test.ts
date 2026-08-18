import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ACCEPTED_FILE_EXTENSIONS, MAX_FILE_BYTES, MAX_LINES } from './statementsContract'
import { MAX_FILE_BYTES as PARSER_MAX_BYTES, MAX_LINES as PARSER_MAX_LINES } from './parsers/types'

/**
 * Premium 1.0 Gate 9b-b — the static half of the contract.
 *
 * Some promises cannot be proved by rendering: that a pure view never opens a
 * database client, that the raw statement file is never uploaded, that no
 * surface invents its own money or date formatting, and that the limits the UI
 * advertises are the parser's own. Those are read off the source here, so a
 * regression fails a test instead of shipping.
 */

const ROOT = join(process.cwd(), 'src', 'features', 'reconciliation')

const read = (relative: string) => readFileSync(join(ROOT, relative), 'utf8')

/** The three surfaces this gate owns, as pure views. */
const VIEWS = [
  'components/StatementsListView.tsx',
  'components/StatementDetailView.tsx',
  'components/ImportWizardSteps.tsx',
]

/** Their containers — the only place hooks, routing and writes belong. */
const CONTAINERS = [
  'pages/StatementsListPage.tsx',
  'pages/StatementImportPage.tsx',
  'pages/StatementImportDetailPage.tsx',
]

describe('the views own no data access', () => {
  it.each(VIEWS)('%s never touches the Supabase client', (file) => {
    const source = read(file)
    expect(source).not.toContain('getSupabaseClient')
    expect(source).not.toContain('@/lib/supabase/client')
  })

  it.each(VIEWS)('%s issues no query and no mutation', (file) => {
    const source = read(file)
    expect(source).not.toContain('useQuery')
    expect(source).not.toContain('useMutation')
    expect(source).not.toContain('@tanstack/react-query')
  })

  it.each(VIEWS)('%s reads no route params and no router state', (file) => {
    const source = read(file)
    expect(source).not.toContain('useParams')
    expect(source).not.toContain('useSearchParams')
    expect(source).not.toContain('useNavigate')
  })

  it.each(VIEWS)('%s calls no reconciliation service function directly', (file) => {
    expect(read(file)).not.toContain("from '../reconciliationService'")
  })
})

describe('each container returns the real view', () => {
  it('the statements list container renders StatementsListView', () => {
    const source = read('pages/StatementsListPage.tsx')
    expect(source).toContain("from '../components/StatementsListView'")
    expect(source).toContain('<StatementsListView')
  })

  it('the detail container renders StatementDetailView with the real line item', () => {
    const source = read('pages/StatementImportDetailPage.tsx')
    expect(source).toContain("from '../components/StatementDetailView'")
    expect(source).toContain('<StatementDetailView')
    expect(source).toContain('<StatementLineItem')
  })

  it('the import container renders the real wizard steps', () => {
    const source = read('pages/StatementImportPage.tsx')
    expect(source).toContain("from '../components/ImportWizardSteps'")
    for (const step of ['<WizardStepper', '<ImportFileStep', '<ImportPreviewStep', '<ImportConfirmStep']) {
      expect(source).toContain(step)
    }
  })

  it('the import container still renders the real CSV mapping form', () => {
    expect(read('pages/StatementImportPage.tsx')).toContain('<CsvMappingForm')
  })
})

describe('the raw file never leaves the browser', () => {
  const IMPORT_SOURCES = ['pages/StatementImportPage.tsx', 'components/ImportWizardSteps.tsx']

  it.each(IMPORT_SOURCES)('%s never reaches Supabase Storage', (file) => {
    const source = read(file)
    expect(source).not.toContain('.storage')
    expect(source).not.toContain('storage.from')
  })

  it.each(IMPORT_SOURCES)('%s issues no fetch, XHR or FormData upload of its own', (file) => {
    const source = read(file)
    expect(source).not.toMatch(/\bfetch\s*\(/)
    expect(source).not.toContain('XMLHttpRequest')
    expect(source).not.toContain('FormData')
    expect(source).not.toContain('navigator.sendBeacon')
  })

  it('the commit path sends parsed LINES, never the file or its text', () => {
    const source = read('pages/StatementImportPage.tsx')
    expect(source).toContain('addLines.mutateAsync(build.newInputs)')
    // The file's own text is read for CSV parsing only, and is never a payload.
    expect(source).not.toMatch(/fileText\s*:/)
    expect(source).not.toMatch(/rawFile\s*:/)
    expect(source).not.toMatch(/fileContent\s*:/)
  })

  it('only the hash and the file NAME are stored, never the contents', () => {
    const source = read('pages/StatementImportPage.tsx')
    expect(source).toContain('fileHash: file.state.hash')
    expect(source).toContain('fileName: file.state.fileName')
  })
})

describe('no surface converts currency or formats money by hand', () => {
  const ALL = [...VIEWS, ...CONTAINERS]

  it.each(ALL)('%s never calls a currency converter', (file) => {
    const source = read(file)
    expect(source).not.toContain('convertAmount')
    expect(source).not.toContain('useFxRate')
    expect(source).not.toContain('exchangeRate')
  })

  it.each(ALL)('%s never hand-rolls a money string', (file) => {
    const source = read(file)
    expect(source).not.toContain('toFixed(')
    expect(source).not.toContain('parseFloat(')
    expect(source).not.toContain('Number(')
    expect(source).not.toContain('new Intl.NumberFormat')
  })

  it.each(ALL)('%s never hand-rolls a date string', (file) => {
    const source = read(file)
    expect(source).not.toContain('new Intl.DateTimeFormat')
    expect(source).not.toContain('toLocaleDateString')
    expect(source).not.toContain('toISOString')
  })

  it('money is formatted only through the shared formatter', () => {
    for (const file of ['components/StatementDetailView.tsx', 'pages/StatementImportPage.tsx']) {
      expect(read(file)).toContain("formatMoney")
    }
  })
})

describe('the limits the UI advertises are the parser own', () => {
  it('re-exports them rather than restating them', () => {
    expect(MAX_FILE_BYTES).toBe(PARSER_MAX_BYTES)
    expect(MAX_LINES).toBe(PARSER_MAX_LINES)
  })

  it('the contract module imports them from the parser', () => {
    expect(read('statementsContract.ts')).toContain("from './parsers/types'")
  })

  it('no surface hard-codes a different ceiling', () => {
    for (const file of [...VIEWS, ...CONTAINERS]) {
      const source = read(file)
      expect(source).not.toContain('50_000')
      expect(source).not.toContain('50000')
      expect(source).not.toContain('10 * 1024 * 1024')
    }
  })

  it('offers exactly the extensions the real parsers accept', () => {
    expect([...ACCEPTED_FILE_EXTENSIONS]).toEqual(['.csv', '.txt', '.ofx', '.qfx', '.qif', '.xml'])
  })
})

describe('the parser, matcher, lifecycle and RPC layers are untouched by this gate', () => {
  it('no surface imports a parser internal beyond the shared types and helpers', () => {
    const allowed = ['parsers/types', 'parsers/normalize', 'parsers/csv', 'parsers/dates', 'parsers/index']
    for (const file of [...VIEWS, ...CONTAINERS]) {
      const source = read(file)
      const imports = [...source.matchAll(/from '(?:\.\.\/|\.\/)(parsers\/[a-zA-Z]+)'/g)].map((m) => m[1])
      for (const specifier of imports) {
        expect(allowed, `${file} imports ${specifier}`).toContain(specifier)
      }
    }
  })

  it('no surface calls an RPC directly', () => {
    for (const file of [...VIEWS, ...CONTAINERS]) {
      expect(read(file)).not.toContain('.rpc(')
    }
  })

  it('no surface writes a lifecycle status of its own', () => {
    for (const file of [...VIEWS, ...CONTAINERS]) {
      const source = read(file)
      expect(source).not.toMatch(/status:\s*'(staging|reviewed|committed|archived)'/)
    }
  })

  it('no surface deletes anything', () => {
    for (const file of [...VIEWS, ...CONTAINERS]) {
      const source = read(file)
      expect(source).not.toContain('.delete(')
      expect(source).not.toContain('hardDelete')
    }
  })

  it('the matching engine is still consulted only through the shared adapters', () => {
    const detail = read('pages/StatementImportDetailPage.tsx')
    expect(detail).toContain("buildCandidates")
    expect(detail).not.toContain('suggestMatches')
  })
})

describe('Gate 9b-a query metadata is consumed, not discarded', () => {
  it('every container reads .rows rather than treating a page as an array', () => {
    for (const file of CONTAINERS) {
      expect(read(file)).toContain('.rows')
    }
  })

  it('the list and detail containers pass truncation through to their view', () => {
    expect(read('pages/StatementsListPage.tsx')).toContain('isTruncated')
    expect(read('pages/StatementImportDetailPage.tsx')).toContain('isTruncated')
  })

  it('the import container surfaces a capped dedup read', () => {
    expect(read('pages/StatementImportPage.tsx')).toContain('existingLines.data?.isTruncated')
  })
})
