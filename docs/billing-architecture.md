# Moneiro — billing & Free/Pro entitlements (foundation)

Etapa 6A.1 (architecture audit) / 6A.2 (local schema) / 6A.3a (server-side
limit enforcement) / 6A.3b (UI gates and limit handling) / 6B.1 (local Lemon
Squeezy webhook sync) / 6B.2 (local checkout-create and portal-link Edge
Functions) / 6B.3 (remote Test Mode activation and end-to-end validation on
`moneiro-dev`) / 6C.1 (downgrade lifecycle, verified) / 6C.2 (payment/refund
lifecycle, local contract verified — remote retest pending an external Lemon
Squeezy blocker). Household-scoped, Lemon Squeezy as Merchant of Record. Six
existing features (accounts, budgets, recurring rules, goals, statement
imports, receipt OCR) have their commercial limits enforced at the
authoritative data boundary (6A.3a) and surfaced in the UI (6A.3b). As of
6B.1, a local-only Edge Function keeps `billing_customers`/`subscriptions`
in sync with Lemon Squeezy webhook deliveries. As of 6B.2, two more
local-only Edge Functions let a household owner start a checkout and open
the Lemon Squeezy customer portal. As of 6B.3, all three Edge Functions are
deployed and activated against **Test Mode only** on the `moneiro-dev`
Supabase project, with a real Test Mode Lemon Squeezy store — **Live Mode
has never been touched, and no real charge has ever occurred**. See
[security.md](./security.md) § 5S.8a for the hardening record.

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
| Reports | same complete Reports surface | same complete Reports surface |
| Transactions, categories, history, security, existing data | always Free, never gated | |

**Corrected 7B (documentation-truthfulness pass)**: earlier revisions of this
table listed a general account "export" alongside the always-Free items above.
No general data-export feature — partial or complete — exists in the codebase;
Gate 28's owner-only Reports workbook is a bounded report export, not a full
account/GDPR export. The earlier repo-wide search for outbound full-export code
found nothing. `docs/launch-roadmap.md` § 4.A and § 6.3 track this as a
launch-blocking gap and a pending product decision. This was a documentation
error, not a
retracted feature: nothing that previously worked was removed. A full
data-export capability is planned as part of Etapa 7C
(`docs/launch-roadmap.md` § 7, "Etapa 7C — Account lifecycle & data rights")
and is not yet built — do not treat this table, or any other file in this
repo, as evidence that it exists until 7C says otherwise.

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
visible and editable forever — it just cannot create a 9th, or reactivate
one it archived, until it drops back under 3 or upgrades again). This data
is not currently exportable by the user — see the 7B correction under the
Free/Pro matrix above.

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

## Etapa 6B.1 — the Lemon Squeezy webhook Edge Function (local-only)

**Endpoint**: `lemon-squeezy-webhook` (`supabase/functions/lemon-squeezy-webhook/index.ts`),
`verify_jwt = false` for this function only (`supabase/config.toml`) — Lemon
Squeezy is a server-to-server caller with no Supabase user session, so
authentication is **exclusively** the Lemon Squeezy `X-Signature` HMAC-SHA256
header, verified over the raw request body via Web Crypto
(`crypto.subtle.verify`, never a hand-rolled string comparison) before
`JSON.parse` ever runs. POST only; no CORS headers of any kind (never a
wildcard origin — this endpoint is never called from a browser). All real
policy (signature verification, structural/field validation, the
store/variant/test-mode allowlist, event routing) lives in the pure, unit-
tested `src/features/billing/webhookHandler.ts` — `index.ts` is a thin
entrypoint that reads the raw body/headers/env once and wires real I/O,
exactly like `fx-rates`/`src/features/fx/edgeHandler.ts` (Security Gate
5S.7c.1b). The handler never sends an outbound request to Lemon Squeezy and
never imports its SDK.

### Env contract (names only — no values are ever committed)

| Variable | Purpose | Fails closed when |
|---|---|---|
| `LEMON_SQUEEZY_WEBHOOK_SECRET` | The webhook signing secret. | Missing → every request gets a generic `500`. |
| `LEMON_SQUEEZY_STORE_ID` | The single allowed Lemon Squeezy store id. | Missing/blank → every request gets a generic `500`. |
| `LEMON_SQUEEZY_PRO_VARIANT_IDS` | Comma-separated allowlist of variant ids that count as "Pro". | Missing/empty → every request gets a generic `500`. |
| `LEMON_SQUEEZY_EXPECT_TEST_MODE` | `'true'` or `'false'` — must match the payload's own `test_mode` exactly (a local/staging deployment expects only `test_mode: true` deliveries, production only `false`). | Missing/any other value → every request gets a generic `500`. |

None of these are read anywhere except this one Edge Function. Never set in
`.env`/`.env.local` (those are client-bundle files); for local testing they
are supplied per-run via `supabase functions serve --env-file` (see
"Local test procedure" below) — never hardcoded, never committed. A
`custom_data.plan` field, if a payload ever includes one, is never read
anywhere in this module — the only thing that decides Pro eligibility for a
`subscription_created` is the variant id's membership in
`LEMON_SQUEEZY_PRO_VARIANT_IDS`.

### Supported events

Routed through one common subscription-object handler (mirrors the object
Lemon Squeezy itself sends one shape for):
`subscription_created`, `subscription_updated`, `subscription_cancelled`,
`subscription_resumed`, `subscription_expired`, `subscription_paused`,
`subscription_unpaused`.

Routed through the invoice-object path:
`subscription_payment_success`, `subscription_payment_recovered`,
`subscription_payment_refunded`. `subscription_payment_failed` is recorded
as informational only (the ledger claim is the entire effect) — Pro/Free
stays determined by the subscription object and `household_plan_snapshot()`,
never by a payment-failure event.

Any other valid, signed event is recorded in the ledger with outcome
`ignored_unsupported` and answered `200` (no pointless provider retry loop
for something deliberately unhandled).

### Status/refund mapping — unchanged, never duplicated

The webhook **only ever syncs data** (`billing_customers`/`subscriptions`/
`subscription_webhook_events`); it never decides Free vs Pro. The status-
mapping table earlier in this document and `household_plan_snapshot()`
(6A.3a) remain the single, unchanged source of that decision — nothing in
6B.1 touches either.

**Household mapping**: `subscription_created` requires
`meta.custom_data.household_id` (a valid UUID for an existing household);
`billing_customers`/`subscriptions`' own 6A.2 constraints (`household_id`
primary key, `ls_customer_id`/`ls_subscription_id` each `UNIQUE`) reject any
attempt to link a customer or subscription id already claimed by a different
household — proven directly in `supabase/tests/billing_webhook.test.sql` and
`security-tests-billing/webhookEdgeLocal.test.ts`. Every follow-up event
resolves its household from the **existing** `subscriptions` row via
`ls_subscription_id` (never from the payload) — `subscriptions.household_id`
is immutable post-creation (`guard_subscription_household_immutable()`,
6A.2), so a webhook can never move a subscription between households; a
`custom_data.household_id` on a follow-up event, if present, must agree with
the resolved household or the whole call is rejected. An invoice event for
an unrecognized `ls_subscription_id` fails outright — it can never create a
household mapping on its own.

**Refund invariant** — the reason `subscriptions` gained two new columns
this stage (`last_effective_payment_invoice_id`, `last_effective_payment_at`;
no new table): a partial refund (`refunded: false`, or a non-`'refunded'`
invoice status) never revokes access, only logs. A full refund
(`refunded: true` or `status: 'refunded'`) revokes (`access_revoked_at =
now()`, `access_revoked_reason = 'refund'`) **only when its own invoice
timestamp is not older than the most recent effective payment already
accepted** for that subscription — an out-of-order delivery of an old
refund can never undo a newer, already-accepted payment. Every accepted
`subscription_payment_success`/`recovered` advances
`last_effective_payment_at` and clears any standing revocation, and that
clearing itself can never be re-reverted by a still-later, out-of-order
refund of an even older invoice. `access_revoked_reason` is always exactly
`'refund'` or `'chargeback'` (6A.2's own `CHECK`) — never arbitrary provider
text.

### Idempotency

`subscription_webhook_events.ls_signature` is `UNIQUE` (6A.2) — the internal
RPC's very first statement is an `INSERT` into that ledger; a genuine retry
(identical raw body ⇒ identical HMAC) hits that constraint and returns
`'duplicate'` immediately, before touching anything else. Two genuinely
concurrent identical deliveries resolve to exactly one applied effect —
Postgres's own unique-constraint enforcement serializes the race, no
advisory lock needed for this part (a separate `pg_advisory_xact_lock` keyed
by household id does still serialize the actual subscription-state mutation
between two *different*, non-duplicate events for the same subscription).
Proven with 12 real concurrent HTTP requests against the deployed function
in `security-tests-billing/webhookEdgeLocal.test.ts` (mirrors the 6A.3a
concurrency proof's own pattern).

### Out-of-order protection

Subscription-object events order strictly on `data.attributes.updated_at`
(`subscriptions.provider_updated_at`) — **never** on when the Edge Function
happened to receive the delivery. An event whose `updated_at` is not newer
than what is already stored is recorded as `ignored_out_of_order` and
changes nothing. Invoice-object events order on their own `updated_at`
against `last_effective_payment_at` (refund invariant above).

### Retry behavior — when the provider should retry vs. not

- **`200`** — the delivery was fully processed (`applied`, `duplicate`, or
  any `ignored_*` outcome). Lemon Squeezy should never retry a `200`.
- **`400`/`401`/`413`/`500` from validation** (bad signature, disallowed
  store/variant/test-mode, malformed structure) — the payload itself is the
  problem; retrying an identical delivery will never succeed differently,
  but nothing partial is ever left behind either way.
- **`500` from the internal RPC** (an unknown-subscription follow-up event,
  a non-existent household, a real database error) — the whole transaction,
  **including the idempotency-ledger claim itself**, rolls back, so a
  legitimate retry of the same delivery is reprocessed from scratch, not
  short-circuited to a false `'duplicate'`. This is exactly why the ledger
  `INSERT` and every subsequent step happen inside one single PL/pgSQL
  function call rather than a sequence of independent statements.

### Local test procedure

1. `npx supabase db reset --local` — applies the 6B.1 migration
   (`20260730120000_lemon_squeezy_webhook_processing.sql`).
2. `npx supabase test db` — pgTAP, including
   `supabase/tests/billing_webhook.test.sql` (47 assertions: creation,
   anti-remap, duplicate delivery, out-of-order subscription/invoice events,
   partial/full refund, refund-then-newer-payment, unsupported events, a
   simulated DB error leaving no partial ledger row).
3. `npm run test` — includes `src/features/billing/webhookHandler.test.ts`
   (43 unit tests: known HMAC vectors, valid/invalid/missing/tampered
   signatures, missing secret, oversized body, invalid JSON after a valid
   signature, event-name/meta mismatch, invalid fields, disallowed
   store/variant/test-mode, `custom_data.plan` proven to have zero effect).
4. `npm run test:security:webhook-edge-local` — real local HTTP integration
   (`security-tests-billing/webhookEdgeLocal.test.ts`): spawns the real
   deployed function via `supabase functions serve --env-file
   <synthetic-secret>`, sends genuinely HMAC-signed synthetic payloads with
   **no Supabase Authorization header at all**, and asserts the full HTTP
   contract end-to-end, including a 12-request concurrency burst. A fresh
   ephemeral secret and fresh synthetic households are generated per run;
   nothing is ever hardcoded or committed.

Every one of the above is local-only by construction —
`assertLocalOnly()`/the same-named guard in every suite refuses to run
against anything but `localhost`/`127.0.0.1`/`::1`, and no step ever reaches
a real Lemon Squeezy endpoint.

### Events to select in the Lemon Squeezy dashboard at 6B.3

When the real webhook is registered against a live Lemon Squeezy store
(6B.3 — out of scope here), select exactly the events this function
understands, nothing more: `subscription_created`, `subscription_updated`,
`subscription_cancelled`, `subscription_resumed`, `subscription_expired`,
`subscription_paused`, `subscription_unpaused`,
`subscription_payment_success`, `subscription_payment_recovered`,
`subscription_payment_refunded`, `subscription_payment_failed`. Any other
event Lemon Squeezy offers (order-level events, license-key events, etc.) is
unnecessary noise for this app's model and would only ever be recorded as
`ignored_unsupported`.

## What is explicitly out of scope here (6B.1)

No checkout, no customer portal, no real product/variant id, no real Lemon
Squeezy webhook secret, no new UI, no prices — checkout/portal are 6B.2,
remote deployment is 6B.3. No remote Supabase access, no `supabase functions
deploy`, no DNS. The Free/Pro status-mapping matrix and the six
entitlement-enforcement triggers (6A.3a) are completely unchanged — this
stage only keeps the data those already read in sync with a (still entirely
local, synthetic) Lemon Squeezy webhook delivery.

## Etapa 6B.2 — checkout-create and portal-link (local-only)

Two more local-only Edge Functions, same thin-entrypoint architecture as
6B.1: `checkout-create` (`supabase/functions/checkout-create/index.ts` →
`src/features/billing/checkoutHandler.ts`) and `portal-link`
(`supabase/functions/portal-link/index.ts` →
`src/features/billing/portalHandler.ts`). Unlike the webhook, both are
called directly from the browser by an authenticated household owner, so
both keep `verify_jwt` at its Supabase-managed default (enabled) — no
`[functions.checkout-create]`/`[functions.portal-link]` section exists in
`supabase/config.toml` — and both implement their own real CORS origin
allowlist (`MONEIRO_ALLOWED_ORIGINS`), since neither fx-rates nor the
webhook needed one before. The official Lemon Squeezy API base URL
(`https://api.lemonsqueezy.com/v1`) is a hardcoded literal constant in each
entrypoint, with no env var or override path of any kind — unlike fx-rates'
own gated local-test override, this stage's gate explicitly forbids a
configurable provider base URL in production.

### Authorization model — owner-only, resolved server-side

Both functions: extract the bearer token, resolve the user via
`admin.auth.getUser(jwt)`, then look up the caller's role in
`household_members` for the `householdId` the request names. Only
`role = 'owner'` proceeds; a non-owner member and a household the caller is
not a member of at all resolve to the identical `403 forbidden` — the
endpoint never reveals whether a household id exists to a non-member. A
client-supplied role, plan, price, variant, customer id, redirect url, or
subscription state is never read from the request body anywhere in either
handler — `checkoutEdgeFunctionParity.test.ts` statically greps both
entrypoints' source to guard against a client-controlled field ever being
read. This required a new grant migration
(`20260730142000_household_members_service_role_grant.sql`): `service_role`
had never needed to read `household_members` before 6B.2.

### `billing_checkout_intents` — the checkout state machine

One new table (`20260730140000_billing_checkout_intents.sql`), `service_role`
only (RLS enabled, deny-all policy for `authenticated`, same convention as
6A.2/6B.1): one row per checkout attempt, `status` one of `creating` /
`ready` / `consumed` / `expired` / `failed`. Four RPCs, `SECURITY INVOKER`
(the pattern `process_lemon_squeezy_webhook()` already established — no new
`SECURITY DEFINER` surface introduced), `search_path = ''`, revoked from
`public`/`anon`/`authenticated`, granted only to `service_role`:

- **`reserve_checkout_intent`** — the sole entrypoint `checkout-create` calls
  before ever contacting Lemon Squeezy. Advisory-lock-serialized per
  household (`pg_advisory_xact_lock(hashtext(household_id), ...)`, the same
  pattern the 6A.3a enforcement triggers and the 6B.1 webhook RPC use),
  backed by a DB-level partial unique index
  (`billing_checkout_intents_one_live_per_household`, `where status in
  ('creating', 'ready')`) as a second, independent invariant — a household
  can never end up with two simultaneously live intents even under real
  concurrency, proven with a genuine race in
  `supabase/tests/billing_checkout_intents.test.sql`. Blocks a new checkout
  outright (`MN003`) while the household already has a non-terminal
  subscription; reuses an unexpired `ready` intent for the same
  period/variant (`reuse_ready`, zero Lemon Squeezy calls); rejects a
  different period/variant while one is still live (`MN004`); a short-lived
  `creating` lease (`lease_expires_at`) lets a concurrent caller detect and
  wait on an in-flight reservation, or safely reclaim the same row in place
  once the lease has genuinely expired (never a second orphaned row).
- **`finalize_checkout_intent`** — called only after a genuinely successful,
  already-validated Lemon Squeezy `/checkouts` response; transitions
  `creating → ready`.
- **`fail_checkout_intent`** — called when the provider call itself failed,
  freeing the household's one-live-intent slot sooner than the lease would.
  A late failure signal against an already-resolved intent is a no-op, never
  an error.
- **`get_ready_checkout_intent`** — read-only lookup of a household's
  current unexpired ready intent, if any.

`checkout_url` is treated as a capability secret throughout: nulled the
instant an intent leaves `ready` (consumed, expired, or failed) — a
completed or expired checkout can never be read back out of this table by
anyone, proven directly in the pgTAP suite.

### Checkout-intent ↔ webhook binding (the anti-forgery core of 6B.2)

`process_lemon_squeezy_webhook()`'s `subscription_created` branch
(`20260730141500_webhook_checkout_intent_binding.sql`, a pure
`CREATE OR REPLACE` — every other event's contract is byte-for-byte
unchanged) now additionally **requires** `meta.custom_data.checkout_intent_id`
(validated as a well-formed UUID one layer up, in
`webhookHandler.ts`'s own sanitization, alongside the pre-existing
`household_id` check) and, atomically in the same transaction as the
subscription/customer insert, verifies:

- the intent exists, and its `status = 'ready'` (never already consumed,
  expired, or failed);
- its `household_id` matches the payload's own `household_id`;
- its `ls_variant_id` matches the subscription's own `variant_id`;
- the subscription's own provider-reported creation time
  (`data.attributes.created_at`, forwarded as `provider_created_at` —
  **never** the webhook's own receipt time, so a delayed delivery is never
  falsely treated as having missed the window) is not later than the
  intent's `checkout_expires_at`;
- the household still has no other non-terminal subscription — the same
  check `reserve_checkout_intent()` already performs, re-verified here as
  defense in depth against any race outside that RPC's own advisory lock.

Any failure raises `MN005` and rolls back the whole call, including the
idempotency-ledger claim — exactly like every other precondition in this
function — so a reused, forged, expired, or cross-household checkout intent
can never bind a subscription to the wrong household, not even partially.
On success the intent transitions to `consumed` in the same transaction as
the subscription insert (`consumed_at` set, `checkout_url` nulled) — the
ledger's own `ls_signature` `UNIQUE` constraint (6B.1) already makes a
retried delivery of the identical webhook return `duplicate` before ever
reaching this logic, so an intent is consumed at most once no matter how
many times the same webhook is retried. Every 6B.1 invariant this touches
(signature verification, idempotency, out-of-order protection, the refund
ordering rule, tenant isolation) is unchanged and re-proven in the expanded
`supabase/tests/billing_webhook.test.sql` (58 assertions, up from 47) and
`security-tests-billing/webhookEdgeLocal.test.ts`.

### `checkout-create` request flow

`POST { householdId, billingPeriod }` only — `variantId`/`storeId`/`price`/
`redirectUrl`/`plan`/`email` in the body are never read. The variant id is
resolved **server-side** from `billingPeriod` via
`LEMON_SQUEEZY_PRO_MONTHLY_VARIANT_ID`/`LEMON_SQUEEZY_PRO_ANNUAL_VARIANT_ID`,
each independently required to already be a member of
`LEMON_SQUEEZY_PRO_VARIANT_IDS` (the same allowlist the webhook enforces) —
a divergence between the two is treated as a configuration bug and fails
closed. After `reserve_checkout_intent()` returns `claimed_creating`, the
handler builds the exact Lemon Squeezy `POST /checkouts` JSON:API body
itself (store/variant/test_mode from env, `expires_at` from the server
clock, the authenticated user's own email, `custom.household_id` +
`custom.checkout_intent_id` as the only checkout metadata) and POSTs it.
The response is validated field-by-field before any of it is trusted:
HTTP status, `Content-Type`, JSON:API `type = "checkouts"`, `store_id`,
`variant_id`, `test_mode` all matching what was requested, a valid
`expires_at`, and an `https` url on the exact configured
`LEMON_SQUEEZY_CHECKOUT_HOST` with no embedded credentials — any single
deviation fails closed with a generic `500` and marks the intent `failed`
(never a partial/best-effort acceptance). A transport failure is never
retried automatically; a successful provider response whose own
`finalize_checkout_intent()` then fails never returns the url to the client
(the orphaned checkout is left to expire on its own — the provider POST is
never retried either way, since Lemon Squeezy checkout links carry no
natural idempotency key of their own).

### No provider trial (Etapa 6B.3d decision)

Moneiro's Pro checkout does **not** use a Lemon Squeezy trial period — the
Monthly and Annual variants are configured with no trial in the Lemon
Squeezy dashboard (Test Mode, verified manually). **Free is Moneiro's own,
permanent evaluation tier**; a provider-side trial would just be a second,
redundant "try before you buy" mechanism layered on top of it. `on_trial`
remains fully supported at every layer this doc already describes
(`household_plan_snapshot()`'s status-mapping matrix,
`reserve_checkout_intent()`'s non-terminal-subscription check,
`process_lemon_squeezy_webhook()`) — defensively, for historical data and
for any provider-side configuration drift — but it is never the commercial
offer Moneiro presents; no UI copy invites a trial.

### `portal-link` request flow

`POST { householdId }` only — no subscription/customer id or url is ever
read from the body. The Lemon Squeezy subscription id is resolved
exclusively from `subscriptions` (most recently updated row for the
household), never from the caller; no subscription on record is a plain
`404 no_subscription`, never calling Lemon Squeezy at all. The provider
`GET /subscriptions/{id}` response is validated the same way (JSON:API
structure, subscription/store id match, `test_mode`, a non-null `https`
`urls.customer_portal` on the approved host) before its url is trusted. A
transient failure (a thrown transport error, or a `5xx`) gets exactly one
retry, never more; a definitive `4xx` is never retried. The portal url is a
one-time-readable capability exactly like a checkout url: **never persisted
to any table**, never cached, and never logged by this module (asserted
directly — `handlePortalLink`'s own tests spy on every `console.*` method
across a full successful run) — it is returned to the client as the only
field in the `200` response body, once, at request time.

### What is explicitly out of scope here (6B.2)

No real Lemon Squeezy account, product, store, or variant id anywhere. No
remote Supabase access, no `supabase functions deploy`. No cancel/downgrade
flow beyond what the customer portal itself already offers Lemon Squeezy
side. The Free/Pro status-mapping matrix, `household_plan_snapshot()`, and
the six entitlement-enforcement triggers (6A.3a) are completely unchanged.
Remote deployment, real product/variant configuration, and registering the
real webhook in the Lemon Squeezy dashboard all remain 6B.3.

## Etapa 6B.3a — remote Test Mode activation on `moneiro-dev`

The 6 billing migrations (6A.2 through 6B.2, from
`20260730082335_billing_entitlements_foundation.sql` through
`20260730142000_household_members_service_role_grant.sql`) were applied to
the linked remote project via the standard `supabase db push` workflow, in
order, with no drift — `supabase migration list --linked` confirms local and
remote migration history stay byte-for-byte aligned. All three billing Edge
Functions (`lemon-squeezy-webhook`, `checkout-create`, `portal-link`) are
deployed and `ACTIVE`, alongside the pre-existing `fx-rates` (verified
unchanged — same code hash, same `verify_jwt`, throughout every subsequent
check in this stage).

`verify_jwt` matches the reviewed contract exactly, confirmed against the
deployed function configuration (never assumed from `supabase/config.toml`
alone): **`false`** only for `lemon-squeezy-webhook` — the one function
authenticated exclusively by the Lemon Squeezy HMAC-SHA256 signature, never
by a Supabase session — and **`true`** (the platform-managed default) for
`checkout-create` and `portal-link`, both of which are called directly by an
authenticated household owner and additionally enforce their own
server-side owner check.

Every one of the ten billing-related environment variables the source code
actually reads (`LEMON_SQUEEZY_API_KEY`, `LEMON_SQUEEZY_WEBHOOK_SECRET`,
`LEMON_SQUEEZY_STORE_ID`, `LEMON_SQUEEZY_PRO_VARIANT_IDS`,
`LEMON_SQUEEZY_PRO_MONTHLY_VARIANT_ID`, `LEMON_SQUEEZY_PRO_ANNUAL_VARIANT_ID`,
`LEMON_SQUEEZY_EXPECT_TEST_MODE`, `LEMON_SQUEEZY_CHECKOUT_HOST`,
`MONEIRO_APP_URL`, `MONEIRO_ALLOWED_ORIGINS`) was configured as a remote
Supabase secret before any of the three functions was ever exercised for
real — never a repository file, never a committed `.env`, never displayed or
logged anywhere, including in this document. Configuration is fail-closed
throughout: every handler checks its own full set of required values before
doing anything else, and returns a generic `500` (never a hint about which
value is missing) if any one of them is absent or malformed.

## Etapa 6B.3b — runtime verification (fail-closed, before any real traffic)

Before any authenticated request was ever sent, all three functions were
confirmed to fail closed correctly against unauthenticated/unsigned probes,
with zero database effect:

- `checkout-create`/`portal-link` without an `Authorization` header: rejected
  at the platform gateway (`401`, generic body) before the function's own
  code ever runs — `verify_jwt = true` doing exactly its job.
- `lemon-squeezy-webhook` without a valid `X-Signature`: rejected by the
  function's own handler (`401`, generic body) once its required secret was
  configured — confirmed to be genuinely fail-closed on the *signature*
  specifically (as opposed to the earlier, weaker "secret entirely missing"
  state, which fails closed even sooner, at config-validation time, with the
  same generic response).
- `subscription_webhook_events` row count, checked immediately before and
  after every probe: unchanged in every case — no probe, successful or
  rejected, ever leaves a trace.

Test Mode is enforced as a hard requirement, not a convenience: every
handler compares the payload's/environment's own test-mode signal against
`LEMON_SQUEEZY_EXPECT_TEST_MODE` and fails closed on any mismatch — a Live
Mode delivery to this deployment would be rejected outright, and vice versa.

## Etapa 6B.3c — first real end-to-end checkout (Monthly, Test Mode)

Full path proven with a genuine Lemon Squeezy Test Mode payment: household
owner, authenticated in the real deployed app → `checkout-create` → a real
Lemon Squeezy-hosted Test Mode checkout page (correct host, correct product,
correct price and interval, Test Mode banner visible, no trial at the time
of this run) → the official Lemon Squeezy test card → a genuinely
HMAC-signed `subscription_created` webhook delivery → the checkout intent
transitioned from `ready` to `consumed` (its `checkout_url` nulled) in the
same transaction as the new `billing_customers`/`subscriptions` rows →
`get_household_entitlements()` (called through the same authenticated path
the app itself uses, not a service-role shortcut) returned Pro with all six
limits unlimited.

**Operational issue encountered and resolved**: the first delivery attempts
were rejected with `401` — the webhook signing secret configured on the
Lemon Squeezy side did not match the one configured as the
`LEMON_SQUEEZY_WEBHOOK_SECRET` Supabase secret (a manual entry mismatch, not
a code defect). Corrected manually in both places; a subsequent delivery of
the same event succeeded (`200`, applied) with zero duplicate side effects —
idempotency held throughout the failed attempts, which left no partial
ledger row (exactly the documented fail-closed contract for a missing/wrong
secret). No project reference, customer id, subscription id, household id,
email, or checkout/portal URL is recorded anywhere in this account.

## Etapa 6B.3d — Pro plan title fix and no-trial policy

The Settings → Plan section's limits title stayed hardcoded to "Free plan
limits" even once a household was Pro — fixed to show "Pro plan benefits"
(and the Romanian equivalent) instead, through the existing i18n namespace,
with the Free title unchanged. See "No provider trial (Etapa 6B.3d
decision)" above (under 6B.2) for the accompanying product decision — Free
is Moneiro's own permanent evaluation tier, Pro checkouts never carry a
provider-side trial, and `on_trial` stays fully supported defensively at
every layer without ever being the commercial offer shown in the UI.
Committed as `0c0e54f` (`fix(billing): clarify Pro plan benefits and
no-trial policy`).

## Etapa 6B.3e — Annual checkout (Test Mode) and Customer Portal

A second, fully independent household (separate account, separate
`billing_customers` row, separate `subscriptions` row — zero shared
identifiers with the Monthly household from 6B.3c) ran the identical
end-to-end path on the **Annual** variant: real Test Mode checkout, no
trial, correct base price and interval, a genuinely signed
`subscription_created` **and** `subscription_payment_success` webhook, both
applied, `status = active` (not `on_trial`), Pro with all six limits
unlimited. Tenant isolation was verified explicitly — nothing about the
Annual household's checkout intent, customer, or subscription ever
referenced the Monthly household, and vice versa.

`portal-link` was then exercised as the Annual household's owner: the
function itself returned `200` with a URL that passed every one of its own
server-side checks (host, `https`, no embedded credentials, JSON:API
structure from the provider) — proven indirectly but conclusively, since
`PlanSection.tsx` only ever navigates the browser on that exact success
path, never on an error. The browser correctly opened the approved host.
**External blocker, not a Moneiro defect**: Lemon Squeezy's own hosted
Customer Portal page then refused with a store-activation-style message
("This store has not been activated" / "forbidden") — a gate on the
Customer Portal *feature* specifically inside Lemon Squeezy Test Mode,
distinct from Checkout (which works end-to-end).

**Status**: checkout — Monthly and Annual — **COMPLETE**. Customer Portal —
**RETEST PENDING STORE ACTIVATION** (external, Lemon Squeezy-side; no
Moneiro code or configuration change is implicated).

## Etapa 6C.1 — downgrade lifecycle (verified end-to-end, real remote data)

Using the Monthly household from 6B.3c, exercised entirely through real
Lemon Squeezy Test Mode actions (never a synthetic/local webhook) and the
real deployed app UI:

- **Cancel at period end** (Lemon Squeezy's own "Cancel subscription",
  *without* "Cancel immediately"): the real `subscription_cancelled` webhook
  applied; the household stayed **Pro** through its grace period
  (`status = cancelled`, `ends_at` in the future, `access_revoked_at` still
  `null`) — exactly the documented status-mapping matrix behavior, verified
  against the real `get_household_entitlements()` call, not inferred.
- **A stale simulated `subscription_expired`** (sent via Lemon Squeezy's own
  "Simulate event" feature, before the real expiry) was **correctly ignored
  as out-of-order** — its own `updated_at` was not newer than the subscription's
  already-stored `provider_updated_at`, so `process_lemon_squeezy_webhook()`
  took the documented `ignored_out_of_order` branch: the ledger claim
  persisted (idempotency), but the subscription's status/plan were left
  completely untouched. This is the out-of-order guard (already documented
  above under 6B.1) proven against a real provider delivery, not just the
  pgTAP suite.
- **Real expiration** (subscription resumed, then genuinely cancelled
  immediately in Lemon Squeezy, producing a fresh, current
  `provider_updated_at`): the real `subscription_expired` webhook applied,
  and the household genuinely transitioned to **Free** —
  `get_household_entitlements()` confirmed `plan: "free"` with all six
  limits at their exact documented Free values.
- **Data preservation and enforcement, all proven against real data, not
  assumption**: every pre-existing financial account survived the downgrade
  untouched (none deleted, none auto-archived); creating a new account past
  the Free limit was correctly blocked by the existing 6A.3a enforcement
  trigger, surfacing the same `PlanLimitDialog` UI Free users already see;
  editing and archiving an already-active account remained fully permitted
  post-downgrade, per the documented downgrade rule (6A.1); a second,
  fully separate household (the Annual one from 6B.3e) was confirmed
  untouched by every single one of the above operations, at every step.

No QA account name, email, or ephemeral test timestamp is recorded in this
document — only the verified behavioral contract.

## Etapa 6C.2 — payment/refund lifecycle

**Local contract — implemented and fully tested** (unchanged since 6B.1; see
"Refund invariant" above): a partial refund never revokes access; a full
refund revokes access (`access_revoked_at`/`access_revoked_reason='refund'`)
only when its own invoice timestamp is not older than the most recently
accepted payment; an out-of-order (stale) refund of an already-superseded
invoice can never re-revoke a newer accepted payment; any subsequent
accepted payment always clears a standing revocation. Covered by
`supabase/tests/billing_webhook.test.sql` and
`src/features/billing/webhookHandler.test.ts`.

**Remote retest — blocked externally before reaching Moneiro at all**: a
real Partial Refund attempt (Lemon Squeezy Test Mode, against the Annual
household's own invoice) was rejected directly by the Lemon Squeezy
dashboard itself ("There was a problem refunding this payment. Please
contact support.") — confirmed, read-only, that **zero webhook delivery and
zero local database mutation of any kind** resulted from the attempt; the
Annual subscription and its Pro entitlement were verified unchanged
afterward. Full Refund was deliberately never attempted, since Partial
Refund itself never reached a state where retrying it would be meaningful.

**Status: RETEST PENDING LEMON SQUEEZY SUPPORT/STORE ACTIVATION.** The
remote refund lifecycle is **not** presented as verified — only the local
contract is. This is tracked as an external blocker, not a code gap.

## External retest checklist (execute only after Lemon Squeezy confirms store/portal activation)

1. Retest Customer Portal (6B.3e) — confirm the hosted portal actually
   renders instead of the store-activation gate.
2. Retest Partial Refund (6C.2) — confirm it now reaches Moneiro as a real
   webhook delivery.
3. Verify the household stays Pro/unlimited, unchanged, after the partial
   refund (per the documented "partial refund never revokes" contract).
4. **Only after separate, explicit human approval**, retest Full Refund.
5. Verify `access_revoked_at`/`access_revoked_reason` are set correctly and
   that the household genuinely downgrades to Free, with all prior financial
   data still intact and editable/archivable exactly as in 6C.1.
6. Every one of the above stays in **Test Mode** — Live Mode requires its
   own separate, explicit authorization and is not covered by this
   checklist.

## Etapa 12B.5 — Live Mode activation blocker (Lemon Squeezy residency), Paddle exploration — **UNRESOLVED, NO MIGRATION DECISION**

**Status: Lemon Squeezy Live Mode activation for this store is currently
blocked. Lemon Squeezy has communicated that Live Mode is unavailable
because of the account's country of residence (Moldova) — a statement
that appears to contradict Lemon Squeezy's own public list of supported
countries, which includes Moldova. This contradiction has not been
resolved; a separate dispute/clarification with Lemon Squeezy is pending
and outstanding as of this entry. Independently, and not as a reaction to
this specific blocker being confirmed as permanent, exploratory onboarding
with Paddle (an alternative merchant-of-record provider) has begun.
**No decision to migrate billing providers has been made.** This entry
records the blocker and the exploratory state — it authorizes nothing.**

### What this means for Etapa 12B

Every Edge Function, secret, and database column that is Lemon-Squeezy-
specific (`checkout-create`, `portal-link`, `lemon-squeezy-webhook`;
`LEMON_SQUEEZY_*` secrets; `billing_customers.ls_customer_id`,
`subscriptions.ls_subscription_id`, and similar already-migrated schema —
see `docs/security.md` for the full production migration record) stays
exactly as built and **is not deployed to `moneiro-prod`** while this
blocker is open. Every function and secret independent of the billing
provider (`fx-rates`, `export-household`, `account-deletion-status`,
`delete-account`, and their three custom non-billing secrets) has already
been deployed — full detail: `docs/security.md` § 5S.27.

### What is explicitly not decided or authorized by this entry

- Whether Moneiro ultimately stays on Lemon Squeezy (pending the
  residency dispute's outcome) or migrates to Paddle.
- Any Paddle integration code, Paddle secrets, or a Paddle-equivalent
  Edge Function — none exist; Paddle involvement to date is account/
  onboarding exploration only, outside this codebase.
- Any Lemon Squeezy Live Mode activation, charge, or store configuration
  change.
- A timeline for resolution — the dispute's outcome is outside this
  project's control.

### Why this belongs in this document, not just the roadmap

This is a billing-provider-specific blocker, not a generic launch
blocker — `docs/launch-roadmap.md` Decision log #9 (Lemon Squeezy Live
Mode activation timing) is updated to point here for the detail, per
this document's own existing role as the authoritative source for every
billing-provider fact in this project.
