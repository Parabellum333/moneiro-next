/**
 * Premium 1.0 Gate 9b-e-i — lossless, reproducible generation of
 * `src/lib/supabase/database.types.ts`. Closes finding F-9b-e-4.
 *
 * THE PROBLEM THIS SOLVES
 *
 * `database.types.ts` carried a header saying it came from
 * `supabase gen types --linked` — the REMOTE project — and an in-file note
 * (Etapa 6A.3b) recording that `--local` had been tried and reverted because it
 * "drops every `| null` union from RPC Args/Returns shapes". The file was
 * therefore hand-maintained, drifted 18 RPCs behind the migrations, and carried
 * an inconsistent money override on one table.
 *
 * Re-investigated here, the earlier author was right about the symptom and the
 * limitation is real, but it is narrow and precisely characterisable — so it
 * can be corrected by machine instead of by hand:
 *
 *   1. ARGUMENTS. A parameter with a SQL default is rendered `p_x?: T`, meaning
 *      "may be omitted". The application does not omit them; it passes explicit
 *      `null` (`p_account_id: filters.accountId`, which is `string | null`).
 *      PostgreSQL accepts NULL for any parameter, so `T | null` is the honest
 *      type, and without it every optional RPC argument is a compile error at a
 *      call site that is actually correct.
 *
 *   2. RESULT COLUMNS. A `RETURNS TABLE` column has no nullability metadata in
 *      the catalog, so the generator types every one as non-null. For the
 *      transaction RPCs that is demonstrably wrong — `base_amount`,
 *      `to_amount`, `merchant` and others really are null in real rows — and a
 *      type claiming otherwise is worse than no type at all.
 *
 *   3. POSTGREST VERSION. The pinned CLI omits `__InternalSupabase`, which the
 *      installed `postgrest-js` reads to enable PostgREST 13+/14+ typing.
 *
 *   4. CONVENIENCE ALIASES. The app imports `ProfileRow`, `TransactionRow` and
 *      forty others from this module. They are pure projections
 *      (`Tbl['profiles']['Row']`), not overrides, so they are appended from
 *      `scripts/db/typeAliases.ts.txt` — and every table and view they name is
 *      checked against the generated output first, so an alias for a dropped
 *      table fails generation instead of failing the build later.
 *
 * DESIGN RULES
 *
 * Every correction is either DERIVED FROM THE LIVE CATALOG or declared in a
 * small table with a written reason, and every one asserts its target exists
 * exactly as expected. A correction that no longer matches is a hard failure,
 * never a silent no-op: that is what keeps this from decaying into the
 * hand-maintenance it replaces.
 *
 * It never contacts a remote project. `--linked` is refused outright.
 *
 *   node scripts/db/generateTypes.mjs           # write the file
 *   node scripts/db/generateTypes.mjs --check   # verify it is up to date
 */
import { execSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const TARGET = 'src/lib/supabase/database.types.ts'
const ALIASES = 'scripts/db/typeAliases.ts.txt'
const CHECK_ONLY = process.argv.includes('--check')

/** The one PostgREST major the local stack and the linked project both run. */
const POSTGREST_VERSION = '14.5'

const HEADER = `/**
 * Supabase Data API types.
 *
 * GENERATED — do not edit by hand. Regenerate with:
 *   node scripts/db/generateTypes.mjs
 *
 * The generator runs against the LOCAL stack replayed from
 * \`supabase/migrations\`, never against a linked remote project, so these types
 * describe the schema this repository actually defines.
 *
 * Three corrections are applied on top of the raw generator output, each
 * derived from the live catalog and each asserted to match before it is
 * applied. See \`scripts/db/generateTypes.mjs\` for the reasoning, and
 * \`scripts/db/generateTypes.test.ts\` for the tests that pin it.
 */
`

// ---------------------------------------------------------------------------
// Catalog access — the source of truth for every derived correction.
// ---------------------------------------------------------------------------
function psql(sql) {
  return execSync(
    'docker exec -i supabase_db_moneiro-next psql -U postgres -d postgres -X -q -t -A -F "|" -v ON_ERROR_STOP=1',
    { encoding: 'utf8', input: sql },
  ).trim()
}

/** `{ column: isNullable }` for one table, straight from the catalog. */
function tableNullability(table) {
  const rows = psql(`
    select column_name, is_nullable
    from information_schema.columns
    where table_schema='public' and table_name='${table}'
    order by column_name;
  `)
  const map = new Map()
  for (const line of rows.split('\n').filter(Boolean)) {
    const [column, nullable] = line.split('|')
    map.set(column, nullable === 'YES')
  }
  if (map.size === 0) throw new Error(`catalog returned no columns for public.${table}`)
  return map
}

/**
 * Functions whose RETURNS TABLE is a projection of one table's columns.
 *
 * Declared rather than guessed, and then VERIFIED: every result column must
 * exist in the named table, or generation fails. That check is what makes this
 * an inference from the schema instead of an assumption about it.
 */
const ROW_SHAPED_FUNCTIONS = [
  { fn: 'list_transactions_page', table: 'transactions' },
  { fn: 'get_transactions_by_ids', table: 'transactions' },
  { fn: 'list_account_ledger_page', table: 'transactions' },
  { fn: 'list_debt_payments_page', table: 'debt_payments' },
]

/**
 * Result columns the catalog cannot decide, with the reason each is nullable.
 *
 * Kept deliberately tiny. Anything that can be derived is derived above; this
 * is only for `RETURNS TABLE` shapes that are computed rather than projected.
 */
/**
 * Arguments with NO SQL default that the application nonetheless passes as
 * null.
 *
 * A parameter with a default is rendered `p_x?: T` and handled by
 * `widenOptionalArgs`. A parameter WITHOUT one is rendered `p_x: T`, required
 * and non-null — but PostgreSQL accepts NULL for any argument, and these are
 * the receipt fields a user genuinely may leave blank (no tax line, no tip, no
 * FX provenance). Every entry is asserted to exist below, so a renamed
 * parameter fails generation instead of silently losing its null.
 *
 * Deliberately not blanket-applied: `p_household_id` must never be null, and a
 * type saying otherwise would hide a real caller bug.
 */
const ARG_OVERRIDES = [
  {
    fn: 'record_receipt_expense',
    args: [
      'p_category_id', 'p_note', 'p_merchant', 'p_description', 'p_subtotal',
      'p_tax', 'p_discount', 'p_tip', 'p_receipt_rate', 'p_receipt_rate_origin',
      'p_receipt_fx_rate_id', 'p_receipt_rate_date', 'p_receipt_provider',
      'p_base_rate', 'p_base_rate_origin', 'p_base_fx_rate_id',
      'p_base_rate_date', 'p_base_provider', 'p_ocr_locale',
    ],
  },
  {
    fn: 'update_receipt_expense',
    args: [
      'p_category_id', 'p_note', 'p_merchant', 'p_description', 'p_subtotal',
      'p_tax', 'p_discount', 'p_tip',
    ],
  },
]

const RESULT_OVERRIDES = [
  {
    fn: 'get_household_entitlements',
    // No subscription -> status/effective_until null; Pro -> every limit null.
    // Mirrors returns table (...) in 20260730094607_billing_entitlement_enforcement.sql.
    columns: [
      'status', 'effective_until', 'accounts_limit', 'budgets_limit',
      'recurring_rules_limit', 'goals_limit', 'statement_imports_limit',
      'receipt_ocr_limit',
    ],
  },
  {
    fn: 'summarize_debt_payments',
    // `source_currency` is null WHENEVER the history is not single-currency:
    // with no payments at all, and with payments from two different currencies,
    // where naming one would be a lie. `debt_currency` is null only for a debt
    // with no payments. The totals are never null — they coalesce to '0.0000'.
    // Mirrors returns table (...) in
    // 20260821154425_debt_payments_keyset_pagination.sql.
    columns: ['source_currency', 'debt_currency'],
  },
]

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------
/** The one generation command. `--local` only; `--linked` is not reachable. */
const GEN_COMMAND = 'npx supabase gen types typescript --local --schema public'

function generateRaw() {
  if (GEN_COMMAND.includes('--linked')) {
    throw new Error('refused: --linked would contact a remote project')
  }
  return execSync(GEN_COMMAND, {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  })
}

/** Fail loudly rather than silently produce a half-corrected file. */
function must(condition, message) {
  if (!condition) throw new Error(`generateTypes: ${message}`)
}

function injectPostgrestVersion(src) {
  // Specifically the FIELD, not any mention: the generator's own boilerplate
  // already contains `Omit<Database, "__InternalSupabase">`, which is in fact
  // evidence that it expects this field to exist even though it never emits it.
  must(!src.includes('__InternalSupabase: {'),
    'the generator now emits the __InternalSupabase field — remove this correction rather than double it')
  const anchor = 'export type Database = {\n'
  must(src.split(anchor).length === 2, `expected exactly one ${anchor.trim()}`)
  return src.replace(
    anchor,
    anchor +
      '  // Lets createClient infer the right options instead of requiring\n' +
      '  // createClient<Database, { PostgrestVersion: \'XX\' }>(URL, KEY).\n' +
      '  // The pinned CLI does not emit this; postgrest-js reads it to enable\n' +
      '  // PostgREST 13+/14+ typing such as maxAffected.\n' +
      '  __InternalSupabase: {\n' +
      `    PostgrestVersion: "${POSTGREST_VERSION}"\n` +
      '  }\n',
  )
}

/** The `Functions: { ... }` block, so no Table row shape is ever touched. */
function functionsBlockRange(src) {
    const start = src.indexOf('    Functions: {')
  must(start !== -1, 'no Functions block found')
  const end = src.indexOf('\n    Enums: {', start)
  must(end !== -1, 'no Enums block found after Functions')
  return [start, end]
}

/**
 * Optional RPC arguments may also be passed as an explicit null.
 *
 * Applied only inside the Functions block and only to `p_*?: T` lines that do
 * not already mention null, so it is idempotent by construction.
 */
function widenOptionalArgs(src) {
  const [start, end] = functionsBlockRange(src)
  const head = src.slice(0, start)
  const block = src.slice(start, end)
  const tail = src.slice(end)

  let count = 0
  const widened = block.replace(
    /^(\s+)(p_\w+)\?: ([A-Za-z_][\w.[\]]*)$/gm,
    (line, indent, name, type) => {
      if (type.includes('null')) return line
      count += 1
      return `${indent}${name}?: ${type} | null`
    },
  )
  must(count > 0, 'no optional RPC arguments found — the generator output shape changed')
  return { src: head + widened + tail, count }
}

/** Mark one required argument nullable inside one function's Args block. */
function widenRequiredArg(src, fn, arg) {
  const fnAnchor = `      ${fn}: {`
  const at = src.indexOf(fnAnchor)
  must(at !== -1, `function ${fn} is missing from the generated types`)
  const blockEnd = src.indexOf('\n      }', at)
  must(blockEnd !== -1, `could not find the end of ${fn}`)

  const block = src.slice(at, blockEnd)
  const argsAt = block.indexOf('Args: {')
  must(argsAt !== -1, `${fn} has no Args object to correct`)
  const argsEnd = block.indexOf('}', argsAt)
  const args = block.slice(argsAt, argsEnd)

  const pattern = new RegExp(`^(\\s+)${arg}(\\??): ([A-Za-z_][\\w.[\\]]*)$`, 'm')
  const found = args.match(pattern)
  must(found !== null, `${fn}.${arg} not found in the generated Args — it may have been renamed`)
  must(!found[3].includes('null'), `${fn}.${arg} is already nullable — remove this correction`)

  const corrected = args.replace(pattern, `$1${arg}$2: $3 | null`)
  return src.slice(0, at) + block.slice(0, argsAt) + corrected + block.slice(argsEnd) + src.slice(blockEnd)
}

function widenRequiredArgs(src) {
  let count = 0
  for (const { fn, args } of ARG_OVERRIDES) {
    for (const arg of args) {
      src = widenRequiredArg(src, fn, arg)
      count += 1
    }
  }
  must(count > 0, 'no required arguments were widened — the overrides are no longer matching')
  return { src, count }
}

/** Mark one result column nullable inside one function's Returns block. */
function widenResultColumn(src, fn, column) {
  const fnAnchor = `      ${fn}: {`
  const at = src.indexOf(fnAnchor)
  must(at !== -1, `function ${fn} is missing from the generated types`)
  const blockEnd = src.indexOf('\n      }', at)
  must(blockEnd !== -1, `could not find the end of ${fn}`)

  const block = src.slice(at, blockEnd)
  const returnsAt = block.indexOf('Returns: {')
  must(returnsAt !== -1, `${fn} has no Returns object to correct`)
  const returns = block.slice(returnsAt)

  const pattern = new RegExp(`^(\\s+)${column}: ([A-Za-z_][\\w.[\\]]*)$`, 'm')
  const found = returns.match(pattern)
  must(found !== null, `${fn}.${column} not found in the generated Returns — it may have been renamed`)
  must(!found[2].includes('null'), `${fn}.${column} is already nullable — remove this correction`)

  const corrected = returns.replace(pattern, `$1${column}: $2 | null`)
  return src.slice(0, at) + block.slice(0, returnsAt) + corrected + src.slice(blockEnd)
}

function widenResultColumns(src) {
  let count = 0

  for (const { fn, table } of ROW_SHAPED_FUNCTIONS) {
    const nullability = tableNullability(table)
    const fnAnchor = `      ${fn}: {`
    const at = src.indexOf(fnAnchor)
    must(at !== -1, `row-shaped function ${fn} is missing from the generated types`)
    const blockEnd = src.indexOf('\n      }', at)
    const returns = src.slice(at, blockEnd)
    const returnsAt = returns.indexOf('Returns: {')
    must(returnsAt !== -1, `${fn} has no Returns object`)

    const columns = [...returns.slice(returnsAt).matchAll(/^\s+(\w+): [A-Za-z_][\w.[\]]*$/gm)]
      .map((m) => m[1])
    must(columns.length > 0, `${fn} returned no parsable result columns`)

    // The projection claim, verified: every result column must be a real
    // column of the named table, or the mapping is wrong and must not be used.
    for (const column of columns) {
      must(nullability.has(column),
        `${fn} returns "${column}", which is not a column of public.${table} — the row-shape mapping is stale`)
    }

    for (const column of columns) {
      if (!nullability.get(column)) continue
      src = widenResultColumn(src, fn, column)
      count += 1
    }
  }

  for (const { fn, columns } of RESULT_OVERRIDES) {
    for (const column of columns) {
      src = widenResultColumn(src, fn, column)
      count += 1
    }
  }

  must(count > 0, 'no result columns were widened — the corrections are no longer matching')
  return { src, count }
}

/**
 * Append the project's own aliases, after checking every name they depend on.
 *
 * `Tbl['profiles']` is only valid while `profiles` is in the generated Tables
 * block. Verifying that here turns "a table was renamed" into one clear
 * generation error naming the alias, instead of dozens of import errors spread
 * across the app.
 */
function appendAliases(src) {
  const aliases = readFileSync(ALIASES, 'utf8').trimEnd()
  must(aliases.includes("type Tbl = Database['public']['Tables']"), `${ALIASES} lost its Tbl helper`)

  const tables = new Set(
    [...src.matchAll(/^      (\w+): \{$/gm)].map((m) => m[1]),
  )
  must(tables.size > 0, 'no table names could be parsed from the generated types')

  let checked = 0
  for (const [, kind, name] of aliases.matchAll(/\b(Tbl|Vw)\['(\w+)'\]/g)) {
    must(tables.has(name), `alias references ${kind}['${name}'], which the schema no longer has`)
    checked += 1
  }
  must(checked > 0, 'no alias references were parsed — the alias file shape changed')

  return { src: `${src.trimEnd()}\n\n${aliases}\n`, checked }
}

function build() {
  let src = generateRaw()
  must(src.includes('export type Database'), 'the generator produced no Database type')

  src = injectPostgrestVersion(src)
  const args = widenOptionalArgs(src)
  src = args.src
  const required = widenRequiredArgs(src)
  src = required.src
  const results = widenResultColumns(src)
  src = results.src
  const aliases = appendAliases(src)
  src = aliases.src

  return {
    text: HEADER + src,
    argsWidened: args.count,
    requiredArgsWidened: required.count,
    resultsWidened: results.count,
    aliasesChecked: aliases.checked,
  }
}

// ---------------------------------------------------------------------------
const first = build()

// Determinism is a property of the pipeline, so it is proved on every run
// rather than asserted in a comment.
const second = build()
must(first.text === second.text, 'two consecutive generations differed — the pipeline is not deterministic')

if (CHECK_ONLY) {
  const current = readFileSync(TARGET, 'utf8')
  if (current !== first.text) {
    console.error(`[gen-types] ${TARGET} is OUT OF DATE. Run: node scripts/db/generateTypes.mjs`)
    process.exit(1)
  }
  console.log(`[gen-types] ${TARGET} is up to date`)
} else {
  writeFileSync(TARGET, first.text, 'utf8')
  console.log(`[gen-types] wrote ${TARGET}`)
}
console.log(`[gen-types] optional args widened: ${first.argsWidened}`)
console.log(`[gen-types] required-but-nullable args widened: ${first.requiredArgsWidened}`)
console.log(`[gen-types] nullable result columns widened: ${first.resultsWidened}`)
console.log(`[gen-types] alias table references verified: ${first.aliasesChecked}`)
console.log('[gen-types] two consecutive generations were byte-identical')
