/**
 * Premium 1.0 Gate 9b-e-i — the RPC money wire contract, across the REAL
 * PostgREST boundary.
 *
 * This is the test class whose absence let finding F-9b-e-h-1 ship. The suite
 * had 3 531 unit tests, 3 142 Playwright tests and 735 pgTAP assertions, and
 * not one of them crossed this boundary:
 *
 *   * unit tests mock the RPC and hand it string fixtures,
 *   * Playwright drives the dev harness, which serves static fixtures,
 *   * pgTAP calls the function in SQL, where `numeric` is still `numeric`.
 *
 * The defect lived exactly in the gap: PostgREST serialises a `numeric` as an
 * unquoted JSON number, so `JSON.parse` produced an IEEE-754 double before any
 * application code ran. Only a real HTTP round trip through the real client can
 * see that, so this test performs one.
 *
 * It runs against the pinned LOCAL stack only. There is no linked project, no
 * secret, and no remote host: the URL is asserted to be loopback before a
 * single request is made.
 *
 * Usage:  node supabase/tests/rpcWireContract.mjs
 * Requires: `supabase start` and `supabase db reset` to have run.
 */
import { createClient } from '@supabase/supabase-js'
import { createHmac } from 'node:crypto'

const API_URL = process.env.SUPABASE_LOCAL_URL ?? 'http://127.0.0.1:54321'
const DB_HOST = new URL(API_URL).hostname

/**
 * The anti-remote guard, first and unconditional. A misconfigured environment
 * variable must not turn a local contract test into a request against someone's
 * real database.
 */
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])
if (!LOOPBACK.has(DB_HOST)) {
  console.error(`REFUSED: ${API_URL} is not loopback. This test never contacts a remote project.`)
  process.exit(2)
}

/** The published local demo keys. These are not secrets: the CLI prints them. */
const ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9' +
  '.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9' +
  '.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'
const LOCAL_JWT_SECRET = 'super-secret-jwt-token-with-at-least-32-characters-long'

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')

/** A real `authenticated` JWT for one user — the role the app actually uses. */
function tokenFor(sub) {
  const header = b64({ alg: 'HS256', typ: 'JWT' })
  const payload = b64({
    sub,
    role: 'authenticated',
    iss: 'supabase-demo',
    exp: Math.floor(Date.now() / 1000) + 3600,
  })
  const sig = createHmac('sha256', LOCAL_JWT_SECRET).update(`${header}.${payload}`).digest('base64url')
  return `${header}.${payload}.${sig}`
}

const clientFor = (jwt) =>
  createClient(API_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: jwt ? { Authorization: `Bearer ${jwt}` } : {} },
  })

// ---------------------------------------------------------------------------
// Assertions
// ---------------------------------------------------------------------------
let passed = 0
const failures = []

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`)
  }
}

/**
 * The canonical money contract, restated here rather than imported.
 *
 * This mirrors `isMoneyString` in `transactionsPageService.ts` deliberately: if
 * that validator is ever loosened to accept a number, this test must keep
 * failing rather than quietly loosen with it.
 */
const DECIMAL = /^-?\d+(\.\d+)?$/
const isExactMoney = (v) => typeof v === 'string' && DECIMAL.test(v)

function checkMoneyField(label, value, { nullable = false } = {}) {
  if (value === null) {
    check(`${label}: null stays null`, nullable, 'a non-nullable money field was null')
    return
  }
  check(`${label}: typeof === "string"`, typeof value === 'string', `got ${typeof value} (${JSON.stringify(value)})`)
  check(`${label}: is an exact decimal`, isExactMoney(value), `got ${JSON.stringify(value)}`)
  check(`${label}: is NOT a JS number`, typeof value !== 'number', 'PostgREST serialised numeric as a JSON number')
}

// ---------------------------------------------------------------------------
// Fixture — created through the database, read through PostgREST.
// ---------------------------------------------------------------------------
const USER_A = '00000000-0000-0000-0000-00000000e0a1'
const USER_B = '00000000-0000-0000-0000-00000000e0b1'

/**
 * SQL goes in over STDIN, never as a `-c` argument.
 *
 * Passing multi-line SQL as an argument means quoting it, and a quoted newline
 * arrives at psql as the two characters `\` and `n`, which psql reads as an
 * unknown backslash command rather than as whitespace. Stdin has no such
 * ambiguity and needs no escaping at all.
 */
async function sql(statement) {
  const { execSync } = await import('node:child_process')
  return execSync(
    'docker exec -i supabase_db_moneiro-next psql -U postgres -d postgres -X -q -t -A -v ON_ERROR_STOP=1',
    { encoding: 'utf8', input: statement },
  ).trim()
}

/**
 * Remove anything a previous run left behind.
 *
 * Without this the test is not re-runnable: the second run tries to create the
 * fixture accounts again and is refused by the free plan's three-account
 * entitlement — a real product rule, correctly enforced, that has nothing to do
 * with what is under test. Deterministic re-runs are a requirement, so each run
 * starts from a clean slate rather than from whatever the last one left.
 */
async function teardown() {
  await sql(`
    set role postgres;
    delete from public.transactions
      where household_id in (select id from public.households where created_by in ('${USER_A}','${USER_B}'));
    delete from public.accounts
      where household_id in (select id from public.households where created_by in ('${USER_A}','${USER_B}'));
    delete from public.household_members
      where household_id in (select id from public.households where created_by in ('${USER_A}','${USER_B}'));
    delete from public.categories
      where household_id in (select id from public.households where created_by in ('${USER_A}','${USER_B}'));
    delete from public.households where created_by in ('${USER_A}','${USER_B}');
    delete from public.profiles where id in ('${USER_A}','${USER_B}');
    delete from auth.users where id in ('${USER_A}','${USER_B}');
  `)
}

async function seed() {
  await teardown()
  await sql(`
    insert into auth.users (id, email) values
      ('${USER_A}','wire-a@example.test'), ('${USER_B}','wire-b@example.test')
    on conflict do nothing;
    insert into public.profiles (id, country_code, fiscal_residence_country_code, locale, base_currency, timezone, onboarding_completed)
    values ('${USER_A}','RO','RO','ro-RO','RON','Europe/Bucharest', true),
           ('${USER_B}','RO','RO','ro-RO','RON','Europe/Bucharest', true)
    on conflict do nothing;
  `)
  for (const user of [USER_A, USER_B]) {
    await sql(`
      set role authenticated;
      select set_config('request.jwt.claims','{"sub":"${user}","role":"authenticated"}', false);
      select public.ensure_personal_setup();
    `)
  }

  const hhA = await sql(`select id from public.households where created_by='${USER_A}'`)
  const hhB = await sql(`select id from public.households where created_by='${USER_B}'`)

  const accA = await sql(`
    set role postgres;
    insert into public.accounts (household_id, name, type, currency, initial_balance)
    values ('${hhA}','Wire RON','checking','RON',0) returning id;`)
  const accSave = await sql(`
    set role postgres;
    insert into public.accounts (household_id, name, type, currency, initial_balance)
    values ('${hhA}','Wire Save','savings','RON',0) returning id;`)
  const accEur = await sql(`
    set role postgres;
    insert into public.accounts (household_id, name, type, currency, initial_balance)
    values ('${hhA}','Wire EUR','checking','EUR',0) returning id;`)
  const accB = await sql(`
    set role postgres;
    insert into public.accounts (household_id, name, type, currency, initial_balance)
    values ('${hhB}','B RON','checking','RON',0) returning id;`)

  // The value range that matters: a plain amount, the smallest representable
  // one, the largest, a negative (adjustment), and a null base_amount.
  //
  // Two fixture premises had to be corrected against the real schema rather
  // than asserted from intuition:
  //
  //   * there is no zero-amount row, because `transactions_amount_nonzero`
  //     forbids one — a zero fixture would test a state the product cannot
  //     reach;
  //   * a null `base_amount` cannot be produced by writing null, because the
  //     `transactions_set_rates` trigger fills it whenever the transaction
  //     currency matches the household base currency. The genuine null case is
  //     a FOREIGN-currency row with no FX rate available, which is what the
  //     EUR expense below creates.
  await sql(`
    set role postgres;
    insert into public.transactions
      (household_id, type, status, source, account_id, amount, currency, base_amount, base_currency, occurred_at, merchant)
    values
      ('${hhA}','expense','cleared','manual','${accA}', 12.3400,'RON', 12.3400,'RON', date '2026-08-01','Wire plain'),
      ('${hhA}','expense','cleared','manual','${accA}', 0.0001,'RON', 0.0001,'RON', date '2026-08-02','Wire tiny'),
      ('${hhA}','expense','cleared','manual','${accA}', 99999999.9999,'RON', 99999999.9999,'RON', date '2026-08-03','Wire huge'),
      ('${hhA}','adjustment','cleared','manual','${accA}', -45.6700,'RON', -45.6700,'RON', date '2026-08-04','Wire negative'),
      ('${hhA}','expense','cleared','manual','${accA}', 33.3300,'RON', 33.3300,'RON', date '2026-08-05','Wire extra');
    -- Foreign currency, no FX rate: the one shape that really yields a null
    -- base_amount, so "null stays null" is tested against a reachable state.
    insert into public.transactions
      (household_id, type, status, source, account_id, amount, currency, base_currency, occurred_at, merchant)
    values ('${hhA}','expense','cleared','manual','${accEur}', 45.6700,'EUR','RON', date '2026-08-09','Wire eur no rate');
    insert into public.transactions
      (household_id, type, status, source, account_id, currency, amount, to_account_id, to_currency, to_amount, base_amount, base_currency, occurred_at, merchant)
    values
      ('${hhA}','transfer','cleared','manual','${accA}','RON', 500.0000,'${accSave}','RON', 500.0000, 500.0000,'RON', date '2026-08-06','Wire transfer'),
      ('${hhA}','transfer','cleared','manual','${accA}','RON', 1000.0000,'${accEur}','EUR', 200.0000, 1000.0000,'RON', date '2026-08-07','Wire fx transfer');
    insert into public.transactions
      (household_id, type, status, source, account_id, amount, currency, base_amount, base_currency, occurred_at, merchant)
    values ('${hhB}','expense','cleared','manual','${accB}', 77.7700,'RON', 77.7700,'RON', date '2026-08-01','B only');
  `)

  return { hhA, hhB, accA, accB }
}

// ---------------------------------------------------------------------------
async function main() {
  const { hhA, hhB, accA, accB } = await seed()
  const a = clientFor(tokenFor(USER_A))
  const anon = clientFor(null)

  // ---- list_transactions_page ---------------------------------------------
  {
    const { data, error } = await a.rpc('list_transactions_page', { p_household_id: hhA, p_limit: 100 })
    check('list_transactions_page: succeeds', !error, error?.message)
    check('list_transactions_page: returns rows', Array.isArray(data) && data.length > 0)
    for (const row of data ?? []) {
      checkMoneyField(`list_transactions_page[${row.merchant}].amount`, row.amount)
      checkMoneyField(`list_transactions_page[${row.merchant}].base_amount`, row.base_amount, { nullable: true })
      checkMoneyField(`list_transactions_page[${row.merchant}].to_amount`, row.to_amount, { nullable: true })
      check(`list_transactions_page[${row.merchant}].created_at is a string`, typeof row.created_at === 'string')
    }

    const byMerchant = Object.fromEntries((data ?? []).map((r) => [r.merchant, r]))
    check('exact value preserved: 12.3400', byMerchant['Wire plain']?.amount === '12.3400',
      `got ${JSON.stringify(byMerchant['Wire plain']?.amount)}`)
    check('exact value preserved: 0.0001', byMerchant['Wire tiny']?.amount === '0.0001',
      `got ${JSON.stringify(byMerchant['Wire tiny']?.amount)}`)
    check('exact value preserved: 99999999.9999', byMerchant['Wire huge']?.amount === '99999999.9999',
      `got ${JSON.stringify(byMerchant['Wire huge']?.amount)}`)
    check('negative preserved: -45.6700', byMerchant['Wire negative']?.amount === '-45.6700',
      `got ${JSON.stringify(byMerchant['Wire negative']?.amount)}`)
    check('null base_amount stays null', byMerchant['Wire eur no rate']?.base_amount === null,
      `got ${JSON.stringify(byMerchant['Wire eur no rate']?.base_amount)}`)
    check('a row with a null base_amount still has an exact amount',
      byMerchant['Wire eur no rate']?.amount === '45.6700',
      `got ${JSON.stringify(byMerchant['Wire eur no rate']?.amount)}`)
    check('transfer to_amount is exact', byMerchant['Wire fx transfer']?.to_amount === '200.0000',
      `got ${JSON.stringify(byMerchant['Wire fx transfer']?.to_amount)}`)
    check('a transfer appears exactly once',
      (data ?? []).filter((r) => r.merchant === 'Wire transfer').length === 1)

    const ids = (data ?? []).map((r) => r.id)
    check('no duplicate ids', new Set(ids).size === ids.length)
    check('no row from another household',
      !(data ?? []).some((r) => r.merchant === 'B only'))
  }

  // ---- search and filters still behave ------------------------------------
  {
    const { data } = await a.rpc('list_transactions_page', { p_household_id: hhA, p_limit: 100, p_search: 'wire transfer' })
    check('search returns only matches', (data ?? []).every((r) => /transfer/i.test(r.merchant ?? '')))
    check('search still returns exact money', (data ?? []).every((r) => isExactMoney(r.amount)))

    const blank = await a.rpc('list_transactions_page', { p_household_id: hhA, p_limit: 100, p_search: '   ' })
    check('whitespace search is not a search', (blank.data ?? []).length > 1)

    const typed = await a.rpc('list_transactions_page', { p_household_id: hhA, p_limit: 100, p_type: 'adjustment' })
    check('type filter still applies', (typed.data ?? []).every((r) => r.type === 'adjustment'))
    check('filtered rows still carry exact money', (typed.data ?? []).every((r) => isExactMoney(r.amount)))
  }

  // ---- pagination across a cursor ------------------------------------------
  {
    const first = await a.rpc('list_transactions_page', { p_household_id: hhA, p_limit: 2 })
    const page1 = (first.data ?? []).slice(0, 2)
    check('page 1 returns limit + 1 sentinel', (first.data ?? []).length === 3)
    const last = page1[page1.length - 1]
    const second = await a.rpc('list_transactions_page', {
      p_household_id: hhA, p_limit: 2,
      p_cursor_occurred_at: last.occurred_at, p_cursor_created_at: last.created_at, p_cursor_id: last.id,
    })
    const page2 = (second.data ?? []).slice(0, 2)
    const overlap = page1.filter((r) => page2.some((s) => s.id === r.id))
    check('pages do not intersect', overlap.length === 0)
    check('page 2 money is exact', page2.every((r) => isExactMoney(r.amount)))

    const partial = await a.rpc('list_transactions_page', {
      p_household_id: hhA, p_limit: 2, p_cursor_occurred_at: last.occurred_at,
    })
    check('a partial cursor is refused', Boolean(partial.error), 'expected an error')
  }

  // ---- get_transactions_by_ids --------------------------------------------
  {
    const all = await a.rpc('list_transactions_page', { p_household_id: hhA, p_limit: 100 })
    const wanted = (all.data ?? []).slice(0, 3).map((r) => r.id)
    const { data, error } = await a.rpc('get_transactions_by_ids', { p_household_id: hhA, p_transaction_ids: wanted })
    check('get_transactions_by_ids: succeeds', !error, error?.message)
    check('get_transactions_by_ids: returns the asked-for ids', (data ?? []).length === wanted.length)
    for (const row of data ?? []) {
      checkMoneyField(`get_transactions_by_ids[${row.merchant}].amount`, row.amount)
      checkMoneyField(`get_transactions_by_ids[${row.merchant}].base_amount`, row.base_amount, { nullable: true })
      checkMoneyField(`get_transactions_by_ids[${row.merchant}].to_amount`, row.to_amount, { nullable: true })
    }
  }

  // ---- list_account_ledger_page -------------------------------------------
  {
    const { data, error } = await a.rpc('list_account_ledger_page', {
      p_household_id: hhA, p_account_id: accA, p_limit: 100,
    })
    check('list_account_ledger_page: succeeds', !error, error?.message)
    check('list_account_ledger_page: returns rows', (data ?? []).length > 0)
    for (const row of data ?? []) {
      checkMoneyField(`list_account_ledger_page[${row.merchant}].amount`, row.amount)
      checkMoneyField(`list_account_ledger_page[${row.merchant}].base_amount`, row.base_amount, { nullable: true })
      checkMoneyField(`list_account_ledger_page[${row.merchant}].to_amount`, row.to_amount, { nullable: true })
    }
    const ledgerIds = (data ?? []).map((r) => r.id)
    check('ledger has no duplicate ids', new Set(ledgerIds).size === ledgerIds.length)
  }

  // ---- summarize_essential_spend, the pre-existing correct precedent ------
  {
    const { data, error } = await a.rpc('summarize_essential_spend', {
      p_household_id: hhA, p_since: '2026-01-01', p_until: '2026-12-31',
    })
    check('summarize_essential_spend: succeeds', !error, error?.message)
    checkMoneyField('summarize_essential_spend.cleared_total', data?.[0]?.cleared_total)
    checkMoneyField('summarize_essential_spend.pending_total', data?.[0]?.pending_total)
  }

  // ---- authorization -------------------------------------------------------
  {
    const crossHousehold = await a.rpc('list_transactions_page', { p_household_id: hhB, p_limit: 10 })
    check('a member cannot read another household', Boolean(crossHousehold.error), 'expected a refusal')

    const crossLedger = await a.rpc('list_account_ledger_page', {
      p_household_id: hhA, p_account_id: accB, p_limit: 10,
    })
    check('an account of another household is refused', Boolean(crossLedger.error), 'expected a refusal')

    const anonPage = await anon.rpc('list_transactions_page', { p_household_id: hhA, p_limit: 10 })
    check('anon is refused', Boolean(anonPage.error), 'expected a refusal')
    const anonLedger = await anon.rpc('list_account_ledger_page', { p_household_id: hhA, p_account_id: accA, p_limit: 10 })
    check('anon is refused on the ledger', Boolean(anonLedger.error), 'expected a refusal')
    const anonIds = await anon.rpc('get_transactions_by_ids', { p_household_id: hhA, p_transaction_ids: [] })
    check('anon is refused on the id lookup', Boolean(anonIds.error), 'expected a refusal')
  }

  // ---- report --------------------------------------------------------------
  console.log(`\n[rpc-wire] ${passed} assertions passed`)
  if (failures.length > 0) {
    console.error(`[rpc-wire] ${failures.length} FAILED:`)
    for (const f of failures) console.error(`  - ${f}`)
    process.exit(1)
  }
  console.log('[rpc-wire] PASS — every money field crossed PostgREST as an exact decimal string')
}

main().catch((err) => {
  console.error('[rpc-wire] FATAL:', err)
  process.exit(1)
})
