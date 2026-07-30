# Moneiro — billing & Free/Pro entitlements (foundation)

Etapa 6A.1 (architecture audit) / 6A.2 (local schema). Household-scoped,
Lemon Squeezy as Merchant of Record. **This stage is local-only**: no Edge
Function exists yet, no Lemon Squeezy account was accessed, and no existing
feature (accounts, budgets, recurring rules, goals, statement imports,
receipt OCR) is gated yet — see [security.md](./security.md) once the
webhook/checkout Edge Functions ship for their own hardening record.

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
(`null` = unlimited). **No gate is wired to any feature yet** — that is
6A.3's scope. Existing data is never deleted or made read-only by this
migration; downgrade behaviour (block new/creation past the limit, never
touch what already exists) is also 6A.3's scope to implement, though the
limits themselves already live here, server-side, so the client can never
manipulate them.

## What is explicitly out of scope here

No Edge Function (checkout, webhook, customer portal — 6B.1/6B.2). No Lemon
Squeezy SDK, env var, product id, or variant id. No UI change. No gate
enforcement on any existing feature (6A.3). No remote Supabase or Lemon
Squeezy access of any kind.
