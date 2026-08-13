# Moneiro — "Safe to spend" (bani disponibili)

A transparent estimate of how much a household can spend now without touching
money earmarked for budgets, upcoming recurring bills, scheduled debt
instalments, or reservations toward savings goals. Implemented as a pure,
tested function (`computeSafeToSpend`, `src/features/planning/safeToSpend.ts`)
with **exact BigInt decimal money** — never `Number`/`parseFloat`/IEEE-754.
Dates flowing into it are plain `YYYY-MM-DD` calendar-day strings, produced
before the pure function ever runs (see "Today and time zone" below) — the
formula itself never touches a clock or a time zone.

**Doc note (Premium 1.0 Gate 1)**: this document previously described an
earlier, simpler version of the formula (available balance minus budget
reserves minus uncovered bills only). The real implementation subtracts three
further factors — scheduled debt instalments, goal reservations, and planned
contributions — which are documented below for the first time to match
`safeToSpend.ts` and `safeToSpend.test.ts` exactly.

## Inputs

- `accounts` with balance, currency, `is_liability`, `is_archived`,
  `available_for_spending`.
- `nextIncomeDueDate` — the first **open** income occurrence with
  `due_date >= today`, or null.
- `budgetReserves` — `{category_id, month, planned, spent_cleared, spent_pending}`
  for the **active** budget periods in range.
- `recurringBills` — open (planned/overdue) **expense** occurrences.
- `scheduledDebtPayments` — each open debt's `next_payment_date` +
  `scheduled_payment` (the contractual instalment only — extra/prepayments are
  never treated as an obligation, and estimated interest is never counted as a
  spent expense).
- `virtualReserves` — per-account totals reserved toward savings goals.
- `plannedContributions` — open (planned/overdue) recurring **transfer**
  occurrences whose rule opted into Safe-to-Spend
  (`include_in_safe_to_spend`), via `plannedContributionsFor()`.

## Formula

```
safe to spend = available balance
              − budget reserves
              − recurring bills not covered by the budget
              − scheduled debt instalments due in the horizon
              − goal reservations (capped per account)
              − planned contribution obligations in the horizon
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

### E. Scheduled debt instalments

Every open debt whose `next_payment_date` falls within the horizon subtracts
its contractual `scheduled_payment`, in the debt account's own currency. Only
the instalment counts — a lump-sum extra payment is not an obligation, and no
interest is estimated or subtracted here. Once a payment advances
`next_payment_date` past the horizon, it stops counting. Debts in another
currency are **excluded** (no invented FX) and reported as a warning.

### F. Goal reservations

Virtual per-account reservation totals toward savings goals reduce spendable
money, **capped at the account's own balance** — a reservation can never push
an account below zero. Any reservation amount beyond an account's balance is
surfaced separately as a **coverage shortfall** (`reservationsUncovered`)
instead of inventing a deduction that doesn't exist. Reservations tied to a
foreign-currency account are excluded and reported as a warning.

### G. Planned contributions

Open (planned/overdue) recurring **transfer** occurrences due within the
horizon, but only for rules the household explicitly opted in to
Safe-to-Spend (`include_in_safe_to_spend`). A transfer that has already been
paid becomes a real transaction and is reflected in the account balance
instead — it is never counted here again (no double count). Contributions in
another currency are excluded and reported as a warning.

### H. Result

```
raw = available balance
    − budget reserves − uncovered bills
    − scheduled debt instalments − goal reservations − planned contributions
```

If `raw` is negative, we **never invent a positive number**: the result shown is
`0`, and the real shortfall is shown separately as the **deficit**.

## Today and time zone (Premium 1.0 Gate 1)

`today` (the `YYYY-MM-DD` anchor for the horizon, the budget-reserve month
range, and every due-date comparison above) is computed **once**, before
`computeSafeToSpend` runs, by `todayISO()`
(`src/lib/regions/timezones.ts` as of Premium 1.0 Gate 1d — see
[`docs/date-time-contract.md`](./date-time-contract.md) for the full
app-wide contract) — never inside the pure formula itself, which only ever
compares the strings it's given.

- **Primary source**: the household's own stored `profiles.timezone` (an
  IANA zone, set once during onboarding and editable in Settings) —
  deliberately the household's chosen *reporting* day, not necessarily
  wherever a given device physically is right now. `useSafeToSpend()` reads
  it via `useProfileToday()` (`src/features/profile/useProfileToday.ts`),
  which composes `useProfile()` with `todayISO(profile.data?.timezone)`.
- **Fallback**: while the profile is still loading, or for the rare legacy
  row with no stored timezone, `todayISO()` falls back to the browser's own
  resolved zone (`detectTimeZone()`, the same helper onboarding's own
  timezone field already defaults to) — a real IANA zone, never a silent UTC
  guess.
- **Last resort**: only if computing the calendar day in a zone genuinely
  fails (a corrupted/invalid stored IANA string) does this fall back one
  step further, first to the browser zone, then to UTC — purely a technical
  safety net, not the everyday path.
- **Consistency within the flow**: `useEnsureHorizon()` (which pre-generates
  recurring occurrences up to `today + N days`) receives this exact same
  `today` value explicitly from `useSafeToSpend()`, rather than computing its
  own — so the horizon used to generate occurrences and the horizon used to
  evaluate them are always the same calendar day, never two independently
  rounded values.
- **Known limitation, not fixed by this gate**: `today` is recomputed on
  every render, but nothing forces a re-render purely because midnight has
  passed in the household's zone. If the app is left open and completely
  idle across that boundary, the displayed Safe-to-Spend figure will not
  self-correct until *something else* triggers a re-render (navigation, a
  query refetch, window focus, etc.) — it is not silently wrong forever, just
  not proactively refreshed. Adding a timer/poll for this is a deliberate,
  separate decision, not part of this gate.

## Presentation (Today)

When the user has real data, `/app/today` shows: safe-to-spend amount, the
calculation period, the next estimated income, up to 3 upcoming payments, a
deficit warning, an overdue-bills warning, a variable-rate-debt-due note, a
reservations-uncovered warning, and a **"See the calculation"** breakdown —
available balance, budget reserved, bills uncovered, scheduled debt
instalments, goal reservations, planned contributions, the result, the
deficit (if any), and the excluded items with reasons. When pieces are
missing, it shows real CTAs (select spendable accounts, add a recurring
income, create the budget, add recurring bills). A brand-new user keeps the
existing onboarding.
