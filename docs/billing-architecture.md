# Moneiro — billing & Free/Pro entitlements (foundation)

Etapa 6A.1 (architecture audit) / 6A.2 (local schema) / 6A.3a (server-side
limit enforcement). Household-scoped, Lemon Squeezy as Merchant of Record.
**This stage is still local-only**: no Edge Function exists yet, no Lemon
Squeezy account was accessed — but as of 6A.3a, six existing features
(accounts, budgets, recurring rules, goals, statement imports, receipt OCR)
now have their commercial limits enforced at the authoritative data
boundary itself. No UI gate exists yet (6A.3b's scope) — see
[security.md](./security.md) once the webhook/checkout Edge Functions ship
for their own hardening record.

## Ownership model (6A.1 decision, approved)

The subscription belongs to the **household**, never to an individual user.
Every financial table in this schema is already household-scoped (see
[finance-architecture.md](./finance-architecture.md) "Tenancy") — Pro
benefits every household member equally, and only `owner`/`admin` will
eventually be allowed to manage billing (checkout, cancel, portal — not
built yet). A member's own role has no bearing on whether *reading* the
household's entitlements is allowed; any member may read them, since Pro
already applies to the whole household.

## Source of truth: no separate `entitlements` table

`subscriptions` mirrors Lemon Squeezy's own subscription object shape
1:1 (status enum, `ends_at`, `renews_at`, `pause_mode`, `test_mode`). The
effective plan is always **derived live** by
`get_household_entitlements(household_id)` — never duplicated into a second
table that could drift out of sync, the same principle `account_balances`
already follows for financial data.

## Tables

- **`billing_customers`** — one Lemon Squeezy customer per household
  (`household_id` PK, `ls_customer_id` unique text). No email, name, or other
  PII — that stays in `profiles` and at Lemon Squeezy.
- **`subscriptions`** — one row per Lemon Squeezy subscription, household-
  scoped. `household_id` is **not** unique: a household that churns and later
  resubscribes gets a new Lemon Squeezy subscription id, and its history is
  kept rather than overwritten — the "current" row is always the one with the
  greatest `provider_updated_at`. A structural composite FK
  `(household_id, ls_customer_id) → billing_customers(household_id,
  ls_customer_id)` guarantees a subscription can never claim a
  household/customer pairing Lemon Squeezy did not actually associate — the
  same pattern `transactions`' composite FKs use for tenant isolation.
  `household_id` is immutable once set (same convention as `accounts`/
  `categories`/`transactions`).
- **`subscription_webhook_events`** — idempotency ledger for the future
  webhook Edge Function. Lemon Squeezy's webhook payloads do not include a
  dedicated event id (`meta` only ever carries `event_name` and, when
  present, `custom_data`) — the verified `X-Signature` header value is
  therefore the deduplication key: an identical retried delivery has an
  identical raw body and therefore an identical HMAC-SHA256 signature, while
  any genuinely different event differs in body and therefore in signature.
  Deliberately excluded: the raw request body, the webhook signing secret,
  and any PII.

All three: RLS enabled, `anon`/`authenticated` fully revoked at the grant
level plus a deny-all `SELECT` policy for `authenticated` (satisfies the RLS
linter only — REVOKE ALL already denies everything), writes granted only to
`service_role`. **The raw tables are never exposed to the client** —
`get_household_entitlements()` below is the only sanctioned read path.

## `get_household_entitlements(household_id)` — the one sanctioned read path

The sole justified `SECURITY DEFINER` function in this schema (every other
function remains `SECURITY INVOKER`, per the existing project-wide
convention documented in finance-architecture.md and
recurring-budget-debt.md). It exists only because `billing_customers`/
`subscriptions` deny `authenticated` entirely — a `SECURITY INVOKER` function
called by an authenticated client could not read them on the caller's
behalf. The function performs its own explicit `household_members`
membership check before reading anything, substituting for the RLS the
tables themselves do not grant — fixed empty `search_path`, revoked from
`public`/`anon`, executable only by `authenticated`.

**Deterministic time evaluation**: uses only `now()` — Postgres freezes
`now()` at transaction start, so every evaluation within one call sees the
same instant — never a client-supplied "as of" timestamp. There is no
parameter through which a caller could assert a false "now".

Returns `plan` (`'free'` | `'pro'`), `status` (the underlying Lemon Squeezy
status, or `null` if the household has no subscription at all — informative
for UI messaging, e.g. a "payment failed" banner on `past_due`), `effective_until`,
and one limit column per gated feature (`null` = unlimited/Pro).

### Status mapping (6A.1 decision 6)

| Lemon Squeezy state | Plan | `effective_until` |
|---|---|---|
| `active`, `on_trial` | Pro | `null` (ongoing) |
| `past_due` | Pro | `null` — trusts the provider's own status; no local cutoff is computed |
| `paused`, `pause_mode = 'free'` | Pro | `null` |
| `paused`, `pause_mode` is `null`/`'void'` | Free | — |
| `cancelled`, `now() < ends_at` | Pro | `ends_at` (grace period) |
| `cancelled`, `now() >= ends_at` | Free | — |
| `unpaid`, `expired` | Free | — |
| `access_revoked_at` is set | Free | — **overrides every other field**, regardless of `status` (full refund/chargeback) |
| no subscription row at all | Free | — |

`access_revoked_at`/`access_revoked_reason` (`'refund'` | `'chargeback'`) are
checked first and unconditionally force Free — a chargeback or full refund
must never leave Pro active no matter what `status` still says.

## Free/Pro matrix (6A.1 decision 3)

| Feature | Free | Pro |
|---|---|---|
| Accounts | 3 active | unlimited |
| Budgets | 5 active | unlimited |
| Recurring rules | 5 active | unlimited |
| Goals | 3 active | unlimited |
| Statement imports | 1 successful import / calendar month (UTC) | unlimited |
| Receipt OCR | 10 successful processings / calendar month (UTC) | unlimited |
| Reports | basic | advanced (planned, not gated yet — `ReportsPage` is still a placeholder) |
| Transactions, categories, history, security, export, existing data | always Free, never gated | |

`get_household_entitlements()` returns exactly these six numeric limits
(`null` = unlimited), and — as of 6A.3a — they are also enforced directly,
independent of anything the client sends.

## Enforcement (Etapa 6A.3a) — the authoritative boundary

Every limit above is applied by a `BEFORE INSERT OR UPDATE` trigger on the
entity's own canonical table, never in an RPC and never in the UI. Because
these triggers live on the table itself, they see **every** real write path
identically — a direct client `INSERT`/`UPDATE` (the grant most of these
tables already carry), and every atomic RPC that ultimately performs a plain
`insert`/`update` on that same table (`create_account_with_debt`,
`create_account_with_savings`, `save_savings_goal`,
`complete_account_reconciliation`, `record_receipt_expense`, …) — with no
separate code path to keep in sync and no way for a modified client to reach
an unguarded route.

Each trigger function is `SECURITY DEFINER` (the only other justified
exception in this schema besides `get_household_entitlements()` itself —
see its own comment for why: `billing_customers`/`subscriptions` deny
`authenticated` entirely, so a `SECURITY INVOKER` trigger running as the
caller could not read the plan at all), `search_path = ''`, and revoked from
`public`/`anon`/`authenticated` — nothing but the trigger machinery itself
can call it. All six call the same internal `household_plan_snapshot()`
introduced in 6A.3a (moved out of `get_household_entitlements()`'s body,
which now just delegates to it after its own membership check) — the
status-mapping matrix exists in exactly one place, never duplicated per
entity.

### Exact "active"/"successful" definition per entity — nothing invented

| Entity | Canonical table | "Active"/"successful" | Reactivation transition checked |
|---|---|---|---|
| Accounts | `accounts` | `is_archived = false` (pre-existing column) | `is_archived: true → false` |
| Budgets | `budget_periods` | `status = 'active'` (pre-existing enum; a separate pre-existing partial unique index already caps one *active* budget per household **per month** — this trigger counts active rows across **all** months) | any other status `→ 'active'` |
| Recurring rules | `recurring_rules` | `status = 'active'` (pre-existing enum: `active`/`suspended`/`archived`) | any other status `→ 'active'` |
| Goals | `savings_goals` | `status = 'active'` (pre-existing enum: `active`/`paused`/`completed`/`archived`) | any other status `→ 'active'` |
| Statement imports | `bank_statement_imports` | `status` transitions to `'committed'` (the pre-existing lifecycle driven by `complete_account_reconciliation()`, 3C.5d/F3 hotfix) | n/a — a monthly quota, not an active-count |
| Receipt OCR | `receipts` | a new row is inserted (the only write path — `guard_receipt_rpc_only()` blocks every insert except through `record_receipt_expense()`, which itself already short-circuits an idempotent retry or exact-duplicate image before ever reaching the table) | n/a — a monthly quota, not an active-count |

For accounts/budgets/recurring rules/goals, editing an already-active row
(no transition) or archiving/deactivating/completing one is **never**
re-checked — matching the approved downgrade rules exactly (see below).

### Statement imports & receipt OCR — the monthly-quota counting rule

Both are counted by a **persisted, server-side timestamp that only a
genuinely successful operation ever sets**, never a client-supplied value:

- **Statement imports**: a new `bank_statement_imports.committed_at`
  column, stamped by the enforcement trigger itself at the exact instant
  `status` transitions to `'committed'`. `updated_at` was **not** safe to
  reuse for this — `bank_statement_imports` also grants a direct client
  `UPDATE` (e.g. editing `file_name`), which would silently move an
  already-committed row's `updated_at` with no status change at all, and
  would have made "this month's usage" driftable from the client side.
- **Receipt OCR**: `receipts.created_at`, set once at `INSERT` and never
  touched again by `update_receipt_expense()` — safe to use directly, no new
  column needed.

The UTC calendar month is computed as
`date_trunc('month', timezone('utc', now()))` — `now()` is Postgres's own
frozen transaction-start time, so this can never be influenced by a client's
clock. Counting rule, identical for both: `count(*) where household_id = X
and <the timestamp> >= this_month_start and < next_month_start`, checked
**before** the row is allowed to record success — a rejected attempt raises
before the timestamp is ever set, so it never contributes to the count, and
the same already-committed/already-recorded row can never be counted twice
(a re-`complete_account_reconciliation()` on an already-`'completed'`
reconciliation is a documented no-op; a `record_receipt_expense()` retry
with the same `client_request_id` returns the existing row without a second
`INSERT`).

### Error contract

Every rejection raises exactly one stable, non-localized error:

- **SQLSTATE**: `MN001` (a custom code, not one of Postgres's own).
- **Message**: the literal string `entitlement_limit_exceeded` — never
  translated, never templated with a feature name.
- **DETAIL**: a JSON object — `{"feature", "plan", "limit_type"
  ("active_count" | "monthly_quota"), "limit", "current", "period"}` (`period`
  is the `"YYYY-MM"` UTC month for a monthly quota, `null` for an
  active-count limit). Never any other household's data — the query the
  error is built from is always scoped to the household making the request.

Built by one shared internal function, `raise_entitlement_limit_exceeded()`
(revoked from every client role, same as the enforcement triggers), so the
shape can never drift between the six entities.

### Downgrade behaviour (6A.1 rule, now enforced)

**Data is never deleted and never made read-only.** The triggers only ever
block two kinds of writes:

1. Creating a new active row (or committing a new import / recording a new
   receipt) that would exceed the Free limit.
2. Reactivating an inactive row (unarchiving, resuming, re-completing) that
   would exceed the Free limit.

Archiving, deactivating (suspending), completing, and editing an
already-active row are **always** allowed, unconditionally, even while a
household is already over the Free limit (the common post-downgrade state:
a household that was Pro with 8 accounts, then lost Pro, keeps all 8
visible/editable/exportable forever — it just cannot create a 9th, or
reactivate one it archived, until it drops back under 3 or upgrades again).

### Concurrency

Every check acquires a **transaction-scoped advisory lock** keyed by
`(household_id, feature)` — `pg_advisory_xact_lock(hashtext(household_id),
hashtext(feature))` — before counting. Two concurrent requests racing for a
household's last Free slot therefore serialize: the second can only proceed
once the first's transaction has committed or rolled back, and its own count
query then sees the first's outcome via a fresh MVCC snapshot. Proven twice:
`supabase/tests/billing_enforcement.test.sql` (pgTAP, single-session) plus a
genuine multi-connection proof in
`security-tests-billing/entitlementConcurrency.test.ts` — 10 real concurrent
`INSERT` requests (via `Promise.all` against a real signed-up local user's
own session, matching the FX rate-limit concurrency proof's own pattern) at
a household's last Free account slot resolve to exactly 1 success, never
more.

### Accepted risk / known limitation

`bank_statement_imports` still grants `authenticated` a direct `UPDATE`
(pre-existing, unrelated to 6A.3a) with no RPC-only guard trigger on that
table itself (unlike `receipts`, `account_reconciliations`, and
`statement_transaction_matches`, which do have one) — meaning a modified
client could in principle attempt `UPDATE bank_statement_imports SET status
= 'committed'` directly, bypassing `complete_account_reconciliation()`'s own
balance-reconciliation validation entirely. This is **not** a 6A.3a
regression and the entitlement limit itself is not bypassable through it
(the enforcement trigger fires identically for this direct path — proven by
`billing_enforcement.test.sql`'s dedicated "no RPC bypass" test) — but the
underlying reconciliation-integrity gap is real, pre-existing, and out of
this stage's scope to close.

## What is explicitly out of scope here

No Edge Function (checkout, webhook, customer portal — 6B.1/6B.2). No Lemon
Squeezy SDK, env var, product id, or variant id. No UI change or gate (no
badge, modal, or translated message anywhere yet — 6A.3b's scope). No remote
Supabase or Lemon Squeezy access of any kind.
