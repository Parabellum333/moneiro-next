# Moneiro — recurring, budgets & debt (foundation)

Stage 3B.1. All money is PostgreSQL `numeric` and decimal strings in TypeScript
(never `Number`/`parseFloat`/IEEE-754). Financial dates are `date` (local
calendar days, no time zone). Every table has RLS `TO authenticated` with
membership/ownership checks (`viewer` is read-only), no `anon`, no `DELETE`
(archive instead), immutable `household_id`, and same-household composite FKs.
Functions are `SECURITY INVOKER`, `search_path=''`, not executable by
`anon`/`public`.

## Planning surface state contract (Gate 32)

Overview, Recurring, Budget, Debts, Goals and Savings distinguish initial
loading, successful empty data and dependency failure. Every recoverable read
failure has a real Retry action; a failed supporting query no longer collapses
into an empty or silently partial planning view. Derived summaries are withheld
when required dependencies fail. These UI-state changes do not alter any formula,
write permission, role rule, query boundary or financial result.

## Recurring rules & occurrences

- `recurring_rules`: `expense` / `income` / `transfer`, with the same currency
  and same-household composite FKs as `transactions` (account/category/to_account
  must match the rule's household and currency). Frequencies: `weekly`,
  `biweekly`, `monthly`, `quarterly`, `yearly`. Fields: `start_date`, optional
  `end_date`, `next_due_date`, and `status` (`active` / `suspended` / `archived`).
- `recurring_occurrences`: one per due date, **`UNIQUE(rule_id, due_date)`** so
  generation is idempotent. Status: `planned` / `paid` / `skipped` / `overdue`
  (overdue is derived in the app from a past `due_date` on a `planned`
  occurrence). A paid occurrence **must** link a `transaction` in the same
  household (`recurring_occurrences_paid_shape` + composite FK); others must not.
- `generate_occurrences(rule, until)` inserts planned occurrences up to a date,
  idempotently (`ON CONFLICT DO NOTHING`), and advances `next_due_date`.
  - **Short months are deterministic:** month/quarter/year steps use PostgreSQL
    month-interval arithmetic, which clamps a start day beyond a month's length
    to that month's last day. E.g. a rule starting **Jan 31** produces
    **Feb 28** (or 29 in a leap year), **Mar 31**, **Apr 30**, …
- `mark_occurrence_paid(occurrence, paid_date?)` **atomically** creates a real
  transaction from the rule (with **`source = 'recurring'`**) and links it. It
  is only ever called on explicit user confirmation. It is **concurrency-safe
  and idempotent**:
  - it takes `SELECT … FOR UPDATE` on the occurrence **and** the rule (so the
    rule cannot be edited mid-payment);
  - `planned`/`overdue` → becomes `paid`;
  - an already-`paid` occurrence returns its **existing** `transaction_id` — it
    never creates a second transaction;
  - a `skipped` occurrence is refused until it is explicitly restored;
  - a partial `UNIQUE(transaction_id) WHERE transaction_id IS NOT NULL` backs
    this up, so two concurrent calls can never create two transactions.
- `mark_occurrence_skipped(occurrence)` also takes `FOR UPDATE`:
  `planned`/`overdue` → `skipped`; `skipped` is idempotent; `paid` is refused.
  It cannot race `mark_occurrence_paid` into an inconsistent state (both take the
  same row lock). No cron and no notifications in this stage.
- **`next_due_date`** reflects the earliest still-open occurrence (`planned` or
  `overdue`) and is refreshed after generate / paid / skipped. It may be **NULL**
  when nothing open exists (it never keeps an already-paid date). A future UI
  generates a horizon before reading the next due date.
- **Provenance:** `transactions.source` includes `recurring`; manual
  transactions keep their existing source.

## Budgets

- `budget_periods`: monthly, `month` is the first day of the month, exactly one
  **active** budget per household+month (partial unique index). The budget
  **currency equals the household base currency**, enforced by a composite FK to
  `households(id, base_currency)`.
- `budget_allocations`: planned amount per category, `UNIQUE(period_id,
  category_id)`.
- `budget_progress` (a `security_invoker` view): `planned`, `spent_cleared`,
  `spent_pending`, `remaining`, `unconverted_count`. Spending is derived from
  **real, non-archived `expense` transactions** in the base currency; transfers
  and income are **not** budget spending. **Cleared and pending are separate.**
  Transactions without a valid base conversion (`base_amount is null`, i.e. a
  different currency and no FX) are **not summed** — they are reported as
  `unconverted_count`. No rollover in this stage. No invented exchange rates.

## Planning lifecycle symmetry (Gate 24)

- Goals and recurring rules archive only through authenticated `SECURITY
  INVOKER` RPCs. Each stores its exact pre-archive state (`active`, `paused` or
  `completed` for goals; `active` or `suspended` for rules), so Restore never
  guesses or silently reactivates a previously paused row. Legacy archived rows
  without provenance remain non-restorable.
- Budget periods use paired Archive/Restore RPCs. Restore returns the same
  period to `active` only when no active period already occupies that household
  and month. Allocations under an archived period are read-only.
- Virtual-reserve and savings-interest events have paired parent-owned verbs.
  Reserve changes re-check non-negative goal/account reserves and the current
  account balance. Interest changes flip the event and every owned transaction
  leg atomically and refuse split states or an archived savings account.
- Archived reserve and interest rows remain visible in the existing bounded
  keyset histories; whole-ledger summaries continue to exclude them.
- Direct archive-state writes and edits to archived rows are refused. Owner,
  admin and member roles retain writes; viewer, outsider and anon remain
  read-only/denied under the existing RLS contract.

## Debt

- `debt_details` is **1:1** with an existing liability account
  (`UNIQUE(account_id)`); the account must be a liability and in the same
  household (composite FK + `check_debt_account` trigger). The **debt currency
  is the account's currency — never duplicated**, and the **balance is the
  account balance — never duplicated**. Payments are ordinary **transfers to the
  liability account**; there is no separate payments table.
- Fields: optional `creditor`, optional `initial_principal`, exact `apr`
  (`numeric(9,6)`), `min_payment`, `due_day`, `statement_day`, `start_date`,
  optional `strategy` (`minimum` / `snowball` / `avalanche`), `is_archived`.
- **Payoff estimation** (`src/features/planning/debtPayoff.ts`) uses exact
  BigInt decimal math (scale 4 for money, 6 for the rate), never floats:
  - `apr = 0` → months = `ceil(balance / payment)`, zero interest.
  - Already paid off (`owed ≤ 0`) → `0` months.
  - Payment `≤` monthly interest → does not pay off (`payment_below_interest`).
  - Non-positive payment → `invalid_payment`.
  - Otherwise it amortizes month by month (safety cap 1200 months) and returns
    the month count and total interest.
  - `snowball` orders debts by smallest balance first; `avalanche` by highest
    APR first; both break ties by id (deterministic).
  - Every result carries stated **assumptions** and is explicitly **an estimate,
    not financial advice**.

## Category correctness (database-enforced)

Enforced by strong composite foreign keys to `categories(id, kind)`, not by UI
validation, and always within the same household:

- a **budget allocation** may use only an **expense** category (a pinned
  `category_kind = 'expense'` helper column + composite FK);
- a recurring **income** rule may use only an **income** category, an
  **expense** rule only an **expense** category (a `category_kind` column kept in
  sync by a trigger + composite FK);
- a **transfer** rule keeps `category_id` NULL.

## Multicurrency

- Recurring rules keep the account's currency. Budgets are exclusively in
  `households.base_currency`. Debts stay in the account's currency. Values are
  never aggregated across currencies without a valid `base_amount` — unconverted
  amounts are reported separately, never invented.

## Safe to spend

The "safe to spend" calculation that consumes budgets, recurring bills and
spendable account balances is documented separately in
[safe-to-spend.md](./safe-to-spend.md). `accounts.available_for_spending`
(NOT NULL, eligible asset types only, enforced by a CHECK + trigger, exposed on
`account_balances`) selects which balances count.

## Future FX

Until an FX service exists, a transaction in a currency other than the household
base has no `exchange_rate`/`base_amount`. A future FX service will supply
**validated rates through a controlled, audited path** — never client-provided
or invented values — after which base conversions (and cross-currency budget
inclusion) can be filled in.


## Reading a debt's payment history (Gate 10-b)

The payment history is **paginated per debt**, and every figure derived from
more than one page comes from the database.

### The list

`list_debt_payments_page(household, debt_account, limit, cursor…)` returns one
keyset page of ONE debt account's payments, newest first.

- **Page size 20**, normalised and capped at 100 by the database, so the client
  and the server agree by construction rather than by comment.
- **`limit + 1`**: the extra row is a sentinel proving more history exists. It
  is dropped before the rows are returned, which keeps `isTruncated` measured
  rather than guessed. There is no total count anywhere — an exact total would
  be a second scan for a number that is stale the moment a payment lands.
- **The cursor is a position, not a string**: `(payment_date, created_at, id)`,
  all three or none. A partial cursor is refused with `22023` instead of
  silently degrading to a weaker comparison. `payment_date` is a DATE and the
  payment RPCs record several payments against one debt on one day, so the
  tiebreakers are load-bearing, not defensive.
- **Reversed (archived) payments are excluded IN THE QUERY**, not after the
  limit. That is what the history has always shown; filtering after the limit
  would produce pages that render three rows next to a "Load more" button.
  Surfacing or restoring them is Gate 11's work.
- **`Load more` is an explicit control.** Never infinite scroll: a request must
  not fire because someone happened to scroll, and a failure must be retryable
  where it happened.

### The totals

`summarize_debt_payments(household, debt_account)` computes what has actually
been paid over the WHOLE history — principal, interest, fee, total, the
debt-currency principal, the fulfilled-instalment count, and the live and
reversed payment counts.

It exists because the contract page states these as fact and feeds the
fulfilled-instalment count into the amortization schedule as `paidInstallments`.
Summing a loaded page would print the first twenty payments as the total ever
paid, and mark the wrong instalments settled (finding F-10-2).

**Mixed currencies.** A RON loan can be paid from a EUR account, so the
source-side amounts are not always addable. The database reports
`source_currency_count` and names `source_currency` only when there is exactly
one. When there is more than one the interface says so and shows
`principal_paid_debt`, which is always in the debt's own currency and therefore
always a single honest figure. Lei are never added to euros under one label.

### What does NOT come from the payment history

Payoff strategy, the amortization terms and the repayment progress bar derive
from the **account balance**, the **APR** and the **contract**, never from the
payment list. `estimatePayoff` takes `{owed, apr, monthlyPayment}` and
`orderDebts` takes `{id, owed, apr}`, where `owed` is
`owedFromBalance(account.balance)`. This is why pagination could not affect
them, and it must stay that way.

### Rendering bounds

The amortization schedule renders 24 instalments at a time (two years of monthly
payments) and adds 24 per press. This bounds RENDERING ONLY: the schedule is
generated in full and every derived figure — total interest, payoff date, the
prepayment simulation — is computed over all of it. The line beneath the table
states how many rows of how many are on screen, so "24" is never read as the
length of the loan.
