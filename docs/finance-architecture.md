# Moneiro — finance architecture & invariants

This document records the invariants the database enforces for the finance core.
They are guaranteed by constraints, foreign keys and triggers — not by the UI or
RLS alone.

## Tenancy

- Every financial row belongs to a **household**. A user reaches data only
  through `household_members` (RLS `TO authenticated`, membership/ownership
  checks, `(select auth.uid())`). `anon` has no access; no `DELETE` from the
  browser; no `SECURITY DEFINER`.
- **Structural isolation (not just RLS):** on `transactions`, composite foreign
  keys guarantee the referenced rows share the transaction's household:
  - `(account_id, household_id) → accounts(id, household_id)`
  - `(to_account_id, household_id) → accounts(id, household_id)`
  - `(category_id, household_id) → categories(id, household_id)`
- **Tenant identifiers are immutable:** a trigger blocks changing
  `household_id` on `accounts`, `categories` and `transactions` via `UPDATE`.
  Combined with the composite FKs, an id can never be moved to another tenant.

## Currencies

- **Account currency match:** `transactions.currency` must equal the account's
  currency, enforced by `(account_id, currency) → accounts(id, currency)`. For
  transfers, `(to_account_id, to_currency) → accounts(id, currency)` enforces
  the destination leg. An account's currency therefore cannot change once it has
  transactions (the FK blocks it); the UI locks the currency field on edit.
- **Household base currency:** `households.base_currency` is **`NOT NULL`** and
  valid ISO 4217. `ensure_personal_setup()` sets it from the caller's **complete**
  profile and **refuses to create a household** if the profile is incomplete
  (any of `country_code`, `fiscal_residence_country_code`, `locale`,
  `base_currency`, `timezone` is null) — no invented fallback. A profile that has
  `onboarding_completed = true` must have all those fields set
  (`profiles_onboarding_complete_fields` check).
- **Base currency is stable:** `guard_base_currency_change` blocks **any** change
  to `base_currency` once the household has transactions (including a defensive
  null → value case), so historical base amounts stay coherent.
- **No transactions without a base:** `set_transaction_rates` refuses to record a
  transaction if the household has no base currency.

## Rates (two distinct meanings)

- `exchange_rate` — **original currency → household base currency**. Set by the
  `set_transaction_rates` trigger: `1` with `base_amount = amount` when the
  transaction currency equals the base; otherwise both are left `NULL` (no
  external/invented FX yet).
- `transfer_exchange_rate` — **source account currency → destination account
  currency**, computed exactly as `to_amount / amount` for transfers. It never
  touches `exchange_rate`. A transfer keeps both legs' amounts plus this rate in
  a single atomic row.

## Assets & liabilities

- **Asset:** `cash`, `checking`, `savings`, `investment`, `ewallet`.
- **Liability:** `card`, `loan`.
- **`other`:** the user chooses (`is_liability`).
- `set_account_liability` normalizes `is_liability` for the fixed types; a check
  constraint enforces the mapping.
- **Signs:** a liability's balance is **negative** (money owed). So a card
  expense lowers the balance (more debt) and lowers net worth; paying the card
  by transfer moves money out of an asset and into the card (raising its
  balance toward zero), leaving net worth unchanged. **Net worth = sum of signed
  balances** of accounts with `include_in_net_worth = true`, per currency. The UI
  may present a liability as a positive "amount owed", but internal calculations
  stay signed.
- `account_balances` (a `security_invoker` view) derives each account's balance
  in its own currency and exposes `is_liability` and `include_in_net_worth`.

## Splits (prepared, locked)

- `transaction_splits` exists for future split transactions. Until they are
  implemented atomically and validated, `authenticated` has **only `SELECT`**
  (INSERT/UPDATE revoked, RLS SELECT kept) so no invalid split can be created.
- **Future invariant (to enforce when splits ship):** the sum of a
  transaction's splits equals the transaction amount, and every split category
  belongs to the same household.

## Functions

All finance functions are `SECURITY INVOKER` with `set search_path = ''` and are
not executable by `anon`/`public` (trigger functions are executable by nobody;
`ensure_personal_setup` is granted only to `authenticated`).

## Planning (recurring, budgets, debts)

The planning foundation (recurring rules & occurrences, monthly budgets, debt
details) builds on these same invariants — same-household composite FKs, RLS
`TO authenticated` with viewer-read-only, no anon, no DELETE, `SECURITY INVOKER`
functions. See [recurring-budget-debt.md](./recurring-budget-debt.md) for the
full model and its invariants.

## Reports

Migration `20260824180700_report_summary_contracts` exposes three authenticated
read-only summaries for the Reports surface:

- cash flow is grouped by day, original transaction currency and explicit
  pending/cleared status; it includes only active income/expense rows;
- spending is grouped by current category identity, original currency and
  status, with transaction counts and first/last source dates;
- net worth is an end-of-day series over current active accounts marked
  `include_in_net_worth`, using the exact signed effects from
  `account_balances`: initial balance, income, adjustment, negative expense,
  negative transfer source and positive transfer destination.

All three contracts are `SECURITY INVOKER`, keep RLS authoritative, deny
anonymous/public execution, validate ISO-shaped currency filters, and cap an
inclusive date interval at 366 days. PostgreSQL numerics are returned as text;
no `base_amount`, exchange rate, provider FX, or cross-currency total is used.
Two partial covering indexes support the bounded transaction scans. Gate 28's
Reports surface consumes only these bounded rows: Simple and Advanced share the
same dataset, while Advanced adds filters and an equal-length previous-period
comparison. The owner-only explicit workbook exports Summary, Cash Flow,
Categories and Net Worth with exact decimal money as text. No spreadsheet
formula, FX conversion, mixed-currency aggregate or alternate financial formula
is used.

## Moneiro AI deterministic explanation layer

Gate 29 adds a read-only explanation boundary over existing authoritative
outputs; it does not add a financial engine. Its five source families are the
existing Safe-to-Spend result, Today overdue classification, Reports cash-flow
summary, budget-progress rows and debt amortization result.

The layer copies exact decimal strings and source metadata. It never parses or
adds money, derives a new date/status, converts currencies, combines currencies,
or replaces the underlying calculation. Multiple currencies remain separate;
foreign/unconverted rows and estimated debt schedules are disclosed as
uncertainties. An absent, loading, failed, offline or structurally incomplete
source yields an unavailable result with no fallback facts. Provider, network,
writes, suggestions and executable actions are absent.

Gate 30 renders that same contract at the unflagged `/app/ai` route. Exactly
five preset questions select the existing source adapters; there is no
free-form input or second calculation path. Safe-to-Spend and overdue adapters
disable recurring-occurrence generation and require an already complete shared
horizon. Cash flow stays grouped by original currency, budget rows preserve
source amounts, and debt interest uses the existing bounded rate history and
contract schedule. Every unavailable source remains fact-free and links back to
the authoritative product view.

## Billing & entitlements (Free/Pro)

Household-scoped billing (Lemon Squeezy) builds on the same tenancy
invariants — a structural composite FK ties each subscription to its
household's billing customer, `household_id` is immutable, RLS denies
`anon`/`authenticated` entirely (writes are `service_role`-only), and the one
`SECURITY DEFINER` exception in this schema exists solely to give an
authenticated household member a safe, server-authoritative read of their
own entitlements. See [billing-architecture.md](./billing-architecture.md)
for the full model.

## Advisor status (known/accepted)

- `auth_leaked_password_protection` (WARN) — a Dashboard Auth toggle.
- `unused_index` (INFO) — the database is new and has no traffic yet; indexes are
  intentionally kept.

No `unindexed_foreign_keys` and no RLS advisories remain.
