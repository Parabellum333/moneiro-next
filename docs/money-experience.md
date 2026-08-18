# Money experience (Premium 1.0 — Gate 9a)

> **OWNER VISUAL APPROVED — 2026-08-18 — PREVIEW V2.**
> Built in Gate 9a, corrected in Gate 9a.1, approved and shipped in Gate 9a.2.

Money is the space for day-to-day money administration: the accounts you have,
and the transactions that move them.

Gate 9a delivers the **core**: a real Transactions tab with working search and
filters, an accounts list with a desktop master-detail, and clearer access to
the surfaces that already had their own routes. Statements, Statement Import,
Reconciliation, Debt Contracts, symmetric Archive/Restore and Simple/Advanced
are **not** in this lot — see "Gate 9b backlog".

## Why Gate 9 is split into 9a and 9b

The approved Gate 9 scope spans Money's own structure *and* an overhaul of
Statements, Statement Import, Reconciliation and Debt Contracts — four
subsystems with their own parsers, matching engines, lifecycle rules and
migrations. Landing all of that in one commit would mean a single, very large
change touching reconciliation and debt business logic at the same time as the
Money shell, with no intermediate point where the tree is reviewable and
provably green.

Gate 9a therefore takes exactly the part that can be built **without touching
any business logic at all**: no new query, no new service, no schema change,
no financial rule. Everything it ships is composition of code that already
existed, plus presentation. Gate 9b takes the subsystem overhauls, on top of a
Money structure that is already approved and shipped.

## Inventory before Gate 9a

| Surface | Route/component | Status before |
|---|---|---|
| Money | `/app/money` → `MoneyPage.tsx` | Accounts list only. Two loose text links (converter, categories), an "add account" wizard, an archived toggle. **No transactions anywhere.** |
| Account detail | `/app/money/:accountId` → `AccountDetailPage.tsx` | Real and complete (balance, badges, edit/archive, statement/reconcile actions, adaptive card/loan/savings terms). **No per-account transaction list.** |
| Categories | `/app/money/categories` | Real and complete; reachable only from a text link on Money. |
| Statements | `/app/money/statements` (+ import, detail) | Real; reachable only from the account detail page. |
| Converter | `/app/money/converter` | Real; reachable only from a text link on Money. |
| Reconcile | `/app/money/:accountId/reconcile` | Real; reachable from the account detail page. |
| Transactions | — | **Existed only as a list component** (`TransactionList`, used by Today) and a form (`TransactionFormModal`, used by the global Add flow and by inline edit). There was no place in the app to see, search or filter transactions. |

Classification of what was found:

- **Existing and correct**: `TransactionList` (inline edit/archive with real
  confirmation and DB-authoritative refusals), `TransactionFormModal`
  (validation, FX provenance, timezone-aware default date), `AccountWizard`
  (+ its entitlement gate), `AccountDetailPage`, `CategoriesPage`, the FX
  converter, the transfer form.
- **Existing but hard to reach**: Categories, Statements, the Converter —
  each behind a single unlabelled text link or only from a sub-page.
- **Duplicate UI**: none found. The one transaction form and the one list were
  already shared; Gate 9a kept it that way.
- **Real gaps**: no transactions surface, no search, no filters, no
  master-detail, no per-currency totals on Money, no distinction between
  "no transactions" and "nothing matched".
- **Purely visual**: the accounts list markup, the secondary link group.
- **Would touch business logic** (deliberately NOT done): server-side
  pagination, an unbounded transaction query, restore/unarchive, any FX
  aggregation.
- **Needs Gate 9b**: Statements/Import/Reconciliation/Debt overhauls.

## Route inventory (stable, unchanged by this gate)

| Purpose | Route |
|---|---|
| Money | `/app/money` (`?tab=accounts\|transactions`, `?account=<id>`) |
| Account detail | `/app/money/:accountId` |
| Categories | `/app/money/categories` |
| Statements | `/app/money/statements` |
| Statement import | `/app/money/statements/import` · detail `/app/money/statements/:importId` |
| Reconcile | `/app/money/:accountId/reconcile` |
| Currency converter | `/app/money/converter` |
| Transfer | no route — a modal in the global Add flow (`AddFlow`), unchanged |
| Debt contract | `/app/plans/debt/:accountId` (Plans, unchanged) |

**No route was added or renamed.** Tab and account selection are query
parameters on the existing `/app/money`, matching the `?tab=` convention
`PlansPage` already established.

## Architecture

| File | Role |
|---|---|
| `src/features/money/MoneyPage.tsx` | **Container.** Reads the existing hooks; owns `?tab=` / `?account=`. |
| `src/features/money/MoneyView.tsx` | **Pure view.** Tabs + secondary destinations; no data fetching. |
| `src/features/money/components/AccountsTab.tsx` | Accounts list, desktop master-detail, per-currency totals. |
| `src/features/money/components/TransactionsTab.tsx` | Transactions list, result count + scope, create. |
| `src/features/money/components/TransactionFilterBar.tsx` | Search + the filter disclosure. |
| `src/features/money/transactionFilters.ts` | Pure search/filter domain. |
| `src/features/money/accountsModel.ts` | Pure account derivations (owed magnitude, per-currency totals). |
| `src/features/money/moneyContract.ts` | The tab list and the real query cap, in one asserted place. |

The container/view split is the same one Today uses, and exists for the same
reason: the dev preview renders the **real** components from static fixtures,
so no Money surface has a second implementation.

## Accounts contract

**Before → after.** The list gained the account type and institution on every
row, a visible archived badge, a real per-currency totals card, a desktop
master-detail, and a keyboard-reachable selection that is deep-linkable. The
"add account" wizard, the archived toggle and the Free-plan limit path are the
pre-existing ones, unchanged.

- Each row shows the name, type, institution, and the balance **in its own
  currency**. A liability shows the amount owed (positive), which is the
  pre-existing display rule, now extracted into `displayBalanceFor` and tested.
- The row has **two shapes**, chosen by the single breakpoint
  `MONEY_MASTER_DETAIL_QUERY` (`xl`, 1280px), which also drives the CSS grid so
  the two can never disagree:
  - **master-detail (`xl`+)**: a **select** button (fills the side panel) plus
    a separate **link** to `/app/money/:accountId`. Two controls deliberately:
    selecting and navigating are different intents, and a link that also
    mutated selection would make "open in a new tab" behave differently from a
    click. Selection is never colour-only — `aria-current` plus a visible
    "Selected" badge.
  - **linear (below `xl`)**: **one** link to `/app/money/:accountId`. No
    selection, no badge, no `aria-current`, no second control, and the side
    panel is not rendered at all (not merely hidden), so nothing lingers in the
    accessibility tree. See Gate 9a.1, Finding A.
- The canonical, complete account surface remains `/app/money/:accountId`,
  untouched. Its back link now returns to `/app/money?tab=accounts`, so the
  linear flow lands back on the tab the row came from.
- Selection lives in the URL, so refresh and shared links restore the same
  account; an id that no longer exists falls back to the "choose an account"
  panel rather than erroring.
- **No Restore.** Archived accounts can be shown, never un-archived
  (statically asserted).

## Transactions contract

- The list is the existing `TransactionList`: same rows, same inline edit,
  same archive with its existing confirmation and its DB-authoritative
  refusals. Gate 9a changed none of that semantics.
- Create opens the existing `TransactionFormModal` — the same one the global
  Add flow opens. Same schema, same payload, same household isolation, same
  cache invalidation, same timezone-aware default date, and an existing
  transaction keeps its own date.
- The add button is absent when there is no account to record against, rather
  than offering an action that cannot succeed.
- Dangerous actions stay where they already were: grouped, individually named
  (`Transaction actions`), and behind the existing confirm dialog.

## Search and filter semantics

**Filtering is client-side over an already-fetched, already-bounded page.**
`listTransactions()` returns the household's 100 most recent rows
(`.limit(100)`, unchanged). Money filters exactly that array.

| Filter | Matches |
|---|---|
| Text | merchant or description, case- and diacritic-insensitive (`Alimentație` ≡ `alimentatie`) |
| Account | the owning account **or** the destination account of a transfer |
| Category | an exact category, or a real "without a category" choice |
| Type | expense / income / transfer / adjustment — only the types actually present |
| Currency | either leg of a transfer; options come from the data, never a hardcoded list |
| Date range | inclusive, compared on the stored ISO day, so no timezone can shift a row in or out |

Rules honoured:

- **No request is issued by any control** — there is nothing to debounce,
  because nothing is fetched per keystroke.
- Filters are individually resettable and reset as a group; the toggle shows
  how many are active.
- The result count is announced through a live region and always refers to the
  same set that was searched.
- **The scope is stated in words.** Under the cap it says "searching all N
  transactions loaded"; at the cap it says "searching the 100 most recent
  transactions loaded". Money never claims to search everything.
- **Filtered-empty is a different screen from zero-transactions**, with its
  own copy and a reset action.
- Search is a real labelled `<input type="search">`; every filter is a real
  labelled `<select>`/`<input type="date">`.
- No cross-currency combination anywhere: filtering never sums or converts.

**Pagination: deliberately not added.** Correctness did not require it in this
lot — the cap is disclosed rather than hidden, and the query keeps its
explicit limit and deterministic ordering. Server-side pagination would change
the query contract and needs its own audit; it is Gate 9b's call.

## Query limit and household isolation

Every Money surface reads a hook that already existed. Gate 9a added **no
query, no service, no RPC, no migration**, which
`src/features/money/moneyContract.test.ts` asserts statically:

- no file under `src/features/money/` imports the Supabase client or calls
  `.from(` / `.rpc(`;
- no file declares its own `useQuery`/`useMutation` — so no new query key and
  no new cache entry exists;
- `useAccounts`, `useTransactions`, `useCategories` each key on `householdId`
  and are `enabled: Boolean(householdId)`, so nothing runs without a
  household;
- `listTransactions` keeps `.eq('household_id', householdId)`, `.limit(limit)`
  (default 100) and its deterministic `occurred_at desc, created_at desc`
  ordering;
- `TRANSACTIONS_QUERY_LIMIT` is asserted to equal the real cap, so the UI's
  disclosure can never quote a stale number.

## Multi-currency

Unchanged policy, applied to Money: **each currency is totalled on its own,
and nothing is ever converted.**

- Per-currency net-worth totals on the Accounts tab, sorted by code, with the
  policy stated in words; a currency with no qualifying account produces no
  row rather than a misleading zero.
- Every account balance, and every transaction amount, is shown in its own
  currency.
- The currency filter offers only currencies actually present, and matches
  both legs of a cross-currency transfer without converting either.
- There is no grand total anywhere in Money.

## Archive without restore

Archiving is the existing soft archive: the row stops counting, stays in
history and in the audit trail, and the database refuses edits it should
refuse. Gate 9a adds no restore/unarchive path anywhere — asserted statically,
and separately proven for the accounts list.

## State matrix

| State | Where handled | Behaviour |
|---|---|---|
| Initial / per-section loading | each tab | Skeletons. Never an empty state, never an error. |
| Zero accounts | Accounts tab | Empty state + the existing "add your first account" CTA. |
| Zero transactions | Transactions tab | Its own empty state; the filter bar is not rendered at all. |
| Filtered empty | Transactions tab | A **different** state, with a reset action. |
| Query error | each tab | `ErrorState`, visibly distinct from empty. |
| **Partial failure** | per tab | A failed transactions query leaves Accounts fully usable, and vice versa. |
| Mutation error | existing forms | Unchanged: the existing toast/inline error paths. |
| Limit reached | existing gate | The pre-existing `PlanLimitDialog` via `usePlanLimitGate` — a limit state, never a permission error. |
| Archived item | Accounts tab | Hidden until requested, then shown with a visible badge. No restore. |
| Truncation / query limit | Transactions tab | Stated in words, in the same line as the result count. |
| Multi-currency | both tabs | Per-currency totals; no conversion. |
| Long content | both tabs | Scrolls; the last row clears the fixed bottom bar. |
| Offline / fetch-paused | not implemented | The hooks expose no distinct paused state; `OfflineBanner` (PWA) already covers the app-wide case. Deferred, as in Gate 8. |

## Responsive and accessibility

- **Desktop**: tabs, a scannable list, master-detail on Accounts, the primary
  action visible, secondary destinations grouped at the bottom.
- **Mobile**: linear flow, no compressed desktop table, no side panel; the
  filter panel is a disclosure so it never buries the list; transaction rows
  keep the full localized date, amount and currency readable.
- Verified in real Chromium at 320, 390, 430, 768, 1024×600, 1366 and 1440:
  zero horizontal overflow on every scenario, zero clipped transaction cells
  at 320/390, and the last row clears the fixed bottom navigation.
- **No CSS `order` anywhere** — DOM order is reading order is visual order.
- Heading outline is `h1` → `h2` → `h3` with no gaps; the tabs are a real
  `tablist` with roving focus (the existing `Tabs` primitive); the accounts
  list and the secondary-links region carry real accessible names; every
  search/filter control has a real `<label>`; the result count is announced
  through `role="status"`; selection is never colour-only.
- Scanned in jsdom (`src/test/a11yMoney.test.tsx`) and in real Chromium
  (`e2e/accessibility.spec.ts`, five Money surfaces): critical 0, serious 0,
  zero new baseline entry. The four baselined Onboarding findings are
  untouched.

## Dev harness and network isolation

The Gate 7/8 harness route was **extended, not replaced** — no new dev prefix.
`/dev/app-shell/:context?` now also accepts thirteen Money scenarios:

`money-accounts-complete`, `money-transactions-complete`,
`money-multicurrency`, `money-zero-accounts`, `money-zero-transactions`,
`money-filtered-empty`, `money-partial-error`, `money-loading`,
`money-limit-reached`, `money-long-content`, `money-mobile-account-detail`,
`money-transaction-create`, `money-transaction-edit`.

Each renders inside the **real** `AppShell`, with the real pathname driving
`ActivePathOverrideProvider` (every Money scenario maps to the one real
`/app/money` destination, never its own slug). Fixtures are entirely synthetic
with hard-coded dates. `?capture=clean` suppresses only the harness's own
switcher.

Isolation is unchanged and re-verified: `devRoutesIsolation.test.ts` is green,
and a real `npm run build` contains zero matches for `/dev/`, `moneyFixtures`,
`AppShellPreviewHarness`, `money-accounts-complete`, `capture=clean`,
`MoneyPreview` or `netGuard`.

**Network, stated exactly**: `AddFlow` — mounted by `AppShell`, not by any
Money component — initiates requests to the placeholder host; `e2e/netGuard.ts`
intercepts them **locally before DNS**, and fails the test on any other host.
Measured across 18 captures: 93 intercepted, **0 successful external
requests**, 0 contact with any production service.

## Gate 9a files

New (13): `MoneyView.tsx`, `moneyContract.ts`, `moneyContract.test.ts`,
`transactionFilters.ts`, `transactionFilters.test.ts`, `accountsModel.ts`,
`accountsModel.test.ts`, `MoneyPage.test.tsx`,
`components/{AccountsTab,AccountsTab.test,TransactionsTab,TransactionsTab.test,TransactionFilterBar}.tsx`,
plus `src/features/dev/moneyFixtures.ts`, `src/test/a11yMoney.test.tsx` and
`e2e/money-experience.spec.ts`.

Modified (7): `MoneyPage.tsx`, `AppShellPreviewHarness.tsx` and its test,
`src/i18n/locales/{en,ro}/money.ts`, `src/test/a11yEmptyState.test.tsx`
(its `useFinance` mock now covers the Transactions tab), `e2e/accessibility.spec.ts`.

## Findings

1. **Transfer has no route of its own.** It is a modal in the global Add flow.
   Money offers no separate entry point for it, because a second trigger for
   the same modal would contradict the FAB contract. Recorded, not changed.
2. **The account detail page still has no transaction list.** Gate 9a added
   the account filter on the Transactions tab instead, which answers the same
   question without duplicating a list. A real per-account ledger belongs with
   the Statements/Reconciliation work.
3. **Offline / fetch-paused is still not surfaced** — same reason as Gate 8.
4. **The Gate 7 FAB collision — RESOLVED in Gate 9a.1**, centrally in the
   shell. See the section below for the before/after geometry.
5. **Switching to the Accounts tab briefly suspends** while the `debts` i18n
   namespace loads (used for the liability wording). It resolves behind
   AppShell's existing fallback; noted because the e2e has to wait for it.

## Gate 9a.1 — visual-review corrections

The owner approved Gate 9a's direction and raised five blockers. All five are
implemented; the V2 preview is what awaits approval now.

### A. The mobile account flow led nowhere

**Cause.** Below `lg` the master-detail panel was hidden by CSS, but the row's
primary control still set `?account=...` and still rendered a "Selected" badge.
Nothing appeared, because the panel that would have shown the result was not on
screen — and the user then had to discover a separate chevron to actually open
the account. That contradicted the contract (desktop = master-detail,
mobile/tablet = linear list → detail).

**Fix.** One breakpoint constant (`MONEY_MASTER_DETAIL_QUERY`, `xl`) now drives
both the grid and the row's behaviour. Below it the row is a single link to the
real detail route with an accessible name naming the account and the action; no
selection state, no second control, no nested interactive element, and the panel
is not rendered at all. Deep-link and refresh still restore the selected account
above the breakpoint, and the detail page's back link returns to
`/app/money?tab=accounts`. Covered by jsdom tests for both shapes and by
Chromium tests at 390, 768 and 1440.

### B. The account-detail capture was not the account-detail page

**Cause.** V1's `mobile-account-detail-390.png` was the accounts list at
`scrollY=278`.

**Fix.** `AccountDetailPage` was split into a container (routing, hooks,
mutations) and a pure `AccountDetailView` — **extracted, not copied**: the
container returns exactly that view, so the preview and production cannot
drift. The dev preview mounts the real view and marks the surface with
`data-route-under-test="/app/money/:accountId"`. The capture report asserts that
this scenario has no tabs and no accounts master list, so a repeat of the V1
mistake fails the run. `AccountDetailView.test.tsx` covers the real surface
(header, balance, badges, archive separate from edit, no restore,
loading/not-found/error) plus a parity check that the view owns no fetching or
routing.

### C. The FAB covered real controls — RESOLVED

**Cause.** The FAB is `fixed bottom-8 end-8` (56px wide), so it occupies the
viewport strip `[100vw - 88px, 100vw - 32px]`, while `main` padded only 32px on
the right at `lg`. A geometric audit of four surfaces x three viewports x two
scroll positions found **24 intersections** with real controls.

| Viewport | Content inner right (before → after) | Padding-right | Intersections (before → after) |
|---|---|---|---|
| 1024x600 | 992 → 920 | 32px → 104px | 5 → **0** |
| 1366x768 | 1334 → 1262 | 32px → 104px | 9 → **0** |
| 1440x900 | 1392 → 1320 | 32px → 104px | 10 → **0** |

Covered controls before the fix included transaction Archive buttons on Money
**and on Today**, Today's shortcut links, and account rows.

**Fix — central, in the shell, once.** `--fab-gutter: 6.5rem` (32px offset +
56px width + 16px breathing room) is declared in `global.css` beside the
reasoning, and `main` reserves it as `lg:pe-[var(--fab-gutter)]`. No per-page
and no per-row exception exists; the FAB itself did not move, is not
scroll-reactive, and nothing is hidden. Below `lg` the FAB does not render at
all, so nothing is reserved on phones or tablets and the bottom bar keeps the
Add action.

Content width cost: a uniform -72px (1024 → 632px, 1366 → 974px,
1440 → 1016px). Money's master-detail therefore starts at `xl` rather than
`lg`, so both columns stay usable.

**Guard.** `e2e/fab-collision.spec.ts` + `e2e/fabCollision.ts` measure the FAB's
real rect against every visible interactive element's real rect (excluding the
FAB and anything inside an open dialog) on Today, Today-long, Money accounts,
Money transactions and Money long content, at 1024x600, 1366x768 and 1440x900,
at both the top and the end of each page. It also asserts the scan measured a
non-zero number of controls, so it can never pass vacuously, and that content
never reaches into the FAB lane while staying wider than 560px.

**Status: resolved.** All 24 intersections are gone, verified by the audit, by
the Playwright guard, and by every V2 capture
(`totalIntersectedInteractiveElements: 0`).

### D. Two Add mechanisms on a phone

**Cause.** A populated Money page showed its page-level "+ Cont" / "Adauga
tranzactie" button while the bottom bar's centre button already offered the same
Add actions.

**Fix.** Page-level Add buttons are desktop-only (`DESKTOP_ADD_BUTTON_CLASS`,
`hidden lg:block`) — the same threshold at which the FAB appears. The empty
state keeps its contextual onboarding CTA ("add your first account"), which is
instruction, not a duplicate Add control. Desktop keeps both: the contextual
button and the general AddFlow behind the FAB, semantically distinct. The
capture report asserts that a populated mobile surface reports exactly one Add
mechanism, and the V2 report shows `shell:bottom-bar` alone on every mobile and
tablet capture.

### E. Filters and the form were not fully demonstrated

No redesign was needed — the implementation was correct, the evidence was not.
V2 adds distinct viewport captures for the filters (top, bottom with the date
range, applied, filtered results, filtered empty) and for the create and edit
forms (top with the full title, middle, bottom with the actions). New Chromium
tests assert the modal's own scroll container: the first and last fields are
both reachable, the footer actions never overlap a field, the title is not
clipped, focus is trapped, and the page behind stays locked. The form's schema,
payload and validation are untouched.

## Gate 9b backlog

Statements overhaul · Statement Import overhaul · Reconciliation overhaul ·
Debt Contracts overhaul · symmetric Archive/Restore · server-side transaction
pagination (with its own audit) · a per-account ledger on the account detail
page · Simple/Advanced.

## Owner decisions — 2026-08-18 (from the Gate 9b.1 audit)

The read-only audit that opened Gate 9b returned "owner decisions required".
These are the seven answers, and where each one lands:

| # | Decision | Lands in |
|---|---|---|
| 1 | Archive/Restore is completed as a symmetric pair | **Gate 11** |
| 2 | Simple/Advanced becomes a real mode, not a stored-but-unread flag | **Gate 12** |
| 3 | A running balance is shown **only** where the full history is available | the ledger work, not before |
| 4 | Statement archive/delete semantics stay **unchanged** in Gate 9b | — (explicitly out of scope) |
| 5 | Debt Contracts overhaul moves out of Money | **Gate 10 (Plans)** |
| 6 | Keyset pagination for the general transaction list | **Gate 9b-e** |
| 7 | **F-9b-1 (unbounded queries) is fixed BEFORE any UI overhaul** | **Gate 9b-a** — this gate |

Decision 7 is why Gate 9b-a exists and why it is non-visual: the UI work in
9b-b and later would otherwise be built on reads that do not scale.

Decision 6 is also a boundary for this gate: the general transaction list is
**not** paginated here. `TRANSACTIONS_QUERY_LIMIT` and the honesty rules in
"Query limit and household isolation" above are untouched.

## Gate 9b-a — bounded and scoped Statement/Reconciliation reads

**Finding F-9b-1 (HIGH).** Seven lists in `reconciliationService.ts` were
household-wide and had no `.limit()` at all; the narrowing that mattered —
"this import", "this account" — happened in the client, after the rows had
already crossed the network. Reconciling one account loaded every statement
line and every transaction effect in the household. With the parser's own
ceiling at 50 000 lines per import, that is a payload, memory and latency
problem, and it grows with the household rather than with the screen.

### What each read looks like now

| Read | Scope pushed into the DB | Order | Cap |
|---|---|---|---|
| `listImports` | household, **+ account** when the caller has one | `created_at ↓, id ↓` | 200 |
| `getImport` *(new)* | **`id`** — a single row | — | 1 |
| `listLines` | household, non-archived, **+ import and/or account** | `booking_date ↓, id ↓` | 500 |
| `listMatches` | household, **+ account (required)** | `created_at ↓, id ↓` | 500 |
| `listTransactionEffects` | household, non-archived, **+ account (required)** | `occurred_at ↓, transaction_id ↓` | 1000 |
| `listReconciliations` | household, **+ account** when known | `created_at ↓, id ↓` | 200 |
| `listReconciliationItems` | household, non-archived, **+ account** when known | `created_at ↓, id ↓` | 500 |
| `listAudit` | household, **+ `reconciliation_id in (…)`** | `created_at ↓, id ↓` | 200 |
| `listAccountFingerprints` *(new)* | household, non-archived, **account**; one column | `fingerprint ↑` | 5000 |
| `listImportLineCounts` *(new)* | household, non-archived, **`import_id in (…)`**; one column | `import_id ↑, id ↑` | 5000 |

Every ordering ends on a unique column. Without that tiebreaker two identical
requests could return overlapping-but-different pages, which is the classic way
a capped list quietly loses and duplicates rows.

### Truncation is measured, not guessed

Every list asks the database for `LIMIT + 1` rows and returns the first
`LIMIT`. The extra row is a **sentinel**: its presence is proof that more
exists. `BoundedList` (`src/features/reconciliation/queryScope.ts`) carries
`rows`, `limit`, `loadedCount` and `isTruncated` together, so a caller cannot
take the rows without also being handed the fact that they may be partial. A
set that fits exactly is never reported as truncated.

Where a page could otherwise present a partial result as a complete one, it
says so instead:

- **Reconcile** — if the matches, effects or lines behind the live summary hit
  a cap, a warning states the figures may be incomplete. The summary is still
  shown and finalizing is still possible: `complete_account_reconciliation`
  recomputes everything in the database and is the only authority on the
  result. Hiding the summary would replace an honest warning with a dead end.
- **Statement detail** — a capped page of rows says it is showing part of a
  larger statement, and a capped candidate set says the suggested matches may
  be incomplete.
- **Statements list** — a capped import list says only the most recent are
  listed. The per-import row count is only shown as a number for the imports
  the count scan provably finished (the scan is ordered by `import_id`, so
  everything before the cut is exact); the rest read "unknown", never a
  smaller number.
- **Import wizard** — a capped fingerprint set says the duplicate preview may
  be incomplete. Duplicate PREVENTION never depended on it: the partial unique
  index `bank_statement_lines_dedup_uk (account_id, fingerprint)` is the
  authority and `addLines` upserts with `ignoreDuplicates`.

### Why no matching result changes

The two scopes that touch financial logic are proved neutral, and the proof is
executable — `src/features/reconciliation/scopeInvariance.test.ts` runs the
real engine over the old household-wide set and the new scoped set and requires
identical output.

- **Candidates.** `suggestMatches` begins its loop with
  `if (c.account_id !== line.account_id) continue`. Every line of an import
  carries the import's account, so filtering effects by that account removes
  exactly the candidates the engine already rejects. Nothing is filtered by
  date, amount or status: those are the engine's SCORING dimensions, and
  narrowing on them would drop valid candidates.
- **Transfer legs.** `transaction_effects` emits one row per (transaction,
  account) — the source leg on `account_id`, the destination leg on
  `to_account_id`. Filtering by account keeps precisely the leg that touches
  the account being reconciled, whichever side it is.
- **Live summary.** `computeLiveReconciliation` already skips
  `m.account_id !== accountId` and consults lines only inside its
  `import_id != null` branch, so account and import scoping read exactly what
  the math reads.

A `statement_transaction_matches` row whose `account_id` differs from its
line's is not producible by any UI path, and is inert in the database anyway:
`confirm_statement_match` requires an effect on the match's own account in the
LINE's currency, and `complete_account_reconciliation` sums only matches where
`mt.account_id = v_r.account_id`.

### What this gate did not touch

No migration, no RPC, no RLS, no schema change. No lifecycle status changed
(`staging`/`reviewed`/`committed`/`archived`, `draft`/`reopened`/`completed`,
and the line statuses are all as they were). No financial formula changed —
`safeToSpend.ts`, the debt math, `reconciliationMath.ts` and the matching
engine are untouched. Statement archive/delete is unchanged (owner decision 4).
Transaction pagination is untouched (owner decision 6 → Gate 9b-e). Finding
F-9b-2 (`restoreLine`/`ignoreLine` writing status through PostgREST rather than
an RPC) is a separate, still-open item and was not addressed here.

## Owner approval

**OWNER VISUAL APPROVED — 2026-08-18 — PREVIEW V2.**

Approved from the V2 preview, generated outside the repository in
`%TEMP%\moneiro-gate9a-preview-v2\`. **The images, the archive and
`capture-report.json` stay in `%TEMP%` and are never versioned** — nothing
from that folder is in this repository, in this commit, or in any future one.

All 28 captures and `capture-report.json` were reviewed:

| # | Approved capture | # | Approved capture |
|---|---|---|---|
| 1 | `desktop-accounts-master-detail-1440.png` | 15 | `mobile-filters-top-390.png` |
| 2 | `desktop-transactions-1440.png` | 16 | `mobile-filters-bottom-390.png` |
| 3 | `desktop-transactions-filtered-1440.png` | 17 | `mobile-filtered-results-390.png` |
| 4 | `desktop-fab-exclusion-today-1440.png` | 18 | `mobile-filtered-empty-390.png` |
| 5 | `desktop-fab-exclusion-money-1440.png` | 19 | `mobile-create-top-390.png` |
| 6 | `desktop-fab-exclusion-short-1024x600.png` | 20 | `mobile-create-bottom-390.png` |
| 7 | `desktop-multicurrency-1440.png` | 21 | `mobile-edit-top-390.png` |
| 8 | `desktop-partial-error-1440.png` | 22 | `mobile-edit-middle-390.png` |
| 9 | `desktop-limit-state-1440.png` | 23 | `mobile-edit-bottom-390.png` |
| 10 | `mobile-accounts-list-390.png` | 24 | `mobile-empty-390.png` |
| 11 | `mobile-account-detail-top-390.png` | 25 | `mobile-complete-320.png` |
| 12 | `mobile-account-detail-bottom-390.png` | 26 | `tablet-accounts-list-768.png` |
| 13 | `mobile-transactions-top-390.png` | 27 | `tablet-account-detail-768.png` |
| 14 | `mobile-transactions-bottom-390.png` | 28 | `tablet-transactions-768.png` |

What the owner approved, and why:

1. On a phone, every account row is a single real link to
   `/app/money/:accountId` — no selection that leads nowhere.
2. `AccountDetailView` is the real surface, with no Money tabs and no accounts
   master list.
3. The desktop master-detail is clear and keeps deep-link and refresh working.
4. The FAB collision guard confirms **zero intersections** on Today and Money.
5. Mobile and tablet expose a single global Add action on populated states.
6. Filters, filtered results and filtered-empty are clear and distinct.
7. Create/Edit modals can be traversed end to end and the footer never covers
   a field.
8. The 320px layout is usable, with no overflow.
9. No blocking visual problem.
10. On desktop, the contextual page-level button and the global FAB are
    accepted as actions with different purposes.

**The FAB collision is resolved centrally, in the shell** (`--fab-gutter` in
`src/styles/global.css`, reserved by `main` in `AppShell.tsx`) — never per page
and never per row. See "C. The FAB covered real controls" above and
`docs/ui-quality-guardrails.md`.

**The Gate 9b backlog stays explicitly open** — see the "Gate 9b backlog"
section above. Gate 9a.2 shipped Gate 9a only; it started none of that work.
