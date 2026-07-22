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
- **Household base currency:** `households.base_currency` (valid ISO 4217).
  `ensure_personal_setup()` initializes it from the caller's completed profile —
  no invented fallback. It may be set once (null → value) but **cannot change
  once transactions exist** (`guard_base_currency_change` trigger), so historical
  base amounts stay coherent.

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

## Advisor status (known/accepted)

- `auth_leaked_password_protection` (WARN) — a Dashboard Auth toggle.
- `unused_index` (INFO) — the database is new and has no traffic yet; indexes are
  intentionally kept.

No `unindexed_foreign_keys` and no RLS advisories remain.
