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
  console.error(
    `REFUSED: ${API_URL} is not loopback. This test never contacts a remote project.`,
  )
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
  const sig = createHmac('sha256', LOCAL_JWT_SECRET)
    .update(`${header}.${payload}`)
    .digest('base64url')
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
    check(
      `${label}: null stays null`,
      nullable,
      'a non-nullable money field was null',
    )
    return
  }
  check(
    `${label}: typeof === "string"`,
    typeof value === 'string',
    `got ${typeof value} (${JSON.stringify(value)})`,
  )
  check(
    `${label}: is an exact decimal`,
    isExactMoney(value),
    `got ${JSON.stringify(value)}`,
  )
  check(
    `${label}: is NOT a JS number`,
    typeof value !== 'number',
    'PostgREST serialised numeric as a JSON number',
  )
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
    delete from public.reconciliation_audit_events
      where household_id in (select id from public.households where created_by in ('${USER_A}','${USER_B}'));
    delete from public.statement_transaction_matches
      where household_id in (select id from public.households where created_by in ('${USER_A}','${USER_B}'));
    delete from public.bank_statement_lines
      where household_id in (select id from public.households where created_by in ('${USER_A}','${USER_B}'));
    delete from public.bank_statement_imports
      where household_id in (select id from public.households where created_by in ('${USER_A}','${USER_B}'));
    -- Payments first: each one points at the transactions it created.
    delete from public.debt_payments
      where household_id in (select id from public.households where created_by in ('${USER_A}','${USER_B}'));
    delete from public.savings_interest_events
      where household_id in (select id from public.households where created_by in ('${USER_A}','${USER_B}'));
    delete from public.goal_reserve_events
      where household_id in (select id from public.households where created_by in ('${USER_A}','${USER_B}'));
    delete from public.savings_rate_periods
      where household_id in (select id from public.households where created_by in ('${USER_A}','${USER_B}'));
    delete from public.debt_rate_periods
      where household_id in (select id from public.households where created_by in ('${USER_A}','${USER_B}'));
    delete from public.savings_goals
      where household_id in (select id from public.households where created_by in ('${USER_A}','${USER_B}'));
    delete from public.savings_details
      where household_id in (select id from public.households where created_by in ('${USER_A}','${USER_B}'));
    delete from public.debt_details
      where household_id in (select id from public.households where created_by in ('${USER_A}','${USER_B}'));
    delete from public.receipts
      where household_id in (select id from public.households where created_by in ('${USER_A}','${USER_B}'));
    delete from public.transactions
      where household_id in (select id from public.households where created_by in ('${USER_A}','${USER_B}'));
    delete from public.subscriptions
      where household_id in (select id from public.households where created_by in ('${USER_A}','${USER_B}'));
    delete from public.billing_customers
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

  const hhA = await sql(
    `select id from public.households where created_by='${USER_A}'`,
  )
  const hhB = await sql(
    `select id from public.households where created_by='${USER_B}'`,
  )

  // Household A needs five active accounts to cover the money RPCs plus both
  // debt shapes, which is past the free plan's limit. That limit is a real
  // product rule, correctly enforced, and is not what this suite is testing —
  // so the fixture buys Pro rather than working around the trigger.
  await sql(`
    set role postgres;
    insert into public.billing_customers (household_id, ls_customer_id)
    values ('${hhA}','wire-pro-a') on conflict do nothing;
    insert into public.subscriptions
      (household_id, ls_customer_id, ls_subscription_id, variant_id, status, provider_updated_at)
    values ('${hhA}','wire-pro-a','wire-pro-a-sub','variant-monthly','active', now())
    on conflict do nothing;`)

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
  const categoryA = await sql(`
    set role postgres;
    insert into public.categories (household_id, name, kind, is_default)
    values ('${hhA}','Wire lifecycle','expense',false) returning id;`)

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
    insert into public.transactions
      (household_id, type, status, source, account_id, category_id, amount,
       currency, base_amount, base_currency, occurred_at, merchant)
    values ('${hhA}','expense','pending','manual','${accA}','${categoryA}',
      7.8901,'RON',7.8901,'RON',date '2026-08-08','Wire report category');
  `)

  // -- Debts, for list_debt_payments_page ------------------------------------
  //
  // Written through `record_debt_payment`, not by direct insert: the payment
  // rows are guarded to the RPCs, and going through the real writer is also the
  // only way to get the transactions, the split and the identity rate the way
  // the product actually stores them.
  const accDebt = await sql(`
    set role postgres;
    insert into public.accounts (household_id, name, type, currency, initial_balance)
    values ('${hhA}','Wire Loan','loan','RON',-500000) returning id;`)
  const accDebtEur = await sql(`
    set role postgres;
    insert into public.accounts (household_id, name, type, currency, initial_balance)
    values ('${hhA}','Wire EurCard','card','EUR',-5000) returning id;`)
  const accDebtB = await sql(`
    set role postgres;
    insert into public.accounts (household_id, name, type, currency, initial_balance)
    values ('${hhB}','B Loan','loan','RON',-9000) returning id;`)
  await sql(`
    set role postgres;
    insert into public.debt_details (household_id, account_id, apr) values
      ('${hhA}','${accDebt}', 7.5),
      ('${hhA}','${accDebtEur}', 19.5),
      ('${hhB}','${accDebtB}', 11.0);`)

  // The same value range as the transactions above: a plain split with four
  // decimals in every part, the smallest representable amount, a large one, and
  // a cross-currency payment whose rate has EIGHT decimals rather than four.
  await sql(`
    set role authenticated;
    select set_config('request.jwt.claims','{"sub":"${USER_A}","role":"authenticated"}', false);
    select public.record_debt_payment('43000000-0000-0000-0000-000000000001','${accDebt}','${accA}',
      'extra', date '2026-08-01','1234.5678','1200.1234','30.4444','4.0000','1200.1234',null,false,'Wire debt exact');
    select public.record_debt_payment('43000000-0000-0000-0000-000000000002','${accDebt}','${accA}',
      'extra', date '2026-08-02','0.0001','0.0001','0','0','0.0001',null,false,'Wire debt tiny');
    select public.record_debt_payment('43000000-0000-0000-0000-000000000003','${accDebt}','${accA}',
      'extra', date '2026-08-03','9999.9999','9999.9999','0','0','9999.9999',null,false,'Wire debt huge');
    select public.record_debt_payment('43000000-0000-0000-0000-000000000004','${accDebtEur}','${accA}',
      'card_payment', date '2026-08-04','100','100','0','0','20.5000','0.20500000',false,'Wire debt fx');`)
  await sql(`
    set role authenticated;
    select set_config('request.jwt.claims','{"sub":"${USER_B}","role":"authenticated"}', false);
    select public.record_debt_payment('43000000-0000-0000-0000-0000000000b1','${accDebtB}','${accB}',
      'extra', date '2026-08-01','40','40','0','0','40',null,false,'B debt only');`)

  // -- Gate 21 Planning histories and whole-history interest totals ----------
  const debtDetail = await sql(
    `select id from public.debt_details where account_id='${accDebt}'`,
  )
  const savingsDetail = await sql(`
    set role postgres;
    insert into public.savings_details
      (household_id, account_id, apy, rate_type, rate_kind, interest_method)
    values ('${hhA}','${accSave}',4.25,'variable','APY','compound') returning id;`)
  const goal = await sql(`
    set role postgres;
    insert into public.savings_goals
      (household_id,title,goal_type,currency,target_amount,funding_mode)
    values ('${hhA}','Wire reserve','other','RON',1000,'virtual_reserve') returning id;`)

  await sql(`
    set role postgres;
    insert into public.debt_rate_periods
      (id,household_id,debt_detail_id,effective_from,annual_rate,source)
    values
      ('43000000-0000-0000-0000-000000001101','${hhA}','${debtDetail}','2026-01-01',4.125000,'manual'),
      ('43000000-0000-0000-0000-000000001102','${hhA}','${debtDetail}','2026-02-01',5.250000,'manual'),
      ('43000000-0000-0000-0000-000000001103','${hhA}','${debtDetail}','2026-03-01',6.375000,'manual');
    insert into public.savings_rate_periods
      (id,household_id,savings_detail_id,effective_from,annual_rate,source)
    values
      ('43000000-0000-0000-0000-000000001201','${hhA}','${savingsDetail}','2026-01-01',3.125000,'manual'),
      ('43000000-0000-0000-0000-000000001202','${hhA}','${savingsDetail}','2026-02-01',4.250000,'manual'),
      ('43000000-0000-0000-0000-000000001203','${hhA}','${savingsDetail}','2026-03-01',5.375000,'manual');
    select set_config('app.savings_ctx','on',false);
    insert into public.goal_reserve_events
      (id,household_id,goal_id,account_id,event_type,amount,currency,occurred_at,client_request_id,created_at)
    values
      ('43000000-0000-0000-0000-000000001301','${hhA}','${goal}','${accSave}','reserve',100.1250,'RON','2026-03-01','43000000-0000-0000-0000-000000001401','2026-03-01T10:00:00Z'),
      ('43000000-0000-0000-0000-000000001302','${hhA}','${goal}','${accSave}','release',20.2500,'RON','2026-03-02','43000000-0000-0000-0000-000000001402','2026-03-02T10:00:00Z'),
      ('43000000-0000-0000-0000-000000001303','${hhA}','${goal}','${accSave}','adjustment',0.0001,'RON','2026-03-03','43000000-0000-0000-0000-000000001403','2026-03-03T10:00:00Z');
    insert into public.transactions
      (id,household_id,type,status,source,account_id,amount,currency,base_amount,base_currency,occurred_at)
    values
      ('43000000-0000-0000-0000-000000001501','${hhA}','income','cleared','manual','${accSave}',12.3400,'RON',12.3400,'RON','2026-04-01'),
      ('43000000-0000-0000-0000-000000001502','${hhA}','income','cleared','manual','${accSave}',0.0001,'RON',0.0001,'RON','2026-04-02'),
      ('43000000-0000-0000-0000-000000001503','${hhA}','income','cleared','manual','${accSave}',99.9999,'RON',99.9999,'RON','2026-04-03');
    insert into public.savings_interest_events
      (id,household_id,savings_account_id,event_date,currency,gross_amount,withholding_amount,fee_amount,net_amount,income_transaction_id,client_request_id,created_at)
    values
      ('43000000-0000-0000-0000-000000001601','${hhA}','${accSave}','2026-04-01','RON',12.3400,1.2300,0.1100,11.0000,'43000000-0000-0000-0000-000000001501','43000000-0000-0000-0000-000000001701','2026-04-01T10:00:00Z'),
      ('43000000-0000-0000-0000-000000001602','${hhA}','${accSave}','2026-04-02','RON',0.0001,0,0,0.0001,'43000000-0000-0000-0000-000000001502','43000000-0000-0000-0000-000000001702','2026-04-02T10:00:00Z'),
      ('43000000-0000-0000-0000-000000001603','${hhA}','${accSave}','2026-04-03','RON',99.9999,9.9999,0,90.0000,'43000000-0000-0000-0000-000000001503','43000000-0000-0000-0000-000000001703','2026-04-03T10:00:00Z');`)

  // -- One statement line, so Gate 11-b's closed write hole is testable at the
  //    real boundary rather than only in SQL.
  const importId = await sql(`
    set role postgres;
    insert into public.bank_statement_imports
      (household_id, account_id, currency, format, file_hash, imported_by, client_request_id)
    values ('${hhA}','${accA}','RON','csv','wirehash0001','${USER_A}', gen_random_uuid())
    returning id;`)
  const lineId = await sql(`
    set role postgres;
    insert into public.bank_statement_lines
      (household_id, import_id, account_id, booking_date, description,
       raw_amount, balance_delta, currency, fingerprint, status)
    values ('${hhA}','${importId}','${accA}', date '2026-08-10','Wire line',
            42.5000, 42.5000,'RON','fp-wire-0001','unmatched')
    returning id;`)

  // -- Gate 25 bounded receipt list and audit history -------------------------
  await sql(`
    set role postgres;
    select set_config('app.receipt_ctx','on',false);
    insert into public.transactions
      (id,household_id,type,status,source,account_id,amount,currency,base_amount,base_currency,occurred_at)
    values ('43000000-0000-0000-0000-000000002501','${hhA}','expense','cleared','receipt',
      '${accA}',123.4567,'RON',123.4567,'RON','2026-08-11');
    insert into public.receipts
      (id,household_id,transaction_id,image_sha256,content_fingerprint,merchant,
       receipt_date,receipt_currency,receipt_total,subtotal,tax,discount,tip,
       account_currency,account_charge_amount,client_request_id,created_by)
    values ('43000000-0000-0000-0000-000000002502','${hhA}',
      '43000000-0000-0000-0000-000000002501',repeat('a',64),'wire-receipt-fingerprint',
      'Wire receipt','2026-08-11','RON',123.4567,100.0001,23.4566,0.0001,0.0001,
      'RON',123.4567,'43000000-0000-0000-0000-000000002503','${USER_A}');
    insert into public.receipt_audit_events
      (id,household_id,receipt_id,event_type,actor)
    values ('43000000-0000-0000-0000-000000002504','${hhA}',
      '43000000-0000-0000-0000-000000002502','created','${USER_A}');
    select set_config('app.receipt_ctx','',false);`)

  return {
    hhA,
    hhB,
    accA,
    accEur,
    accB,
    accDebt,
    accDebtEur,
    accDebtB,
    categoryA,
    debtDetail,
    savingsDetail,
    goal,
    accSave,
    lineId,
  }
}

// ---------------------------------------------------------------------------
async function main() {
  const {
    hhA,
    hhB,
    accA,
    accEur,
    accB,
    accDebt,
    accDebtEur,
    accDebtB,
    categoryA,
    debtDetail,
    savingsDetail,
    goal,
    accSave,
    lineId,
  } = await seed()
  const a = clientFor(tokenFor(USER_A))
  const anon = clientFor(null)

  // ---- Gate 22 account/category lifecycle ---------------------------------
  // The round trip crosses PostgREST, proves the paired verbs are callable by
  // authenticated users, and proves the direct flag-write surface is closed.
  {
    const before = await a
      .from('account_balances')
      .select('balance::text')
      .eq('account_id', accA)
      .single()
    check(
      'account lifecycle: initial balance read succeeds',
      !before.error,
      before.error?.message,
    )

    const archived = await a.rpc('archive_account', { p_account_id: accA })
    check('archive_account: succeeds', !archived.error, archived.error?.message)
    const archivedRow = await a
      .from('accounts')
      .select('is_archived')
      .eq('id', accA)
      .single()
    check('archive_account: flag is true', archivedRow.data?.is_archived === true)

    const directRestore = await a
      .from('accounts')
      .update({ is_archived: false })
      .eq('id', accA)
    check(
      'account lifecycle: direct restore is refused',
      Boolean(directRestore.error),
      'expected a refusal',
    )

    const restored = await a.rpc('restore_account', { p_account_id: accA })
    check('restore_account: succeeds', !restored.error, restored.error?.message)
    const restoredRow = await a
      .from('accounts')
      .select('is_archived')
      .eq('id', accA)
      .single()
    check('restore_account: flag is false', restoredRow.data?.is_archived === false)
    const after = await a
      .from('account_balances')
      .select('balance::text')
      .eq('account_id', accA)
      .single()
    check(
      'account lifecycle: balance is byte-identical after round trip',
      before.data?.balance === after.data?.balance,
      `${JSON.stringify(before.data?.balance)} -> ${JSON.stringify(after.data?.balance)}`,
    )

    const foreign = await a.rpc('archive_account', { p_account_id: accB })
    check(
      'archive_account: another household is refused',
      Boolean(foreign.error),
      'expected a refusal',
    )
    const anonArchive = await anon.rpc('archive_account', { p_account_id: accA })
    check(
      'archive_account: anon is refused',
      Boolean(anonArchive.error),
      'expected a refusal',
    )

    const categoryArchived = await a.rpc('archive_category', {
      p_category_id: categoryA,
    })
    check(
      'archive_category: succeeds',
      !categoryArchived.error,
      categoryArchived.error?.message,
    )
    const categoryRow = await a
      .from('categories')
      .select('is_archived')
      .eq('id', categoryA)
      .single()
    check('archive_category: flag is true', categoryRow.data?.is_archived === true)
    const directCategoryRestore = await a
      .from('categories')
      .update({ is_archived: false })
      .eq('id', categoryA)
    check(
      'category lifecycle: direct restore is refused',
      Boolean(directCategoryRestore.error),
      'expected a refusal',
    )
    const categoryRestored = await a.rpc('restore_category', {
      p_category_id: categoryA,
    })
    check(
      'restore_category: succeeds',
      !categoryRestored.error,
      categoryRestored.error?.message,
    )
    const categoryAfter = await a
      .from('categories')
      .select('is_archived')
      .eq('id', categoryA)
      .single()
    check(
      'restore_category: flag is false',
      categoryAfter.data?.is_archived === false,
    )
    const anonCategory = await anon.rpc('restore_category', {
      p_category_id: categoryA,
    })
    check(
      'restore_category: anon is refused',
      Boolean(anonCategory.error),
      'expected a refusal',
    )
  }

  // ---- Gate 23 transaction lifecycle -------------------------------------
  // Crosses the real Data API for direct-write denial, both paired verbs,
  // archived-history discovery and a transfer's two atomic balance effects.
  {
    const expense = await a
      .from('transactions')
      .select('id, amount::text, is_archived')
      .eq('merchant', 'Wire plain')
      .single()
    check('transaction lifecycle: expense fixture is readable', !expense.error, expense.error?.message)
    checkMoneyField('transaction lifecycle: original expense amount', expense.data?.amount)

    const sourceBefore = await a
      .from('account_balances')
      .select('balance::text')
      .eq('account_id', accA)
      .single()
    check('transaction lifecycle: source balance before is readable', !sourceBefore.error, sourceBefore.error?.message)

    const directArchive = await a
      .from('transactions')
      .update({ is_archived: true })
      .eq('id', expense.data.id)
    check('transaction lifecycle: direct archive is refused', Boolean(directArchive.error), 'expected a refusal')

    const archived = await a.rpc('archive_transaction', {
      p_transaction_id: expense.data.id,
    })
    check('archive_transaction: succeeds', !archived.error, archived.error?.message)
    const expenseArchived = await a
      .from('transactions')
      .select('is_archived')
      .eq('id', expense.data.id)
      .single()
    check('archive_transaction: flag is true', expenseArchived.data?.is_archived === true)

    const archivedPage = await a.rpc('list_archived_transactions_page', {
      p_household_id: hhA,
      p_limit: 100,
    })
    check('list_archived_transactions_page: succeeds', !archivedPage.error, archivedPage.error?.message)
    const archivedExpense = archivedPage.data?.find((row) => row.id === expense.data.id)
    check('archived history: contains the archived expense', Boolean(archivedExpense))
    checkMoneyField('archived history: amount stays exact', archivedExpense?.amount)

    const sourceWithoutExpense = await a
      .from('account_balances')
      .select('balance::text')
      .eq('account_id', accA)
      .single()
    check(
      'archive_transaction: expense effect leaves the balance',
      sourceWithoutExpense.data?.balance !== sourceBefore.data?.balance,
      'balance did not change',
    )

    const restored = await a.rpc('restore_transaction', {
      p_transaction_id: expense.data.id,
    })
    check('restore_transaction: succeeds', !restored.error, restored.error?.message)
    const sourceAfter = await a
      .from('account_balances')
      .select('balance::text')
      .eq('account_id', accA)
      .single()
    check(
      'transaction lifecycle: expense balance is byte-identical after round trip',
      sourceAfter.data?.balance === sourceBefore.data?.balance,
      `${JSON.stringify(sourceBefore.data?.balance)} -> ${JSON.stringify(sourceAfter.data?.balance)}`,
    )

    const transfer = await a
      .from('transactions')
      .select('id, account_id, amount::text, currency, to_account_id, to_amount::text, to_currency')
      .eq('merchant', 'Wire transfer')
      .single()
    check('transaction lifecycle: transfer fixture is readable', !transfer.error, transfer.error?.message)
    checkMoneyField('transaction lifecycle: transfer source amount', transfer.data?.amount)
    checkMoneyField('transaction lifecycle: transfer destination amount', transfer.data?.to_amount)
    const destinationBefore = await a
      .from('account_balances')
      .select('balance::text')
      .eq('account_id', accSave)
      .single()

    const transferArchived = await a.rpc('archive_transaction', {
      p_transaction_id: transfer.data.id,
    })
    check('archive_transaction: transfer succeeds', !transferArchived.error, transferArchived.error?.message)
    const sourceWithoutTransfer = await a
      .from('account_balances')
      .select('balance::text')
      .eq('account_id', accA)
      .single()
    const destinationWithoutTransfer = await a
      .from('account_balances')
      .select('balance::text')
      .eq('account_id', accSave)
      .single()
    check('transfer archive: source leg leaves', sourceWithoutTransfer.data?.balance !== sourceBefore.data?.balance)
    check('transfer archive: destination leg leaves', destinationWithoutTransfer.data?.balance !== destinationBefore.data?.balance)

    const transferRestored = await a.rpc('restore_transaction', {
      p_transaction_id: transfer.data.id,
    })
    check('restore_transaction: transfer succeeds', !transferRestored.error, transferRestored.error?.message)
    const sourceTransferAfter = await a
      .from('account_balances')
      .select('balance::text')
      .eq('account_id', accA)
      .single()
    const destinationAfter = await a
      .from('account_balances')
      .select('balance::text')
      .eq('account_id', accSave)
      .single()
    check('transfer restore: source balance is byte-identical', sourceTransferAfter.data?.balance === sourceBefore.data?.balance)
    check('transfer restore: destination balance is byte-identical', destinationAfter.data?.balance === destinationBefore.data?.balance)
    const transferAfter = await a
      .from('transactions')
      .select('account_id, amount::text, currency, to_account_id, to_amount::text, to_currency')
      .eq('id', transfer.data.id)
      .single()
    check(
      'transfer lifecycle: both stored legs are byte-identical',
      JSON.stringify(transferAfter.data) === JSON.stringify({
        account_id: transfer.data.account_id,
        amount: transfer.data.amount,
        currency: transfer.data.currency,
        to_account_id: transfer.data.to_account_id,
        to_amount: transfer.data.to_amount,
        to_currency: transfer.data.to_currency,
      }),
      `${JSON.stringify(transfer.data)} -> ${JSON.stringify(transferAfter.data)}`,
    )

    const foreignTransactionId = await sql(
      `select id from public.transactions where household_id='${hhB}' and merchant='B only'`,
    )
    const foreign = await a.rpc('archive_transaction', {
      p_transaction_id: foreignTransactionId,
    })
    check('archive_transaction: another household is refused', Boolean(foreign.error), 'expected a refusal')
    const anonArchive = await anon.rpc('archive_transaction', {
      p_transaction_id: expense.data.id,
    })
    check('archive_transaction: anon is refused', Boolean(anonArchive.error), 'expected a refusal')
    const anonHistory = await anon.rpc('list_archived_transactions_page', {
      p_household_id: hhA,
      p_limit: 10,
    })
    check('archived history: anon is refused', Boolean(anonHistory.error), 'expected a refusal')
  }

  // ---- list_transactions_page ---------------------------------------------
  {
    const { data, error } = await a.rpc('list_transactions_page', {
      p_household_id: hhA,
      p_limit: 100,
    })
    check('list_transactions_page: succeeds', !error, error?.message)
    check(
      'list_transactions_page: returns rows',
      Array.isArray(data) && data.length > 0,
    )
    for (const row of data ?? []) {
      checkMoneyField(`list_transactions_page[${row.merchant}].amount`, row.amount)
      checkMoneyField(
        `list_transactions_page[${row.merchant}].base_amount`,
        row.base_amount,
        { nullable: true },
      )
      checkMoneyField(
        `list_transactions_page[${row.merchant}].to_amount`,
        row.to_amount,
        { nullable: true },
      )
      check(
        `list_transactions_page[${row.merchant}].created_at is a string`,
        typeof row.created_at === 'string',
      )
    }

    const byMerchant = Object.fromEntries((data ?? []).map((r) => [r.merchant, r]))
    check(
      'exact value preserved: 12.3400',
      byMerchant['Wire plain']?.amount === '12.3400',
      `got ${JSON.stringify(byMerchant['Wire plain']?.amount)}`,
    )
    check(
      'exact value preserved: 0.0001',
      byMerchant['Wire tiny']?.amount === '0.0001',
      `got ${JSON.stringify(byMerchant['Wire tiny']?.amount)}`,
    )
    check(
      'exact value preserved: 99999999.9999',
      byMerchant['Wire huge']?.amount === '99999999.9999',
      `got ${JSON.stringify(byMerchant['Wire huge']?.amount)}`,
    )
    check(
      'negative preserved: -45.6700',
      byMerchant['Wire negative']?.amount === '-45.6700',
      `got ${JSON.stringify(byMerchant['Wire negative']?.amount)}`,
    )
    check(
      'null base_amount stays null',
      byMerchant['Wire eur no rate']?.base_amount === null,
      `got ${JSON.stringify(byMerchant['Wire eur no rate']?.base_amount)}`,
    )
    check(
      'a row with a null base_amount still has an exact amount',
      byMerchant['Wire eur no rate']?.amount === '45.6700',
      `got ${JSON.stringify(byMerchant['Wire eur no rate']?.amount)}`,
    )
    check(
      'transfer to_amount is exact',
      byMerchant['Wire fx transfer']?.to_amount === '200.0000',
      `got ${JSON.stringify(byMerchant['Wire fx transfer']?.to_amount)}`,
    )
    check(
      'a transfer appears exactly once',
      (data ?? []).filter((r) => r.merchant === 'Wire transfer').length === 1,
    )

    const ids = (data ?? []).map((r) => r.id)
    check('no duplicate ids', new Set(ids).size === ids.length)
    check(
      'no row from another household',
      !(data ?? []).some((r) => r.merchant === 'B only'),
    )
  }

  // ---- search and filters still behave ------------------------------------
  {
    const { data } = await a.rpc('list_transactions_page', {
      p_household_id: hhA,
      p_limit: 100,
      p_search: 'wire transfer',
    })
    check(
      'search returns only matches',
      (data ?? []).every((r) => /transfer/i.test(r.merchant ?? '')),
    )
    check(
      'search still returns exact money',
      (data ?? []).every((r) => isExactMoney(r.amount)),
    )

    const blank = await a.rpc('list_transactions_page', {
      p_household_id: hhA,
      p_limit: 100,
      p_search: '   ',
    })
    check('whitespace search is not a search', (blank.data ?? []).length > 1)

    const typed = await a.rpc('list_transactions_page', {
      p_household_id: hhA,
      p_limit: 100,
      p_type: 'adjustment',
    })
    check(
      'type filter still applies',
      (typed.data ?? []).every((r) => r.type === 'adjustment'),
    )
    check(
      'filtered rows still carry exact money',
      (typed.data ?? []).every((r) => isExactMoney(r.amount)),
    )
  }

  // ---- pagination across a cursor ------------------------------------------
  {
    const first = await a.rpc('list_transactions_page', {
      p_household_id: hhA,
      p_limit: 2,
    })
    const page1 = (first.data ?? []).slice(0, 2)
    check('page 1 returns limit + 1 sentinel', (first.data ?? []).length === 3)
    const last = page1[page1.length - 1]
    const second = await a.rpc('list_transactions_page', {
      p_household_id: hhA,
      p_limit: 2,
      p_cursor_occurred_at: last.occurred_at,
      p_cursor_created_at: last.created_at,
      p_cursor_id: last.id,
    })
    const page2 = (second.data ?? []).slice(0, 2)
    const overlap = page1.filter((r) => page2.some((s) => s.id === r.id))
    check('pages do not intersect', overlap.length === 0)
    check(
      'page 2 money is exact',
      page2.every((r) => isExactMoney(r.amount)),
    )

    const partial = await a.rpc('list_transactions_page', {
      p_household_id: hhA,
      p_limit: 2,
      p_cursor_occurred_at: last.occurred_at,
    })
    check(
      'a partial cursor is refused',
      Boolean(partial.error),
      'expected an error',
    )
  }

  // ---- get_transactions_by_ids --------------------------------------------
  {
    const all = await a.rpc('list_transactions_page', {
      p_household_id: hhA,
      p_limit: 100,
    })
    const wanted = (all.data ?? []).slice(0, 3).map((r) => r.id)
    const { data, error } = await a.rpc('get_transactions_by_ids', {
      p_household_id: hhA,
      p_transaction_ids: wanted,
    })
    check('get_transactions_by_ids: succeeds', !error, error?.message)
    check(
      'get_transactions_by_ids: returns the asked-for ids',
      (data ?? []).length === wanted.length,
    )
    for (const row of data ?? []) {
      checkMoneyField(`get_transactions_by_ids[${row.merchant}].amount`, row.amount)
      checkMoneyField(
        `get_transactions_by_ids[${row.merchant}].base_amount`,
        row.base_amount,
        { nullable: true },
      )
      checkMoneyField(
        `get_transactions_by_ids[${row.merchant}].to_amount`,
        row.to_amount,
        { nullable: true },
      )
    }
  }

  // ---- list_account_ledger_page -------------------------------------------
  {
    const { data, error } = await a.rpc('list_account_ledger_page', {
      p_household_id: hhA,
      p_account_id: accA,
      p_limit: 100,
    })
    check('list_account_ledger_page: succeeds', !error, error?.message)
    check('list_account_ledger_page: returns rows', (data ?? []).length > 0)
    for (const row of data ?? []) {
      checkMoneyField(
        `list_account_ledger_page[${row.merchant}].amount`,
        row.amount,
      )
      checkMoneyField(
        `list_account_ledger_page[${row.merchant}].base_amount`,
        row.base_amount,
        { nullable: true },
      )
      checkMoneyField(
        `list_account_ledger_page[${row.merchant}].to_amount`,
        row.to_amount,
        { nullable: true },
      )
    }
    const ledgerIds = (data ?? []).map((r) => r.id)
    check(
      'ledger has no duplicate ids',
      new Set(ledgerIds).size === ledgerIds.length,
    )
  }

  // ---- list_debt_payments_page (Gate 10-b) --------------------------------
  //
  // The debt history was the last unbounded read in the product and now pages
  // like everything else. It crosses PostgREST too, so it gets the same proof:
  // the money must arrive as exact decimal strings, not as JSON numbers.
  {
    const { data, error } = await a.rpc('list_debt_payments_page', {
      p_household_id: hhA,
      p_debt_account_id: accDebt,
      p_limit: 100,
    })
    check('list_debt_payments_page: succeeds', !error, error?.message)
    check(
      'list_debt_payments_page: returns rows',
      (data ?? []).length === 3,
      `got ${(data ?? []).length}`,
    )

    for (const row of data ?? []) {
      const at = `list_debt_payments_page[${row.notes}]`
      checkMoneyField(`${at}.total_source_amount`, row.total_source_amount)
      checkMoneyField(`${at}.principal_source_amount`, row.principal_source_amount)
      checkMoneyField(`${at}.interest_source_amount`, row.interest_source_amount)
      checkMoneyField(`${at}.fee_source_amount`, row.fee_source_amount)
      checkMoneyField(`${at}.principal_debt_amount`, row.principal_debt_amount)
      checkMoneyField(`${at}.transfer_exchange_rate`, row.transfer_exchange_rate, {
        nullable: true,
      })
      check(`${at}.payment_date is a string`, typeof row.payment_date === 'string')
      check(`${at}.created_at is a string`, typeof row.created_at === 'string')
      check(`${at}.is_archived is a boolean`, typeof row.is_archived === 'boolean')
    }

    const byNote = Object.fromEntries((data ?? []).map((r) => [r.notes, r]))
    check(
      'debt total preserved: 1234.5678',
      byNote['Wire debt exact']?.total_source_amount === '1234.5678',
      `got ${JSON.stringify(byNote['Wire debt exact']?.total_source_amount)}`,
    )
    check(
      'debt principal preserved: 1200.1234',
      byNote['Wire debt exact']?.principal_source_amount === '1200.1234',
      `got ${JSON.stringify(byNote['Wire debt exact']?.principal_source_amount)}`,
    )
    check(
      'debt interest preserved: 30.4444',
      byNote['Wire debt exact']?.interest_source_amount === '30.4444',
      `got ${JSON.stringify(byNote['Wire debt exact']?.interest_source_amount)}`,
    )
    check(
      'a whole-number fee keeps its trailing zeros: 4.0000',
      byNote['Wire debt exact']?.fee_source_amount === '4.0000',
      `got ${JSON.stringify(byNote['Wire debt exact']?.fee_source_amount)}`,
    )
    check(
      'debt smallest amount preserved: 0.0001',
      byNote['Wire debt tiny']?.total_source_amount === '0.0001',
      `got ${JSON.stringify(byNote['Wire debt tiny']?.total_source_amount)}`,
    )
    check(
      'debt large amount preserved: 9999.9999',
      byNote['Wire debt huge']?.total_source_amount === '9999.9999',
      `got ${JSON.stringify(byNote['Wire debt huge']?.total_source_amount)}`,
    )

    check(
      'every row belongs to the requested debt',
      (data ?? []).every((r) => r.debt_account_id === accDebt),
    )
    check(
      'the other debt of the same household is absent',
      !(data ?? []).some((r) => r.notes === 'Wire debt fx'),
    )
    check(
      "another household's payment is absent",
      !(data ?? []).some((r) => r.notes === 'B debt only'),
    )
    const debtIds = (data ?? []).map((r) => r.id)
    check(
      'debt history has no duplicate ids',
      new Set(debtIds).size === debtIds.length,
    )
    check(
      'the history is newest first',
      (data ?? []).every(
        (r, i, all) => i === 0 || all[i - 1].payment_date >= r.payment_date,
      ),
    )
  }

  // The rate is numeric(20,8): four decimals would have truncated it, and a
  // JSON number would have made 0.205 an approximation.
  {
    const { data, error } = await a.rpc('list_debt_payments_page', {
      p_household_id: hhA,
      p_debt_account_id: accDebtEur,
      p_limit: 100,
    })
    check('list_debt_payments_page: the EUR debt succeeds', !error, error?.message)
    check(
      'the exchange rate keeps all eight decimals',
      data?.[0]?.transfer_exchange_rate === '0.20500000',
      `got ${JSON.stringify(data?.[0]?.transfer_exchange_rate)}`,
    )
    check(
      'the cross-currency principal is exact in the debt currency',
      data?.[0]?.principal_debt_amount === '20.5000',
      `got ${JSON.stringify(data?.[0]?.principal_debt_amount)}`,
    )
  }

  // ---- debt history paging across a cursor --------------------------------
  {
    const first = await a.rpc('list_debt_payments_page', {
      p_household_id: hhA,
      p_debt_account_id: accDebt,
      p_limit: 1,
    })
    check(
      'debt page 1 returns limit + 1 sentinel',
      (first.data ?? []).length === 2,
      `got ${(first.data ?? []).length}`,
    )
    const last = (first.data ?? [])[0]
    const second = await a.rpc('list_debt_payments_page', {
      p_household_id: hhA,
      p_debt_account_id: accDebt,
      p_limit: 1,
      p_cursor_payment_date: last.payment_date,
      p_cursor_created_at: last.created_at,
      p_cursor_id: last.id,
    })
    const page2 = (second.data ?? []).slice(0, 1)
    check('debt pages do not intersect', !page2.some((r) => r.id === last.id))
    check(
      'debt page 2 money is still exact',
      page2.every((r) => isExactMoney(r.total_source_amount)),
    )

    const partial = await a.rpc('list_debt_payments_page', {
      p_household_id: hhA,
      p_debt_account_id: accDebt,
      p_limit: 1,
      p_cursor_payment_date: last.payment_date,
    })
    check(
      'a partial debt cursor is refused',
      Boolean(partial.error),
      'expected an error',
    )

    const capped = await a.rpc('list_debt_payments_page', {
      p_household_id: hhA,
      p_debt_account_id: accDebt,
      p_limit: 100000,
    })
    check(
      'an absurd debt page size is capped by the server, not the client',
      !capped.error && (capped.data ?? []).length === 3,
      capped.error?.message,
    )
  }

  // ---- summarize_debt_payments (Gate 10-b) --------------------------------
  //
  // The figures the contract page shows as "actually paid". They are computed
  // over the whole history precisely so they never depend on a loaded page, and
  // they cross the same boundary, so they need the same proof.
  {
    const { data, error } = await a.rpc('summarize_debt_payments', {
      p_household_id: hhA,
      p_debt_account_id: accDebt,
    })
    check('summarize_debt_payments: succeeds', !error, error?.message)
    const s = (data ?? [])[0]
    check('summarize_debt_payments: returns one row', Boolean(s))
    checkMoneyField('summarize_debt_payments.total_paid', s?.total_paid)
    checkMoneyField('summarize_debt_payments.principal_paid', s?.principal_paid)
    checkMoneyField('summarize_debt_payments.interest_paid', s?.interest_paid)
    checkMoneyField('summarize_debt_payments.fee_paid', s?.fee_paid)
    checkMoneyField(
      'summarize_debt_payments.principal_paid_debt',
      s?.principal_paid_debt,
    )

    // 1234.5678 + 0.0001 + 9999.9999. A float sum of those three is
    // 11234.567800000001, so an exact string here is a real result and not a
    // coincidence of small numbers.
    check(
      'the summed total is exact to the last decimal',
      s?.total_paid === '11234.5678',
      `got ${JSON.stringify(s?.total_paid)}`,
    )
    check(
      'the summed principal is exact',
      s?.principal_paid === '11200.1234',
      `got ${JSON.stringify(s?.principal_paid)}`,
    )
    check(
      'the summed interest is exact',
      s?.interest_paid === '30.4444',
      `got ${JSON.stringify(s?.interest_paid)}`,
    )
    check(
      'the summed fee keeps its trailing zeros',
      s?.fee_paid === '4.0000',
      `got ${JSON.stringify(s?.fee_paid)}`,
    )
    check(
      'the live payment count is a number',
      s?.payment_count === 3,
      `got ${JSON.stringify(s?.payment_count)}`,
    )
    check(
      'nothing is archived in this fixture',
      s?.archived_count === 0,
      `got ${JSON.stringify(s?.archived_count)}`,
    )
    check(
      'a single-currency history names its currency',
      s?.source_currency === 'RON',
      `got ${JSON.stringify(s?.source_currency)}`,
    )
    check(
      'and counts exactly one source currency',
      s?.source_currency_count === 1,
      `got ${JSON.stringify(s?.source_currency_count)}`,
    )
    check(
      'the debt currency comes back too',
      s?.debt_currency === 'RON',
      `got ${JSON.stringify(s?.debt_currency)}`,
    )

    const refused = await a.rpc('summarize_debt_payments', {
      p_household_id: hhA,
      p_debt_account_id: accDebtB,
    })
    check(
      "the summary cannot be pointed at another household's debt",
      Boolean(refused.error),
      'expected a refusal',
    )
    const anonSummary = await anon.rpc('summarize_debt_payments', {
      p_household_id: hhA,
      p_debt_account_id: accDebt,
    })
    check(
      'anon is refused on the summary',
      Boolean(anonSummary.error),
      'expected a refusal',
    )
  }

  // ---- Gate 11-b: reverse -> restore, across the real boundary -------------
  //
  // A round trip has to leave the money EXACTLY where it started. Anything that
  // re-derives an amount on the way back — a rounding, a float, a recompute —
  // shows up here and nowhere else.
  {
    const before = await a.rpc('list_debt_payments_page', {
      p_household_id: hhA,
      p_debt_account_id: accDebt,
      p_limit: 100,
    })
    const rows = before.data ?? []
    const newest = rows[0]
    check(
      'reverse/restore: the history starts with three payments',
      rows.length === 3,
    )

    const reversed = await a.rpc('archive_debt_payment', {
      p_payment_id: newest.id,
    })
    check(
      'archive_debt_payment: succeeds',
      !reversed.error,
      reversed.error?.message,
    )

    const afterReverse = await a.rpc('list_debt_payments_page', {
      p_household_id: hhA,
      p_debt_account_id: accDebt,
      p_limit: 100,
    })
    check(
      'a reversed payment leaves the default list',
      (afterReverse.data ?? []).length === 2,
    )

    const withReversed = await a.rpc('list_debt_payments_page', {
      p_household_id: hhA,
      p_debt_account_id: accDebt,
      p_limit: 100,
      p_include_archived: true,
    })
    check('and comes back when asked for', (withReversed.data ?? []).length === 3)
    const flagged = (withReversed.data ?? []).filter((r) => r.is_archived === true)
    check('exactly one row is flagged reversed', flagged.length === 1)
    check(
      'is_archived crosses as a real boolean',
      typeof flagged[0]?.is_archived === 'boolean',
    )
    for (const row of withReversed.data ?? []) {
      checkMoneyField(
        `reversed-list[${row.notes}].total_source_amount`,
        row.total_source_amount,
      )
      checkMoneyField(
        `reversed-list[${row.notes}].principal_source_amount`,
        row.principal_source_amount,
      )
    }

    const summaryReversed = await a.rpc('summarize_debt_payments', {
      p_household_id: hhA,
      p_debt_account_id: accDebt,
    })
    check(
      'the summary counts the reversal',
      summaryReversed.data?.[0]?.archived_count === 1,
    )
    check(
      'and drops it from the total',
      summaryReversed.data?.[0]?.total_paid !== '11234.5678',
      `got ${JSON.stringify(summaryReversed.data?.[0]?.total_paid)}`,
    )

    const restored = await a.rpc('restore_debt_payment', {
      p_payment_id: newest.id,
    })
    check(
      'restore_debt_payment: succeeds',
      !restored.error,
      restored.error?.message,
    )

    const after = await a.rpc('list_debt_payments_page', {
      p_household_id: hhA,
      p_debt_account_id: accDebt,
      p_limit: 100,
    })
    check(
      'the payment is back in the default list',
      (after.data ?? []).length === 3,
    )

    // The whole point: byte-for-byte identity across the round trip.
    const restoredRow = (after.data ?? []).find((r) => r.id === newest.id)
    for (const field of [
      'total_source_amount',
      'principal_source_amount',
      'interest_source_amount',
      'fee_source_amount',
      'principal_debt_amount',
      'transfer_exchange_rate',
    ]) {
      check(
        `round trip preserved ${field} exactly`,
        restoredRow?.[field] === newest[field],
        `${JSON.stringify(newest[field])} -> ${JSON.stringify(restoredRow?.[field])}`,
      )
    }
    check(
      'and it is not flagged reversed any more',
      restoredRow?.is_archived === false,
    )

    const summaryBack = await a.rpc('summarize_debt_payments', {
      p_household_id: hhA,
      p_debt_account_id: accDebt,
    })
    check(
      'the summary total returns to exactly its original value',
      summaryBack.data?.[0]?.total_paid === '11234.5678',
      `got ${JSON.stringify(summaryBack.data?.[0]?.total_paid)}`,
    )
    check(
      'and the reversed count returns to zero',
      summaryBack.data?.[0]?.archived_count === 0,
    )

    // Idempotency, over HTTP rather than in SQL.
    const again = await a.rpc('restore_debt_payment', { p_payment_id: newest.id })
    check(
      'restoring an active payment over the wire is idempotent',
      !again.error,
      again.error?.message,
    )
  }

  // ---- Gate 11-b: the statement-line write hole is closed ------------------
  {
    // This is the finding itself: an authenticated MEMBER, using the ordinary
    // Data API, must not be able to move a line's lifecycle or rewrite the
    // bank's own numbers.
    const status = await a
      .from('bank_statement_lines')
      .update({ status: 'ignored', ignored_reason: 'direct' })
      .eq('id', lineId)
    check(
      'a direct status write is refused at the real boundary',
      Boolean(status.error),
      'expected an error',
    )

    const amount = await a
      .from('bank_statement_lines')
      .update({ raw_amount: 999999 })
      .eq('id', lineId)
    check(
      'a direct raw_amount write is refused',
      Boolean(amount.error),
      'expected an error',
    )

    const fingerprint = await a
      .from('bank_statement_lines')
      .update({ fingerprint: 'forged' })
      .eq('id', lineId)
    check(
      'a direct fingerprint write is refused',
      Boolean(fingerprint.error),
      'expected an error',
    )

    // `raw_amount::text` is the cast `LINE_SELECT` uses. Reading the column
    // WITHOUT it is the F-9b-e-h-1 shape, and both are asserted here so the
    // cast is demonstrably load-bearing rather than decorative.
    const untouched = await a
      .from('bank_statement_lines')
      .select('status, raw_amount::text, fingerprint')
      .eq('id', lineId)
      .single()
    check(
      'and the line is exactly as it was',
      untouched.data?.status === 'unmatched',
      `got ${JSON.stringify(untouched.data?.status)}`,
    )
    check(
      'its amount is untouched, as exact decimal text',
      untouched.data?.raw_amount === '42.5000',
      `got ${JSON.stringify(untouched.data?.raw_amount)}`,
    )
    check(
      'its fingerprint is untouched',
      untouched.data?.fingerprint === 'fp-wire-0001',
    )

    const uncast = await a
      .from('bank_statement_lines')
      .select('raw_amount')
      .eq('id', lineId)
      .single()
    check(
      'WITHOUT the cast the same column arrives as a JSON number — which is why LINE_SELECT casts it',
      typeof uncast.data?.raw_amount === 'number',
      `got ${typeof uncast.data?.raw_amount}`,
    )

    // The RPC is the way through.
    const ignored = await a.rpc('ignore_statement_line', {
      p_line_id: lineId,
      p_reason: 'not my transaction',
    })
    check('ignore_statement_line: succeeds', !ignored.error, ignored.error?.message)
    const afterIgnore = await a
      .from('bank_statement_lines')
      .select('status, ignored_reason')
      .eq('id', lineId)
      .single()
    check('the line is ignored', afterIgnore.data?.status === 'ignored')
    check(
      'with its reason',
      afterIgnore.data?.ignored_reason === 'not my transaction',
    )

    const restoredLine = await a.rpc('restore_statement_line', {
      p_line_id: lineId,
    })
    check(
      'restore_statement_line: succeeds',
      !restoredLine.error,
      restoredLine.error?.message,
    )
    const afterRestore = await a
      .from('bank_statement_lines')
      .select('status, ignored_reason')
      .eq('id', lineId)
      .single()
    check('the line is unmatched again', afterRestore.data?.status === 'unmatched')
    check('and the reason is cleared', afterRestore.data?.ignored_reason === null)

    // Stable refusals, surfaced as real errors rather than empty results.
    const noReason = await a.rpc('ignore_statement_line', {
      p_line_id: lineId,
      p_reason: '   ',
    })
    check(
      'a blank reason is refused over the wire',
      Boolean(noReason.error),
      'expected an error',
    )
    const wrongState = await a.rpc('restore_statement_line', { p_line_id: lineId })
    check(
      'restoring an unmatched line is idempotent, not an error',
      !wrongState.error,
      wrongState.error?.message,
    )
  }

  // ---- Gate 11-b: isolation on the new RPCs --------------------------------
  {
    const anonRestore = await anon.rpc('restore_debt_payment', {
      p_payment_id: accDebt,
    })
    check(
      'anon is refused on restore_debt_payment',
      Boolean(anonRestore.error),
      'expected a refusal',
    )
    const anonIgnore = await anon.rpc('ignore_statement_line', {
      p_line_id: lineId,
      p_reason: 'anon',
    })
    check(
      'anon is refused on ignore_statement_line',
      Boolean(anonIgnore.error),
      'expected a refusal',
    )
    const anonLine = await anon
      .from('bank_statement_lines')
      .update({ status: 'ignored' })
      .eq('id', lineId)
    check(
      'anon cannot touch the table either',
      Boolean(anonLine.error),
      'expected a refusal',
    )

    const b = clientFor(tokenFor(USER_B))
    const crossLine = await b.rpc('ignore_statement_line', {
      p_line_id: lineId,
      p_reason: 'not mine to ignore',
    })
    check(
      'another household cannot ignore this line',
      Boolean(crossLine.error),
      'expected a refusal',
    )
    const crossRestore = await b.rpc('restore_statement_line', {
      p_line_id: lineId,
    })
    check('nor restore it', Boolean(crossRestore.error), 'expected a refusal')
  }

  // ---- summarize_essential_spend, the pre-existing correct precedent ------
  {
    const { data, error } = await a.rpc('summarize_essential_spend', {
      p_household_id: hhA,
      p_since: '2026-01-01',
      p_until: '2026-12-31',
    })
    check('summarize_essential_spend: succeeds', !error, error?.message)
    checkMoneyField(
      'summarize_essential_spend.cleared_total',
      data?.[0]?.cleared_total,
    )
    checkMoneyField(
      'summarize_essential_spend.pending_total',
      data?.[0]?.pending_total,
    )
  }

  // ---- Gate 21: bounded Planning histories + complete interest totals ------
  {
    const debtRates = await a.rpc('list_debt_rate_periods_page', {
      p_household_id: hhA,
      p_debt_detail_id: debtDetail,
      p_limit: 2,
    })
    check(
      'list_debt_rate_periods_page: succeeds',
      !debtRates.error,
      debtRates.error?.message,
    )
    check(
      'list_debt_rate_periods_page: returns limit + 1 sentinel',
      (debtRates.data ?? []).length === 3,
    )
    for (const row of debtRates.data ?? [])
      checkMoneyField('debt rate annual_rate', row.annual_rate)
    check(
      'debt rate scale is preserved',
      debtRates.data?.[0]?.annual_rate === '6.375000',
    )

    const savingsRates = await a.rpc('list_savings_rate_periods_page', {
      p_household_id: hhA,
      p_savings_detail_id: savingsDetail,
      p_limit: 2,
    })
    check(
      'list_savings_rate_periods_page: succeeds',
      !savingsRates.error,
      savingsRates.error?.message,
    )
    check(
      'list_savings_rate_periods_page: returns limit + 1 sentinel',
      (savingsRates.data ?? []).length === 3,
    )
    for (const row of savingsRates.data ?? [])
      checkMoneyField('savings rate annual_rate', row.annual_rate)

    const reserves = await a.rpc('list_goal_reserve_events_page', {
      p_household_id: hhA,
      p_goal_id: goal,
      p_limit: 2,
    })
    check(
      'list_goal_reserve_events_page: succeeds',
      !reserves.error,
      reserves.error?.message,
    )
    check(
      'list_goal_reserve_events_page: returns limit + 1 sentinel',
      (reserves.data ?? []).length === 3,
    )
    for (const row of reserves.data ?? [])
      checkMoneyField('reserve page amount', row.amount)
    check(
      'reserve adjustment precision is preserved',
      reserves.data?.[0]?.amount === '0.0001',
    )

    const interest = await a.rpc('list_savings_interest_events_page', {
      p_household_id: hhA,
      p_savings_account_id: accSave,
      p_limit: 2,
    })
    check(
      'list_savings_interest_events_page: succeeds',
      !interest.error,
      interest.error?.message,
    )
    check(
      'list_savings_interest_events_page: returns limit + 1 sentinel',
      (interest.data ?? []).length === 3,
    )
    for (const row of interest.data ?? []) {
      checkMoneyField('interest page gross_amount', row.gross_amount)
      checkMoneyField('interest page withholding_amount', row.withholding_amount)
      checkMoneyField('interest page fee_amount', row.fee_amount)
      checkMoneyField('interest page net_amount', row.net_amount)
    }
    check(
      'interest tiny precision is preserved',
      interest.data?.[1]?.net_amount === '0.0001',
    )

    const totals = await a.rpc('summarize_savings_interest', {
      p_household_id: hhA,
    })
    check(
      'summarize_savings_interest: succeeds',
      !totals.error,
      totals.error?.message,
    )
    const total = totals.data?.[0]
    checkMoneyField('interest summary gross_amount', total?.gross_amount)
    checkMoneyField(
      'interest summary withholding_amount',
      total?.withholding_amount,
    )
    checkMoneyField('interest summary fee_amount', total?.fee_amount)
    checkMoneyField('interest summary net_amount', total?.net_amount)
    check('interest summary covers all pages', total?.event_count === 3)
    check(
      'interest summary exact net',
      total?.net_amount === '101.0001',
      `got ${total?.net_amount}`,
    )

    const reserveTotals = await a.rpc('summarize_goal_account_reserves', {
      p_household_id: hhA,
    })
    check(
      'summarize_goal_account_reserves: succeeds',
      !reserveTotals.error,
      reserveTotals.error?.message,
    )
    checkMoneyField(
      'goal/account reserve summary',
      reserveTotals.data?.[0]?.reserved,
    )
    check(
      'goal/account reserve signed total is exact',
      reserveTotals.data?.[0]?.reserved === '79.8751',
    )

    const partial = await a.rpc('list_savings_interest_events_page', {
      p_household_id: hhA,
      p_savings_account_id: accSave,
      p_limit: 2,
      p_cursor_event_date: '2026-04-02',
    })
    check(
      'a partial Planning cursor is refused',
      Boolean(partial.error),
      'expected an error',
    )
  }

  // ---- Gate 25 receipts -----------------------------------------------------
  {
    const receipts = await a.rpc('list_receipts_page', {
      p_household_id: hhA,
      p_include_archived: true,
      p_limit: 1,
    })
    check('list_receipts_page: succeeds', !receipts.error, receipts.error?.message)
    check('list_receipts_page: returns the fixture', receipts.data?.length === 1)
    const receipt = receipts.data?.[0]
    for (const [field, nullable] of [
      ['receipt_total', false],
      ['subtotal', true],
      ['tax', true],
      ['discount', true],
      ['tip', true],
      ['account_charge_amount', false],
      ['receipt_exchange_rate', true],
    ]) {
      checkMoneyField(`receipt page ${field}`, receipt?.[field], { nullable })
    }
    check(
      'receipt page exact total is preserved',
      receipt?.receipt_total === '123.4567',
      `got ${receipt?.receipt_total}`,
    )

    const audit = await a.rpc('list_receipt_audit_events_page', {
      p_household_id: hhA,
      p_receipt_id: '43000000-0000-0000-0000-000000002502',
      p_limit: 50,
    })
    check('list_receipt_audit_events_page: succeeds', !audit.error, audit.error?.message)
    check('list_receipt_audit_events_page: returns the fixture', audit.data?.length === 1)
  }

  // ---- Gate 27 report summaries -------------------------------------------
  {
    const filters = {
      p_household_id: hhA,
      p_date_from: '2026-08-01',
      p_date_to: '2026-08-11',
      p_account_ids: null,
      p_category_ids: null,
      p_currencies: null,
    }
    const cashFlow = await a.rpc('get_report_cash_flow_daily', filters)
    check('get_report_cash_flow_daily: succeeds', !cashFlow.error, cashFlow.error?.message)
    check('get_report_cash_flow_daily: returns rows', (cashFlow.data ?? []).length > 0)
    for (const row of cashFlow.data ?? []) {
      checkMoneyField('report cash flow income_amount', row.income_amount)
      checkMoneyField('report cash flow expense_amount', row.expense_amount)
      check(
        'report cash flow currency stays singular',
        row.currency === 'RON' || row.currency === 'EUR',
        `got ${JSON.stringify(row.currency)}`,
      )
      check(
        'report cash flow status stays explicit',
        row.status === 'cleared' || row.status === 'pending',
        `got ${JSON.stringify(row.status)}`,
      )
    }
    const huge = (cashFlow.data ?? []).find(
      (row) => row.report_date === '2026-08-03' && row.currency === 'RON',
    )
    check(
      'report cash flow preserves the largest fixture exactly',
      huge?.expense_amount === '99999999.9999',
      `got ${JSON.stringify(huge?.expense_amount)}`,
    )

    const spending = await a.rpc('get_report_spending_by_category', {
      ...filters,
      p_category_ids: [categoryA],
    })
    check('get_report_spending_by_category: succeeds', !spending.error, spending.error?.message)
    check('category report returns exactly its pending fixture', spending.data?.length === 1)
    checkMoneyField('category report expense_amount', spending.data?.[0]?.expense_amount)
    check(
      'category report preserves tiny precision',
      spending.data?.[0]?.expense_amount === '7.8901',
      `got ${JSON.stringify(spending.data?.[0]?.expense_amount)}`,
    )
    check('category report keeps status provenance', spending.data?.[0]?.status === 'pending')
    check('category report keeps source count', spending.data?.[0]?.transaction_count === 1)

    const netWorth = await a.rpc('get_report_net_worth_daily', {
      p_household_id: hhA,
      p_date_from: '2026-08-01',
      p_date_to: '2026-08-02',
      p_account_ids: [accA, accEur],
      p_currencies: null,
    })
    check('get_report_net_worth_daily: succeeds', !netWorth.error, netWorth.error?.message)
    check('net-worth report keeps two dates by two currencies', netWorth.data?.length === 4)
    for (const row of netWorth.data ?? []) {
      checkMoneyField('report net_worth', row.net_worth)
      check('net-worth account count is explainable', row.account_count === 1)
      check('net-worth effect count is a non-negative integer', Number.isSafeInteger(row.effect_count) && row.effect_count >= 0)
    }

    const invalidRange = await a.rpc('get_report_cash_flow_daily', {
      ...filters,
      p_date_from: '2025-01-01',
      p_date_to: '2026-01-02',
    })
    check('report ranges beyond 366 days are refused', Boolean(invalidRange.error), 'expected a refusal')
  }

  // ---- authorization -------------------------------------------------------
  {
    const crossHousehold = await a.rpc('list_transactions_page', {
      p_household_id: hhB,
      p_limit: 10,
    })
    check(
      'a member cannot read another household',
      Boolean(crossHousehold.error),
      'expected a refusal',
    )

    const crossLedger = await a.rpc('list_account_ledger_page', {
      p_household_id: hhA,
      p_account_id: accB,
      p_limit: 10,
    })
    check(
      'an account of another household is refused',
      Boolean(crossLedger.error),
      'expected a refusal',
    )

    const anonPage = await anon.rpc('list_transactions_page', {
      p_household_id: hhA,
      p_limit: 10,
    })
    check('anon is refused', Boolean(anonPage.error), 'expected a refusal')
    const anonLedger = await anon.rpc('list_account_ledger_page', {
      p_household_id: hhA,
      p_account_id: accA,
      p_limit: 10,
    })
    check(
      'anon is refused on the ledger',
      Boolean(anonLedger.error),
      'expected a refusal',
    )
    const anonIds = await anon.rpc('get_transactions_by_ids', {
      p_household_id: hhA,
      p_transaction_ids: [],
    })
    check(
      'anon is refused on the id lookup',
      Boolean(anonIds.error),
      'expected a refusal',
    )

    const crossDebtHousehold = await a.rpc('list_debt_payments_page', {
      p_household_id: hhB,
      p_debt_account_id: accDebtB,
      p_limit: 10,
    })
    check(
      "a member cannot read another household's debt history",
      Boolean(crossDebtHousehold.error),
      'expected a refusal',
    )

    const mismatchedDebt = await a.rpc('list_debt_payments_page', {
      p_household_id: hhA,
      p_debt_account_id: accDebtB,
      p_limit: 10,
    })
    check(
      "an own household id paired with another household's debt is refused",
      Boolean(mismatchedDebt.error),
      'expected a refusal',
    )

    const anonDebt = await anon.rpc('list_debt_payments_page', {
      p_household_id: hhA,
      p_debt_account_id: accDebt,
      p_limit: 10,
    })
    check(
      'anon is refused on the debt history',
      Boolean(anonDebt.error),
      'expected a refusal',
    )

    const crossPlanning = await a.rpc('list_savings_interest_events_page', {
      p_household_id: hhB,
      p_savings_account_id: accSave,
      p_limit: 10,
    })
    check(
      'a member cannot read another household through a Planning page',
      Boolean(crossPlanning.error),
      'expected a refusal',
    )
    const anonPlanning = await anon.rpc('summarize_savings_interest', {
      p_household_id: hhA,
    })
    check(
      'anon is refused on Planning aggregates',
      Boolean(anonPlanning.error),
      'expected a refusal',
    )

    const crossReceipts = await a.rpc('list_receipts_page', {
      p_household_id: hhB,
      p_include_archived: true,
      p_limit: 10,
    })
    check(
      'a member receives no receipt row from another household',
      !crossReceipts.error && crossReceipts.data?.length === 0,
      crossReceipts.error?.message,
    )
    const anonReceipts = await anon.rpc('list_receipts_page', {
      p_household_id: hhA,
      p_include_archived: true,
      p_limit: 10,
    })
    check('anon is refused on receipt pages', Boolean(anonReceipts.error), 'expected a refusal')

    const crossReports = await a.rpc('get_report_cash_flow_daily', {
      p_household_id: hhB,
      p_date_from: '2026-08-01',
      p_date_to: '2026-08-11',
    })
    check(
      'a member receives no report row from another household',
      !crossReports.error && crossReports.data?.length === 0,
      crossReports.error?.message,
    )
    const anonReports = await anon.rpc('get_report_net_worth_daily', {
      p_household_id: hhA,
      p_date_from: '2026-08-01',
      p_date_to: '2026-08-02',
    })
    check('anon is refused on report summaries', Boolean(anonReports.error), 'expected a refusal')
  }

  // ---- report --------------------------------------------------------------
  console.log(`\n[rpc-wire] ${passed} assertions passed`)
  if (failures.length > 0) {
    console.error(`[rpc-wire] ${failures.length} FAILED:`)
    for (const f of failures) console.error(`  - ${f}`)
    process.exit(1)
  }
  console.log(
    '[rpc-wire] PASS — every money field crossed PostgREST as an exact decimal string',
  )
}

main().catch((err) => {
  console.error('[rpc-wire] FATAL:', err)
  process.exit(1)
})
