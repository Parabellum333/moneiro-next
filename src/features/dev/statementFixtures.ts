import type { ParsedSummary } from '@/features/reconciliation/statementsModel'
import type { BankStatementImportRow, BankStatementLineRow } from '@/lib/supabase/database.types'
import type { ImportStep } from '@/features/reconciliation/statementsContract'
import { RECON_LIMITS } from '@/features/reconciliation/queryScope'

/**
 * Premium 1.0 Gate 9b-b — deterministic, entirely synthetic fixtures for the
 * dev-only Statements preview (`/dev/app-shell/statement*`).
 *
 * Dev-only: imported exclusively from `AppShellPreviewHarness.tsx`, itself
 * routed only under `import.meta.env.DEV || VITE_E2E` (`src/app/routes.tsx`),
 * so it is stripped from a real production build — proven by
 * `devRoutesIsolation.test.ts` and by a direct grep of `dist/`.
 *
 * No real person, no real bank, no real balance, no real file name. Every date
 * is a hard-coded constant so a capture taken today and one taken next month
 * are byte-identical. Nothing here parses, hashes, uploads or queries — the
 * fixtures are the DATA, and the real components do everything else.
 */

export const STATEMENT_SCENARIOS = [
  'statements-complete',
  'statements-empty',
  'statements-loading',
  'statements-error',
  'statements-truncated',
  'statements-limit',
  'statement-import-file',
  'statement-import-mapping',
  'statement-import-preview',
  'statement-import-duplicates',
  'statement-import-errors',
  'statement-import-truncated',
  'statement-detail-staging',
  'statement-detail-reviewed',
  'statement-detail-committed',
  'statement-detail-truncated',
  'statement-detail-empty',
  'statement-detail-error',
  'statement-long-content',
  'statement-mobile-320',
] as const

export type StatementScenario = (typeof STATEMENT_SCENARIOS)[number]

export function isStatementScenario(value: string | undefined): value is StatementScenario {
  return (STATEMENT_SCENARIOS as readonly string[]).includes(value ?? '')
}

export const STATEMENT_SCENARIO_LABEL: Record<StatementScenario, string> = {
  'statements-complete': 'Statements: list',
  'statements-empty': 'Statements: empty',
  'statements-loading': 'Statements: loading',
  'statements-error': 'Statements: error',
  'statements-truncated': 'Statements: truncated',
  'statements-limit': 'Statements: plan limit',
  'statement-import-file': 'Import: file',
  'statement-import-mapping': 'Import: mapping',
  'statement-import-preview': 'Import: preview',
  'statement-import-duplicates': 'Import: duplicates',
  'statement-import-errors': 'Import: errors',
  'statement-import-truncated': 'Import: truncated',
  'statement-detail-staging': 'Detail: staging',
  'statement-detail-reviewed': 'Detail: reviewed',
  'statement-detail-committed': 'Detail: committed',
  'statement-detail-truncated': 'Detail: truncated',
  'statement-detail-empty': 'Detail: empty',
  'statement-detail-error': 'Detail: error',
  'statement-long-content': 'Detail: long content',
  'statement-mobile-320': 'Statements: 320px',
}

/** Which of the three real surfaces a scenario previews. */
export type StatementSurface = 'list' | 'import' | 'detail'

/* --------------------------------------------------------------- list rows */

/**
 * Gate 9b-b.1 — the fixtures carry ISO VALUES, never pre-formatted labels.
 *
 * V1 hard-coded already-formatted month strings, which put English month names
 * into a Romanian interface and, worse, meant the preview was not exercising
 * `formatIsoDate` at all. Now the harness builds its rows with the REAL
 * `buildStatementRows`, so what a capture shows is what production would render
 * for that locale — and a locale bug shows up in the preview instead of hiding
 * behind a literal.
 */
const importRow = (
  over: Record<string, unknown> & { id: string },
): BankStatementImportRow =>
  ({
    household_id: 'dev-preview-household-fixture',
    account_id: 'acc-checking',
    currency: 'RON',
    format: 'csv',
    file_name: 'fixture-statement.csv',
    file_hash: `hash-${over.id}`,
    period_start: '2026-03-01',
    period_end: '2026-03-31',
    statement_opening_balance: '8200.0000',
    statement_closing_balance: '8420.5000',
    status: 'staging',
    created_at: '2026-03-04T09:00:00Z',
    ...over,
  }) as unknown as BankStatementImportRow

export const FIXTURE_IMPORTS: BankStatementImportRow[] = [
  importRow({ id: 'imp-1' }),
  importRow({
    id: 'imp-2',
    status: 'reviewed',
    created_at: '2026-02-04T09:00:00Z',
    period_start: '2026-02-01',
    period_end: '2026-02-28',
  }),
  importRow({
    id: 'imp-3',
    status: 'committed',
    created_at: '2026-01-05T09:00:00Z',
    period_start: '2026-01-01',
    period_end: '2026-01-31',
  }),
  importRow({
    id: 'imp-4',
    account_id: 'acc-card',
    format: 'ofx',
    file_name: 'card-january.ofx',
    status: 'committed',
    created_at: '2026-01-03T09:00:00Z',
    period_start: '2026-01-01',
    period_end: '2026-01-31',
  }),
  importRow({
    id: 'imp-5',
    account_id: 'acc-eur',
    currency: 'EUR',
    format: 'camt',
    file_name: 'eur-q4.xml',
    status: 'archived',
    created_at: '2025-12-30T09:00:00Z',
    period_start: '2025-10-01',
    period_end: '2025-12-31',
  }),
]

/** Row counts the scan proved, keyed by import id. */
export const FIXTURE_IMPORT_COUNTS = new Map<string, number>([
  ['imp-1', 42],
  ['imp-2', 38],
  ['imp-3', 51],
  ['imp-4', 17],
  ['imp-5', 96],
])

/**
 * A HONESTLY truncated import list: `RECON_LIMITS.imports` rows, which is what
 * a real capped read returns. V1 declared `isTruncated` over five rendered
 * rows while the copy quoted the cap — two claims that could not both be true.
 * The fixture now satisfies the real contract instead of simulating it through
 * metadata.
 */
export const TRUNCATED_FIXTURE_IMPORTS: BankStatementImportRow[] = Array.from(
  { length: RECON_LIMITS.imports },
  (_, index) =>
    importRow({
      id: `imp-capped-${index + 1}`,
      status: index % 4 === 0 ? 'committed' : index % 3 === 0 ? 'reviewed' : 'staging',
      created_at: '2026-03-04T09:00:00Z',
    }),
)

/** Only the first two counts are provable once the count scan is itself capped. */
export const TRUNCATED_IMPORT_COUNTS = new Map<string, number>([
  ['imp-capped-1', 42],
  ['imp-capped-2', 38],
])

export const TRUNCATED_EXACT_FOR = new Set(['imp-capped-1', 'imp-capped-2'])

/** Every fixture account name the list resolves. */
export const FIXTURE_ACCOUNT_NAMES = new Map<string, string>([
  ['acc-checking', 'Fixture checking'],
  ['acc-card', 'Fixture card'],
  ['acc-eur', 'Fixture EUR account'],
])

/* --------------------------------------------------------- import fixtures */

/** ISO day + exact decimal string. The harness formats both with the real
 *  `formatIsoDate` / `formatMoney`, so the locale is genuinely exercised. */
export interface PreviewRowFixture {
  bookingDate: string
  description: string
  amount: string
}

const PREVIEW_ROWS: PreviewRowFixture[] = [
  { bookingDate: '2026-03-02', description: 'Fixture grocery store', amount: '-128.4000' },
  { bookingDate: '2026-03-03', description: 'Fixture salary', amount: '4200.0000' },
  { bookingDate: '2026-03-05', description: 'Fixture transport pass', amount: '-80.0000' },
  { bookingDate: '2026-03-07', description: 'Fixture pharmacy', amount: '-64.5000' },
  { bookingDate: '2026-03-09', description: 'Fixture coffee', amount: '-19.0000' },
  { bookingDate: '2026-03-11', description: 'Fixture refund', amount: '210.0000' },
]

const summary = (over: Partial<ParsedSummary> = {}): ParsedSummary => ({
  validLines: 42,
  invalidLines: 0,
  seenLines: 42,
  duplicates: 0,
  willImport: 42,
  truncatedByParser: false,
  ...over,
})

const FIXTURE_ERRORS = [
  { row: 12, message: 'unreadable date "31/02/2026"' },
  { row: 19, message: 'amount is not a number: "abc"' },
  { row: 26, message: 'missing description' },
]

export interface ImportFixture {
  step: ImportStep
  includeMapping: boolean
  summary: ParsedSummary
  rows: PreviewRowFixture[]
  shownRows: number
  errors: { row: number; message: string }[]
  fingerprintsTruncated: boolean
}

/* --------------------------------------------------------- detail fixtures */

/** The detail surface's import, as a real row — the harness derives the
 *  identity from it with the same code the container uses. */
const detailImport = (over: Record<string, unknown> = {}): BankStatementImportRow =>
  importRow({ id: 'imp-1', ...over })

/**
 * Real `bank_statement_lines` rows, so the preview can mount the REAL
 * `StatementLineItem` — the same component production renders — rather than a
 * lookalike built for screenshots.
 */
const line = (over: Record<string, unknown> & { id: string }): BankStatementLineRow =>
  ({
    household_id: 'dev-preview-household-fixture',
    import_id: 'imp-1',
    account_id: 'acc-checking',
    external_id: null,
    booking_date: '2026-03-02',
    value_date: null,
    description: 'Fixture grocery store',
    merchant: 'Fixture Market',
    reference: null,
    raw_amount: '-128.4000',
    balance_delta: '-128.4000',
    currency: 'RON',
    balance_after: null,
    fingerprint: `fp-${over.id}`,
    status: 'unmatched',
    ignored_reason: null,
    is_archived: false,
    created_at: '2026-03-04T09:00:00Z',
    ...over,
  }) as unknown as BankStatementLineRow

export const FIXTURE_DETAIL_LINES: BankStatementLineRow[] = [
  line({ id: 'line-1' }),
  line({
    id: 'line-2',
    status: 'suggested',
    description: 'Fixture salary',
    merchant: null,
    balance_delta: '4200.0000',
    raw_amount: '4200.0000',
    booking_date: '2026-03-03',
  }),
  line({
    id: 'line-3',
    status: 'matched',
    description: 'Fixture transport pass',
    balance_delta: '-80.0000',
    raw_amount: '-80.0000',
    booking_date: '2026-03-05',
  }),
  line({
    id: 'line-4',
    status: 'created',
    description: 'Fixture pharmacy',
    balance_delta: '-64.5000',
    raw_amount: '-64.5000',
    booking_date: '2026-03-07',
  }),
  line({
    id: 'line-5',
    status: 'ignored',
    description: 'Fixture bank fee',
    merchant: null,
    balance_delta: '-3.0000',
    raw_amount: '-3.0000',
    booking_date: '2026-03-08',
    ignored_reason: 'Already recorded manually',
  }),
  line({
    id: 'line-6',
    description: 'Fixture coffee',
    balance_delta: '-19.0000',
    raw_amount: '-19.0000',
    booking_date: '2026-03-09',
  }),
]

/** Enough rows, with long text, to prove scrolling and wrapping on a phone. */
export const LONG_DETAIL_LINES: BankStatementLineRow[] = Array.from({ length: 28 }, (_, index) =>
  line({
    id: `long-line-${index + 1}`,
    description: `Fixture recurring charge ${index + 1} with a deliberately long description to prove wrapping`,
    balance_delta: `-${(index + 1) * 7}.0000`,
    raw_amount: `-${(index + 1) * 7}.0000`,
    status: index % 5 === 0 ? 'matched' : index % 7 === 0 ? 'ignored' : 'unmatched',
  }),
)

/**
 * A HONESTLY truncated statement: exactly `RECON_LIMITS.lines` rows, which is
 * what the real capped read returns.
 *
 * V1 flagged truncation over six rendered rows, so the page said "only the
 * first 500 rows were loaded" and "showing 6 of 6" at the same time. Rendering
 * the real number costs a heavy DOM and buys the only thing that matters: the
 * numbers on screen describe the rows on screen.
 */
export const TRUNCATED_DETAIL_LINES: BankStatementLineRow[] = Array.from(
  { length: RECON_LIMITS.lines },
  (_, index) =>
    line({
      id: `capped-line-${index + 1}`,
      description: `Fixture capped row ${index + 1}`,
      balance_delta: `-${((index % 40) + 1) * 3}.0000`,
      raw_amount: `-${((index % 40) + 1) * 3}.0000`,
      status: index % 6 === 0 ? 'matched' : index % 11 === 0 ? 'ignored' : 'unmatched',
    }),
)

/* ----------------------------------------------------------------- fixture */

export interface StatementFixture {
  surface: StatementSurface
  /** The real route this scenario previews, recorded in the capture report. */
  routeUnderTest: string
  list: {
    /** Raw import rows — the harness turns them into display rows with the
     *  REAL `buildStatementRows`, so the locale is genuinely exercised. */
    imports: BankStatementImportRow[]
    counts: Map<string, number>
    /** The imports whose count is provable; everything else renders "unknown". */
    exactFor: Set<string>
    isLoading: boolean
    isError: boolean
    importsTruncated: boolean
    countsTruncated: boolean
    hasAccounts: boolean
    showLimitDialog: boolean
  }
  importStep: ImportFixture
  detail: {
    /** Null only for the not-found / error scenarios. */
    import: BankStatementImportRow | null
    lines: BankStatementLineRow[]
    isLoading: boolean
    isError: boolean
    notFound: boolean
    linesTruncated: boolean
    candidatesTruncated: boolean
  }
}

const ALL_EXACT = new Set(FIXTURE_IMPORTS.map((entry) => entry.id))

const LIST_DEFAULTS = {
  imports: FIXTURE_IMPORTS,
  counts: FIXTURE_IMPORT_COUNTS,
  exactFor: ALL_EXACT,
  isLoading: false,
  isError: false,
  importsTruncated: false,
  countsTruncated: false,
  hasAccounts: true,
  showLimitDialog: false,
}

const IMPORT_DEFAULTS: ImportFixture = {
  step: 'file',
  includeMapping: true,
  summary: summary(),
  rows: PREVIEW_ROWS,
  shownRows: PREVIEW_ROWS.length,
  errors: [],
  fingerprintsTruncated: false,
}

const DETAIL_DEFAULTS = {
  import: detailImport(),
  lines: FIXTURE_DETAIL_LINES,
  isLoading: false,
  isError: false,
  notFound: false,
  linesTruncated: false,
  candidatesTruncated: false,
}

const ROUTE: Record<StatementSurface, string> = {
  list: '/app/money/statements',
  import: '/app/money/statements/import',
  detail: '/app/money/statements/:importId',
}

function fixture(
  surface: StatementSurface,
  over: {
    list?: Partial<StatementFixture['list']>
    importStep?: Partial<ImportFixture>
    detail?: Partial<StatementFixture['detail']>
  } = {},
): StatementFixture {
  return {
    surface,
    routeUnderTest: ROUTE[surface],
    list: { ...LIST_DEFAULTS, ...over.list },
    importStep: { ...IMPORT_DEFAULTS, ...over.importStep },
    detail: { ...DETAIL_DEFAULTS, ...over.detail },
  }
}

export function statementFixtureFor(scenario: StatementScenario): StatementFixture {
  switch (scenario) {
    case 'statements-empty':
      return fixture('list', { list: { imports: [], counts: new Map(), exactFor: new Set() } })
    case 'statements-loading':
      return fixture('list', {
        list: { imports: [], counts: new Map(), exactFor: new Set(), isLoading: true },
      })
    case 'statements-error':
      return fixture('list', {
        list: { imports: [], counts: new Map(), exactFor: new Set(), isError: true },
      })
    case 'statements-truncated':
      // Gate 9b-b.1 — a real capped read: `RECON_LIMITS.imports` rows, and only
      // the counts the (also capped) scan could prove.
      return fixture('list', {
        list: {
          imports: TRUNCATED_FIXTURE_IMPORTS,
          counts: TRUNCATED_IMPORT_COUNTS,
          exactFor: TRUNCATED_EXACT_FOR,
          importsTruncated: true,
          countsTruncated: true,
        },
      })
    case 'statements-limit':
      return fixture('list', { list: { showLimitDialog: true } })
    case 'statement-mobile-320':
      return fixture('list')

    case 'statement-import-file':
      return fixture('import', { importStep: { step: 'file' } })
    case 'statement-import-mapping':
      return fixture('import', { importStep: { step: 'map' } })
    case 'statement-import-preview':
      return fixture('import', { importStep: { step: 'preview' } })
    case 'statement-import-duplicates':
      return fixture('import', {
        importStep: {
          step: 'preview',
          summary: summary({ duplicates: 30, willImport: 12 }),
          rows: PREVIEW_ROWS.slice(0, 4),
          shownRows: 4,
        },
      })
    case 'statement-import-errors':
      return fixture('import', {
        importStep: {
          step: 'preview',
          summary: summary({
            validLines: 39,
            invalidLines: 3,
            seenLines: 42,
            duplicates: 2,
            willImport: 37,
          }),
          errors: FIXTURE_ERRORS,
        },
      })
    case 'statement-import-truncated':
      return fixture('import', {
        importStep: {
          step: 'preview',
          summary: summary({
            validLines: 50_000,
            seenLines: 50_000,
            willImport: 49_980,
            duplicates: 20,
            truncatedByParser: true,
          }),
          fingerprintsTruncated: true,
        },
      })

    case 'statement-detail-reviewed':
      return fixture('detail', { detail: { import: detailImport({ status: 'reviewed' }) } })
    case 'statement-detail-committed':
      return fixture('detail', {
        detail: {
          import: detailImport({ status: 'committed' }),
          lines: FIXTURE_DETAIL_LINES.map((entry) => ({ ...entry, status: 'matched' })),
        },
      })
    case 'statement-detail-truncated':
      // The real cap: `RECON_LIMITS.lines` rows rendered, so every figure on
      // screen describes the rows on screen.
      return fixture('detail', {
        detail: { lines: TRUNCATED_DETAIL_LINES, linesTruncated: true, candidatesTruncated: true },
      })
    case 'statement-detail-empty':
      return fixture('detail', { detail: { lines: [] } })
    case 'statement-detail-error':
      return fixture('detail', { detail: { import: null, lines: [], isError: true } })
    case 'statement-long-content':
      return fixture('detail', { detail: { lines: LONG_DETAIL_LINES } })

    case 'statement-detail-staging':
    case 'statements-complete':
    default:
      return scenario === 'statement-detail-staging' ? fixture('detail') : fixture('list')
  }
}
