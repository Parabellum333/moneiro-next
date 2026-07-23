# Moneiro — "Safe to spend" (bani disponibili)

A transparent estimate of how much a household can spend now without touching
money earmarked for budgets or upcoming recurring bills. Implemented as a pure,
tested function (`src/features/planning/safeToSpend.ts`) with **exact BigInt
decimal money** — never `Number`/`parseFloat`/IEEE-754. Dates are `date` values
(local calendar days, no time zone).

## Inputs

- `accounts` with balance, currency, `is_liability`, `is_archived`,
  `available_for_spending`.
- `nextIncomeDueDate` — the first **open** income occurrence with
  `due_date >= today`, or null.
- `budgetReserves` — `{category_id, month, planned, spent_cleared, spent_pending}`
  for the **active** budget periods in range.
- `recurringBills` — open (planned/overdue) **expense** occurrences.

## Formula

```
safe to spend = available balance
              − budget reserves
              − recurring bills not covered by the budget
```

### A. Available balance

Sum of balances of accounts that are **active, asset (not liability),
`available_for_spending = true`, and in `household.base_currency`**. Accounts in
another currency are **excluded** (no invented FX) and reported as a warning.

### B. Horizon

The first open income occurrence due on/after today. If there is none, the
**next 30 days** are used and this is shown. Future income is **not** added
until it is confirmed/paid.

### C. Budget reserves

For each `(category, month)` in the horizon:

```
reserve = max(planned − spent_cleared − spent_pending, 0)
```

The account balance already reflects pending transactions, so `spent_pending`
is subtracted here (not a second time).

### D. Recurring bills

All open expense occurrences (planned/overdue) up to the horizon. To avoid
double-counting against the budget, per `(category, month)`:

- if the bills exceed the category's reserve, subtract only the **excess**
  (`max(bills − reserve, 0)`);
- if they fit within the reserve, subtract nothing extra (the reserve already
  covers them);
- bills **without a category** are subtracted in full;
- **overdue** bills are treated as obligations (still subtracted);
- bills in another currency (no valid conversion) are **excluded** and reported
  as a warning.

### E. Result

```
raw = available balance − budget reserves − uncovered bills
```

If `raw` is negative, we **never invent a positive number**: the result shown is
`0`, and the real shortfall is shown separately as the **deficit**.

## Presentation (Today)

When the user has real data, `/app/today` shows: safe-to-spend amount, the
calculation period, the next estimated income, up to 3 upcoming payments, an
overdue-bills warning, and a **"See the calculation"** breakdown (eligible
balances, reserved for budgets, uncovered bills, result, deficit, and the
excluded items with reasons). When pieces are missing, it shows real CTAs
(select spendable accounts, add a recurring income, create the budget, add
recurring bills). A brand-new user keeps the existing onboarding.
