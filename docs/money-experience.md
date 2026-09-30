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

## Archive and restore

Archiving is the existing soft archive: the row stops counting, stays in
history and in the audit trail, and the database refuses edits it should
refuse. Gate 22 adds paired restore actions for accounts and custom categories.
Both directions use checked `SECURITY INVOKER` RPCs, while direct archive-flag
writes are refused. Restoring a reference does not rewrite transactions or
balances, and restoring an account still obeys the active-account plan limit.

Gate 23 extends the same checked boundary to generic transactions. Money has a
separate, bounded archived-history mode: active rows expose Edit and Archive;
archived rows expose Restore only. Transfers remain one row, exact money values
and effects are unchanged, and restore is refused while either transaction
account is archived. Transactions owned by a receipt, savings-interest event,
recurring occurrence or another parent lifecycle remain controlled by that
parent and cannot be archived or restored through the generic RPCs.

Gate 24 completes the parent side for savings-interest and virtual-reserve
events, and the remaining Planning references. Archived history rows stay in
the existing bounded event pages and expose Restore only. Restoring an interest
event restores all of its owned transaction legs atomically; restoring a
reserve event re-validates the goal/account reserve and current balance. Goals
and recurring rules retain their exact pre-archive status, while budget periods
and synced statement-import profiles refuse identity conflicts instead of
overwriting or renaming data.

## State matrix

| State | Where handled | Behaviour |
|---|---|---|
| Initial / per-section loading | each tab | Skeletons. Never an empty state, never an error. |
| Zero accounts | Accounts tab | Empty state + the existing "add your first account" CTA. |
| Zero transactions | Transactions tab | Its own empty state; the filter bar is not rendered at all. |
| Filtered empty | Transactions tab | A **different** state, with a reset action. |
| Query error | each tab | Generic `ErrorState` with a real Retry action, visibly distinct from empty. Cached account data remains visible with a retryable warning when only a background refresh fails. |
| **Partial failure** | per tab | A failed transactions query leaves Accounts fully usable, and vice versa. |
| Next-page failure | Transactions tab | Already loaded pages remain visible beside a retryable warning; no known transaction is discarded and end-of-list is never guessed. |
| Mutation error | existing forms | Unchanged: the existing toast/inline error paths. |
| Limit reached | existing gate | The pre-existing `PlanLimitDialog` via `usePlanLimitGate` — a limit state, never a permission error. |
| Archived item | Accounts/detail and Categories | Hidden until requested, then shown with a visible badge and a checked Restore action. Archived account details expose no Edit or Archive action. |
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
(header, balance, badges, archive separate from edit, archived read-only plus restore,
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

## Gate 9b-b — the Statements and Import experience

> **OWNER VISUAL APPROVED — 2026-08-18 — GATE 9b-b PREVIEW V2.**
> Built in Gate 9b-b, corrected in Gate 9b-b.1, approved from preview V2, and
> shipped in Gate 9b-b.2. See "Owner approval" at the end of this section.

Gate 9b-b modernizes exactly three surfaces — `/app/money/statements`,
`/app/money/statements/import` and `/app/money/statements/:importId` — and
nothing else. The parsers, the worker, `decimal.ts`, date normalization,
`detectFormat`, the 10 MB and 50 000-line ceilings, the fingerprint dedup, the
`staging → reviewed → committed` lifecycle, the `statement_imports_limit`
quota, every RPC, the currency guard, household isolation and Gate 9b-a's
query hardening are all untouched.

### Architecture

Each surface is a container plus a pure view, so the dev preview can mount the
REAL component instead of a lookalike:

| Route | Container | Pure view |
|---|---|---|
| `/app/money/statements` | `pages/StatementsListPage.tsx` | `components/StatementsListView.tsx` |
| `/app/money/statements/import` | `pages/StatementImportPage.tsx` | `components/ImportWizardSteps.tsx` (+ the existing `CsvMappingForm`) |
| `/app/money/statements/:importId` | `pages/StatementImportDetailPage.tsx` | `components/StatementDetailView.tsx` (wrapping the real `StatementLineItem`) |

Two modules carry the shared meaning:

- **`statementsContract.ts`** — the lifecycle, its badge tones, the wizard
  steps, the accepted extensions, the line statuses and the filter grouping.
  The limits are **re-exported from the parser**, never restated: a UI that
  advertises a ceiling the parser does not enforce is a lie with a long
  half-life.
- **`statementsModel.ts`** — the pure display model. Every function is total in
  its inputs: no hooks, no queries, no `Date.now()`. Two invariants are
  enforced by the type system rather than by convention — a count is a
  discriminated union (`exact` | `unknown`, so a partial number cannot be
  rendered as a total), and a row carries the ISO day and the localized label
  together, so a raw `YYYY-MM-DD` cannot reach the screen by accident.

The per-line matching interaction inside `StatementLineItem` is deliberately
left alone — that is Gate 9b-c's subject. This gate reshapes the statement
AROUND those items, which is why 9b-c can replace the line item without
touching these files.

### Surface matrix

| Surface | Source | Household scope | Limit | Truncation | Lifecycle | Actions | States | Navigation |
|---|---|---|---|---|---|---|---|---|
| Statements list | `listImports` + `listImportLineCounts` | household | 200 imports / 5000 count-scan rows | list capped → notice; count scan capped → per-import "unknown" | shows all four statuses | Import, Open | loading, empty, error, truncated, no-accounts, plan limit | → detail, → import wizard |
| Import wizard | local file + `listAccountFingerprints` | account | 10 MB, 50 000 rows, 5000 fingerprints | parser ceiling → notice before the counts; capped fingerprints → duplicate-preview notice | creates a `staging` import | choose account/file, map, preview, confirm | idle, processing, error (5 codes), ready, repeat-file, duplicates, invalid rows, truncated | → detail on commit, ← statements |
| Statement detail | `getImport` + `listLines` + `listMatches` + `listTransactionEffects` + `listReconciliations` + `listReconciliationItems` | import id, then its account | 500 lines / 500 matches / 1000 effects | lines capped → notice; candidates capped → separate notice | badge + explanation; `committed`/`archived` are read-only | filter, search, per-line actions (unchanged) | loading, not-found, error, empty import, normal, truncated lines, truncated matches, ignored, restored, read-only, long content | → reconcile, ← statements |

### The raw file never leaves the browser

Unchanged, and now asserted statically as well as in prose
(`statementsStaticContract.test.ts`): the import surfaces reach no Storage
bucket, issue no `fetch`/XHR/`FormData`/`sendBeacon` of their own, and the
commit path sends **parsed lines**. Only the file's SHA-256 and its name are
stored. The wizard says so on the file step and again at the point of
commitment.

### Formats and limits

`.csv`, `.txt`, `.ofx`, `.qfx`, `.qif`, `.xml` — exactly what the real parsers
accept, taken from `ACCEPTED_FILE_EXTENSIONS`, and the file input offers no
more. The file step names both ceilings using the parser's own constants
(`MAX_FILE_BYTES`, `MAX_LINES`).

### Counting honestly

Three different things are counted separately and never folded together:

- **Will be imported** — what committing actually inserts.
- **Duplicates** — rows already stored for this account, skipped by the
  fingerprint dedup. A good row, already known.
- **Could not be read** — rows the parser rejected, each with its reason,
  behind a disclosure so the summary stays readable.

And a fourth, which would otherwise be silent: when `enforceLineLimit` capped
the parse at `MAX_LINES`, a warning appears **before** the counts, because
every number below then describes the first `MAX_LINES` rows and not the file.
The parser records that ceiling as a file-level error; `isTruncationError`
recognizes it so it is never miscounted as a bad row.

### Lifecycle

`staging` → `reviewed` → `committed`, plus `archived`. Every surface shows the
status as a badge **and** as a sentence — the state is never carried by colour
alone. `committed` and `archived` are read-only: the detail page says so and
locks the per-line actions, mirroring what the database already enforces so a
user is told why instead of discovering it from a rejected write. This gate
changes no status and no transition.

### Query truncation (Gate 9b-a metadata, consumed not absorbed)

Every bounded read's `isTruncated` reaches the surface that shows its numbers.
Capped imports, capped count scans, capped lines, capped candidates and capped
fingerprints each get their own message, because they mean different things.
A count the scan could not prove reads "unknown", never a smaller number.

### Responsive

- **`xl` (1280px) and above** — the six-column table (account, status, date,
  file, rows, open), inside a keyboard-reachable horizontal scroller. See
  Gate 9b-b.1 for why the threshold is 1280 and not 1024. Detail leads with the
  account and a four-fact summary. No FAB collision (the Gate 9a.1 gutter still
  applies).
- **Below `xl` — tablet and phone alike** — one card per statement, each card a
  single link with no nested interactive element. The wizard is linear, one step
  per card, and each import-preview row is a card carrying its date,
  description, direction and amount together.
- Measured at the end of the longest statement, the last content bottom is
  756px against a fixed bar top of 779px, so nothing is covered.
- Zero horizontal overflow, zero clipped cells and zero clipped financial
  fields at every one of the seven audited viewports.

### Accessibility

Exactly one `h1` per surface with no skipped level; the filter row is a real
tablist with exactly one `aria-selected`; the stepper marks one step with
`aria-current` and states each step's state in text as well; every wizard step
takes focus when it mounts, so a keyboard and a screen reader land on the new
content; processing is a `role="status"` and failures are `role="alert"`;
every interactive control on a phone clears 44px.

Three wide tables gained a focusable scroll container (`tabIndex=0` +
`role="region"` + label) — a scrollable region with no focusable content is
unreachable without a pointer (axe `scrollable-region-focusable`, **serious**,
found by this gate's own scan and fixed here). Thirteen new Statements surfaces
are scanned by axe in real Chromium. **The baseline is unchanged: exactly 4
moderate findings, all Onboarding.**

Two real defects were found and fixed in passing: `StatementLineItem` rendered
the stored `YYYY-MM-DD` booking date verbatim, and the CSV mapping step's
sample table was an unreachable scroller. The mapping sample still shows the
file's cells raw — that is the one place a raw value is correct, since choosing
a column means reading exactly what the bank wrote — and it now marks itself
`data-raw-file-preview` so the preview audit can tell "the file says
2026-03-02" apart from "the UI leaked a stored date".

### Preview

**V1 was rejected by the owner review.** What it showed, and what V2 changed,
is in "Gate 9b-b.1" below. V2 is generated outside the repository in
`%TEMP%\moneiro-gate9b-statements-preview-v2\`: **28 captures +
`capture-report.json`**, never versioned, with the archive written OUTSIDE that
folder so it cannot contain a copy of itself.

### Findings

| id | Finding | Status |
|---|---|---|
| F-9b-2 | `ignoreLine`/`restoreLine` write the line status straight through PostgREST instead of an RPC | **Open — deferred to Gate 11.** Not changed here, not claimed fixed. The existing behaviour is covered by UI tests so a future RPC migration has a baseline. |
| F-9b-b-1 | `StatementLineItem` rendered a raw ISO booking date | Fixed in Gate 9b-b |
| F-9b-b-2 | Three wide tables were scrollable but not keyboard-reachable | Fixed in Gate 9b-b |
| F-9b-b.1-1 | The statements table appeared from `sm`, squeezing tablet and 1024px | Fixed in Gate 9b-b.1 (threshold `xl`) |
| F-9b-b.1-2 | The import preview pushed Direction and Amount off a phone screen | Fixed in Gate 9b-b.1 (card shape) |
| F-9b-b.1-3 | Dev fixtures carried pre-formatted English dates | Fixed in Gate 9b-b.1 (ISO fixtures + real formatters) |
| F-9b-b.1-4 | The capture report inferred lifecycle and truncation from prose | Fixed in Gate 9b-b.1 (data attributes + declared expectations) |
| F-9b-b.1-5 | Truncation fixtures contradicted the counts on screen | Fixed in Gate 9b-b.1 (real caps rendered, copy quotes loaded rows) |
| F-9b-b.1-6 | `StatementLineItem` mounted three modals per row (3 079 ms → 1 079 ms at 500 rows) | Fixed in Gate 9b-b.1 |
| F-9b-b.1-7 | A finalized statement invited the user to "Reconcile" it | Fixed in Gate 9b-b.1 |
| F-9b-b.1-8 | `npm test` exited 1 on a Vitest worker RPC timeout | Fixed in Gate 9b-b.2 — `execFileSync` blocked the worker's loop past birpc's 60 s timeout |

### Still open after this gate

Gate 9b-c (Reconciliation overhaul), Gate 9b-d, Gate 9b-e (keyset pagination
for the general transaction list), the per-account ledger, Archive/Restore
(Gate 11), Debt Contracts (Gate 10), Simple/Advanced (Gate 12).

## Gate 9b-b.1 — preview V2, after the owner review of V1

The owner review of preview V1 found seven problems. All seven are fixed here,
over the same worktree — no reset, no stash, no checkout. **V2 awaits owner
visual approval.**

### A. The tablet was a squeezed desktop

**Cause.** The table switched on at `sm` (640px), so a 768px tablet got the
six-column desktop table: the "Imported" column wrapped over several lines, the
action column was too narrow, and the "Open …" link was visibly clipped.

**Fix.** One declared breakpoint, `STATEMENTS_TABLE_QUERY`, and the phone's
single-link cards everywhere below it. No smaller font, no hidden column, no
`overflow: hidden` — all six headers still render unconditionally, and a test
asserts that.

**The threshold is 1280px, not 1024px, and the first attempt got it wrong.**
The arithmetic has to include the desktop sidebar:

| Viewport | − sidebar | − padding | − FAB gutter | = content | table needs 704px |
|---|---|---|---|---|---|
| 1024 | 256 | 32 | 104 | **632px** | does NOT fit |
| 1280 | 256 | 32 | 104 | **888px** | fits |
| 1366 | 256 | 32 | 104 | 974px | fits |

The 1024px failure was caught by the capture audit, which measures every
action's rect against the viewport. A page-level overflow check cannot see it:
the table lives in its own horizontal scroller, so the document never overflows
while the last column scrolls off screen. This is the same breakpoint Money's
master-detail uses, for the same reason and after the same correction.

### B. The import preview hid the money on a phone

**Cause.** Only the 32rem table was rendered. At 390px, Date and Description
were on screen while Direction and Amount were not — a preview row whose point
is the amount.

**Fix.** Below `sm`, each row is a card carrying all four facts together. The
amount is `shrink-0 whitespace-nowrap`, so the DESCRIPTION truncates and the
figure never does. Both shapes render from the same rows, so they cannot drift.
DOM order is the reading order in both — no CSS `order` anywhere, asserted.

### C. English months in a Romanian interface

**Cause.** Not the production path — `formatIsoDate` was always correct. The
DEV FIXTURES carried pre-formatted English strings (`4 Mar 2026`, `5 Jan 2026`),
so the preview never exercised the formatter at all, and the capture showed
literals.

**Fix.** The fixtures carry ISO days and exact decimal strings only. The harness
builds its rows with the REAL `buildStatementRows`, `formatIsoDate` and
`formatMoney`, so a locale bug now shows up in the preview instead of hiding
behind a literal. Both locales are pinned against `Intl` itself in
`statementsLocale.test.ts`, including the four dates V1 got wrong; the capture
report fails on any English month abbreviation in the RO interface. Stored ISO
values, ordering and comparisons are untouched.

### D. The capture report was wrong about its own screenshots

**Cause.** It inferred state from translated PROSE. `desktop-detail-reviewed`
said "Verificat" on screen and `lifecycleStatus: staging` in the report; several
staging scenarios reported `null`; complete sets reported `isTruncated: true`
because a warning-text pattern matched; and `clippedCells` measured the page's
scrollWidth, which stays clean while a table scrolls a currency column away.

**Fix.** The surfaces publish the facts as data — `data-statement-lifecycle`,
`data-statement-readonly`, `data-loaded-count`, `data-lines-truncated`,
`data-candidates-truncated`, `data-imports-truncated`, `data-counts-truncated` —
and the report reads those. Each scenario's EXPECTED lifecycle, read-only flag,
truncation and loaded count are declared in the audit and compared against what
the DOM reports, so a mismatch fails the run instead of being recorded. Clipping
is measured per marked financial field against both the viewport and the field's
own scroll container.

### E. The fixtures contradicted themselves

**Cause.** The truncated scenarios declared `isTruncated: true` over six
rendered rows, so one screenshot said "only the first 500 rows were loaded" and
"showing 6 of 6" at the same time.

**Fix, in two parts.** The copy now quotes what was LOADED, never the cap, and
a capped statement uses a different sentence — "showing X of the Y rows loaded
so far — this statement has more" — instead of quietly redefining "total". And
the fixtures satisfy the real contract: the truncated statement renders
`RECON_LIMITS.lines` (500) rows and the truncated list renders
`RECON_LIMITS.imports` (200), so every figure on screen describes the rows on
screen. Gate 9b-a's limits were NOT changed to make this easier — a test pins
them at 500 and 200.

`statementFixtures.test.ts` holds the invariants: the tally always equals
`rows.length`; an empty or loading set is never flagged truncated; the complete
and truncated wordings can never both appear; a proved count always belongs to a
rendered import; and the parser's own truncation flag stays independent of the
query's.

**Rendering 500 real rows exposed a real cost, and fixing it was the point.**
`StatementLineItem` mounted its three modals — create, ignore, split, and
`CreateFromLineModal` pulls in the whole account wizard — for EVERY row: 1 500
extra component trees at the read cap. The phone took **3 079 ms** to reach its
heading. Each modal is already fully controlled by `open`, so gating the mount
changed nothing observable except the wait: **1 079 ms**, a 2.9× improvement,
for every statement in production and not just the fixture.

### F. "Reconcile" on a statement that can no longer be reconciled

**Fix.** When the lifecycle is `committed` or `archived` the button reads "Vezi
reconcilierea" / "View reconciliation". Same destination, same handler; only the
promise changes. `staging` and `reviewed` keep "Reconcile", because there the
action is real. Both wordings are tested, and so is the fact that the
destination is identical.

### G. The V1 archive contained a second archive

**Cause.** The `.7z` was written INTO the capture folder and then a later run
archived the folder again, copy included.

**Fix.** The archive is written outside the capture folder. The folder holds
exactly 28 PNGs and `capture-report.json`; the archive holds exactly those 29
entries and no nested archive.

### V2 report

`totalAssertionFailures: 0` · `assertionFailures: []` ·
`totalRawIsoDatesInUi: 0` · `totalClippedCells: 0` ·
`totalClippedFinancialFields: 0` · `totalSuccessfulExternalRequests: 0` ·
`totalBlockedForeignHostRequests: 0` · 141 placeholder-Supabase requests
**intercepted locally before DNS**, reported as intercepted rather than claimed
as "zero requests". Lifecycle and truncation are correct for every scenario:
`reviewed` → `reviewed`, `committed` → `committed` + read-only, the truncated
statement → `loadedCount: 500`, the truncated list → `loadedCount: 200`, and
every complete scenario → `isTruncated: false`.

### A known non-green — diagnosed and fixed in Gate 9b-b.2

Gate 9b-b.1 recorded that `npm test` exited 1 with one unhandled
`[vitest-worker]: Timeout calling "onTaskUpdate"` while all 2 811 assertions
passed, and left it as pre-existing contention out of that gate's scope. Gate
9b-b.2 diagnosed it properly and fixed the cause. See
"Gate 9b-b.2 — the `onTaskUpdate` timeout" below.

## Gate 9b-c-a — the reconciliation experience

Rebuilds the user experience on `/app/money/:accountId/reconcile` using
**only** the existing contracts, services, hooks, RPCs and deterministic
matching engine. **Awaiting owner visual approval.**

Nothing financial moved: no migration, no RPC added or changed, no RLS, no
schema, no dependency. `safeToSpend.ts`, `reconciliationMath.ts`,
`statementMatchingEngine.ts`, `reconLiveMath.ts` and `money.ts` are absent from
this gate's diff, asserted against the real diff in
`reconcileFinancialContract.test.ts`.

### Architecture

| Piece | File | Role |
|---|---|---|
| Container | `pages/ReconcilePage.tsx` | routing, every query, every mutation, modal state |
| Pure view | `components/ReconcileView.tsx` | the whole surface, prop-driven |
| Contract | `reconcileContract.ts` | lifecycle, per-status permissions, filters, breakpoint |
| Model | `reconcileModel.ts` | pure display model — derives no money |
| Single-flight | `useSingleFlight.ts` | one write at a time |
| Idempotency | `useIdempotencyKey.ts` | one key per create INTENT |

The container returns exactly the view, which is what the dev preview mounts —
preview and production cannot drift.

### Action → RPC matrix

| Action | Hook | RPC / operation | Conditions the DATABASE enforces | Reversible |
|---|---|---|---|---|
| Start | `useCreateReconciliation` | `create_account_reconciliation` | `client_request_id` UNIQUE | — |
| Confirm a match | `useProposeMatch` + `useConfirmMatch` | insert + `confirm_statement_match` | `for update`; returns early if already confirmed; effect must exist on the account; currency must equal the LINE's; compatible sign; allocation ≤ line amount | `unconfirm_statement_match` |
| Split | `useConfirmAllocations` | `confirm_statement_allocations` | atomic, `p_client_request_id` | yes |
| Ignore | `useIgnoreLine` | **PostgREST update** (F-9b-2) | — | Restore |
| Restore | `useRestoreLine` | **PostgREST update** (F-9b-2) | — | Ignore |
| Finalize | `useCompleteReconciliation` | `complete_account_reconciliation` | `for update`; returns early if already completed; only `draft`/`reopened`; zero unresolved rows; **difference recomputed in the DB and must be zero**; snapshots items; clears transactions | Reopen |
| Reopen | `useReopenReconciliation` | `reopen_account_reconciliation` | `for update`; only `completed`; refuses if a later completed row exists; archives items | — |

### Lifecycle and permissions

`draft` and `reopened` are editable; `completed` is read-only — the page says
so, drops every row action and hides Finalize. Per-row permissions follow the
real status: a `created` row keeps no unconfirm (its transaction was created by
the row), an `ignored` row offers only Restore, and `suggested` is treated as
still OPEN because a suggestion is not a decision. Every status renders as a
badge **and** a sentence, so state is never carried by colour alone.

### Deterministic matching, displayed not reinterpreted

The inspector shows `suggestMatches`'s own suggestions, in the engine's own
order, with the engine's own score and reasons. It does not re-sort, re-score or
re-filter — a display cap of 8 is the only narrowing, and it is applied after
the ranking. A candidate that cannot be used (already reconciled) is SHOWN as
such rather than removed — but it is **shown without being offered**: the
one-click confirm is withheld and replaced by a clearly disabled control whose
accessible description says why and points at Split (see Gate 9b-c-a.1,
Finding A). Every candidate's currency and account are visible, so a
cross-account or cross-currency row can never look eligible.
Multi-currency is separation, never conversion: the surface reconciles one
account in its own currency.

### Truncation

Gate 9b-a's `isTruncated` reaches the surface that shows the numbers. A capped
line read renders the real cap (`RECON_LIMITS.lines` = 500 rows in the fixture),
quotes what was LOADED rather than the cap, and switches to "showing X of the Y
rows loaded so far". A capped candidate read is a SEPARATE admission. **A capped
local read never disables Finalize**: `complete_account_reconciliation`
recomputes everything in the database and is the only authority, so the surface
warns instead of blocking.

### The breakpoint, measured

`content(W) = min(W − 256 sidebar, 1152 max-w-6xl) − 136 (32 padding + 104 FAB
gutter)`:

| viewport | content | list beside a 352px inspector + 24px gap |
|---|---|---|
| 1024 | 632px | 256px — unusable |
| **1280** | **888px** | **512px — works** |
| 1366 | 974px | 598px |
| 1440 | 1016px | 640px |

The split therefore needs ~736px, first available at 1280. Verified in Chromium
at all eight widths; `mainContent` measured 1016px at 1440, matching exactly.

**A real defect this found:** the single grid column defaulted to `auto`
(max-content), so a long row pushed the track to 486px inside a 390px viewport
and the whole page scrolled sideways. Fixed with `grid-cols-[minmax(0,1fr)]`
plus a `min-w-0` chain, so the DESCRIPTION yields and the amount — `shrink-0
whitespace-nowrap` — never does. Measured before/after: 502px → 390px.

### Double submit, and what the tests actually prove

`useSingleFlight` holds its flag in a REF, so two clicks in the same tick are
not both admitted — a state-based `isPending` cannot promise that. Tested with
the mutation genuinely held in flight, because an immediately-resolved promise
makes two clicks two sequential submissions rather than a double click.

**The idempotency discrepancy is fixed.** `createReconciliation` used to mint
`crypto.randomUUID()` inside itself, per call, so a retry after an ambiguous
failure was a new request to a UNIQUE index and created a SECOND reconciliation.
The key now belongs to the user's INTENT (`useIdempotencyKey`, keyed on a
signature of every business field): the same intent retried presents the same
key, a changed intent mints a new one, and the key is released only after a
confirmed success. No RPC, migration or schema changed — only who supplies the
key.

Stated precisely, because these are three different claims:

- **Client protection — TESTED.** One write at a time; a retry reuses its key
  and its payload byte-for-byte; a new intent gets a new key; errors surface and
  nothing retries itself.
- **SQL idempotency — VERIFIED STATICALLY.** `for update`, early return when
  already in the target state, and a UNIQUE `client_request_id`, read off the
  versioned migration in `reconcileIdempotency.test.ts`.
- **Real PostgreSQL concurrency — NOT TESTED.** It needs an executable
  database. Nothing here demonstrates it, and no mock is presented as if it did.

### States covered

Loading · account missing · no reconciliation (start) · empty · suggestions ·
confirmed · unmatched · ignored/restored · partial failure per section ·
mutation pending/error/success · lines truncated · candidates truncated ·
completed/read-only · reopen available · long content · multi-currency. A
failure in one section leaves the independent sections usable, proven both in
jsdom and in Chromium.

### F-9b-2

**OPEN — deferred to Gate 11.** `ignoreLine`/`restoreLine` still write
`bank_statement_lines.status` through PostgREST rather than an RPC. This gate
presents them more clearly and guards them against double submit; it created no
RPC, changed no write path and does not claim the finding fixed.

### Preview

Generated outside the repository in
`%TEMP%\moneiro-gate9b-reconciliation-preview-v1\`: **33 captures +
`capture-report.json`**, never versioned, with the archive written OUTSIDE the
folder so it holds exactly those 34 entries and no nested archive. Report:
`totalAssertionFailures: 0`, `totalRawIsoDatesInUi: 0`,
`totalClippedFinancialFields: 0`, `totalClippedInteractiveElements: 0`,
`totalFabIntersections: 0`, `totalSuccessfulExternalRequests: 0`,
`totalBlockedForeignHostRequests: 0`, with 165 placeholder-Supabase requests
**intercepted locally before DNS** and reported as intercepted rather than
claimed as "zero requests".

### A counting correction

The Gate 9b-c-a progress report stated "5 modified + 9 new". The real Git
inventory is **5 modified + 11 new** (before this phase); the nominal list was
right and the count was wrong. Recorded here rather than quietly fixed.

## Gate 9b-d-a — the per-account ledger

`/app/money/:accountId` now answers the question the page could not answer
before: **which operations changed this balance, and by how much?**

### The authority, and what this page adds to it

Nothing. The ledger derives no money of its own:

| Figure | Comes from |
| --- | --- |
| the signed effect of an operation | `effectOnAccount()` — the TS mirror of the `transaction_effects` view |
| the opening balance | `accounts.initial_balance` |
| the current balance | the `account_balances` view, already surfaced as `AccountView.balance` |

`account_balances` computes `initial_balance + Σ signed effect of every
non-archived transaction`. The ledger REPLAYS that same sum and asserts its own
final figure equals the published one. No formula was touched, extended or
reinterpreted.

### The transaction matrix, as it really behaves

| Type | On `account_id` | On `to_account_id` | Times in ONE account's ledger |
| --- | --- | --- | --- |
| `income` | `+amount` | — | once |
| `expense` | `-amount` | — | once |
| `adjustment` | `+amount` (may be negative) | — | once |
| `transfer`, source leg | `-amount` | — | once |
| `transfer`, destination leg | — | `+to_amount` | once |
| archived, any type | no effect | no effect | never |

`transactions.type` is exactly `income | expense | transfer | adjustment` —
there is no separate debt-payment, interest or fee type. Paying a card is a
`transfer` whose destination leg is `+to_amount`, which reduces a (negative)
liability balance; interest and fees are an `expense` or an `adjustment`. The
sign table already covers all of them, so the ledger needs no special case.

`status` (`pending`/`cleared`) does not change the effect — the balance view
sums pending rows too. The ledger shows it as information, never as a filter.

### The query is scoped in the DATABASE, and capped with a sentinel

Deliberately NOT a client-side filter of the household-wide 100-transaction
list. That query caps BEFORE any account narrowing, so the newest 100 rows in
the household might contain three rows for this account, or none — the page
would show a fraction of the history and call it the history.

`listAccountLedger()` therefore filters first: `household_id`, non-archived,
and `account_id = X OR to_account_id = X` (both legs, which is what makes an
incoming transfer appear at all). It orders `occurred_at DESC, created_at DESC,
id DESC` — a TOTAL order, so a capped page is stable and the same row is always
the one the cap cut off — and asks for `LEDGER_QUERY_LIMIT + 1 = 101`. The
sentinel is what makes truncation measured rather than guessed: 100 real rows
and no sentinel is COMPLETE, 101 requested rows means truncated. The result
travels as a `BoundedList`, so `rows` cannot be taken without the fact that
they may be partial.

The cap is the canonical 100 (`TRANSACTIONS_QUERY_LIMIT`'s number). The audit
found no contractual reason for a second, different number.

### Multi-currency is separation, never conversion

Every row shows the effect and the currency of THIS account's leg. A
cross-currency transfer of 500 RON → 100 EUR shows `-500,00 RON` on the source
account and `+100,00 EUR` on the destination — never the other leg's number,
never a converted one, and no cross-currency total anywhere. The running
balance stays in the account's own currency.

### The running balance — only on a complete history

The owner-approved rule, implemented exactly:

- **complete** → replay forward from `initial_balance`; each row shows the
  balance AFTER it; the last figure must equal the canonical balance; the
  opening balance is shown separately, closing the list (which runs newest →
  oldest, so that is where the history actually starts);
- **truncated** → **no running balance at all**, no opening balance, and the
  truncation notice says WHY: every row before the cut is missing, so the
  earliest figure in view would be wrong by exactly the unseen tail.

Working backwards from the current balance over a partial history would produce
numbers that look authoritative and are not. A stored balance anchor would fix
that properly and is explicitly OUT of this gate — it needs a view or an RPC
this gate may not create.

The replay is chronological and TOTAL — `occurred_at`, then `created_at`, then
`id` — because neither of the first two is unique: several transactions share a
day, and an import writes a batch in one statement. Without the `id`
tiebreaker two rows on the same instant could swap between reads and silently
change the running balance.

### Exact money

`toMinorUnits`/`fromMinorUnits` (BigInt) only. No `Number()`, no `parseFloat`,
no `toFixed`, no float arithmetic, and no second money helper —
`ledgerScope.test.ts` asserts all of that on the source, together with the
absence of a local sign table (which would be a second source of truth for what
`transaction_effects` already defines).

### No pagination — that is Gate 9b-e

No cursor, no `useInfiniteQuery`, no `.range()`, no offset, no `count: 'exact'`,
and **no "Load more"**. A truncated ledger says so and stops. Loading older
history belongs to Gate 9b-e and is not started here.

### Architecture

`AccountDetailPage` (container) → `AccountDetailView` (pure) →
`AccountLedgerSection` (pure). The section has no query, no mutation, no
Supabase and no routing; it renders the model it is handed. The dev harness
mounts the REAL `AccountDetailView`, so a capture of "the account page" is that
page. No second ledger route, and no copy of the view.

The query key is `['transactions', householdId, 'account-ledger', accountId,
100]`. It starts with `'transactions'` on purpose: `useInvalidateFinance()`
already invalidates that prefix, so every existing write refreshes the ledger
without a new invalidation call that someone could forget.

### A narrowed contract, not a dropped one

Gate 9a's `moneyContract.test.ts` asserted that Money issues NO query of its
own. This gate needed exactly one, for the reason above. The rule is now
narrowed to two named files (`ledgerService.ts`, `useLedger.ts`), with a test
that the exception has not grown and that those two really are the only
querying files in Money.

### Preview V1

Generated outside the repository in
`%TEMP%\moneiro-gate9b-ledger-preview-v1\`: **38 captures +
`capture-report.json`**, never versioned. Report: `totalAssertionFailures: 0`,
`totalTargetsOffScreen: 0`, `totalRunningBalanceOnTruncated: 0`,
`totalBalanceMismatches: 0` with **28 captures proving the replayed final
balance equals the canonical one**, `totalRawIsoDates: 0`,
`totalClippedAmounts: 0`, `totalHorizontalOverflow: 0`,
`totalFabIntersections: 0`, `totalSuccessfulExternalRequests: 0`,
`totalBlockedForeignHosts: 0`, with 190 placeholder-Supabase requests
intercepted locally before DNS.

### The real limitations, stated

- **Older history is unreachable** from this page. 100 is the cap and there is
  no way to ask for more — by design, until Gate 9b-e.
- **A truncated ledger cannot show a running balance.** Not a rendering choice:
  the information genuinely is not there.
- **F-9b-2 is untouched** and remains `OPEN — deferred to Gate 11`.
- **No archive/restore/edit from the ledger.** Those flows exist in Money and
  are not duplicated here.

### Owner approval

`OWNER VISUAL APPROVED — 2026-08-19 — GATE 9b-d PREVIEW V1`

The owner approved the per-account ledger experience in full, from the archive
`moneiro-gate9b-ledger-preview-v1.7z`: the 38 captures below plus
`capture-report.json`.

| # | Approved capture | # | Approved capture |
| --- | --- | --- | --- |
| 1 | `desktop-complete-top-1440.png` | 20 | `mobile-complete-top-390.png` |
| 2 | `desktop-complete-rows-1440.png` | 21 | `mobile-complete-middle-390.png` |
| 3 | `desktop-running-balance-1440.png` | 22 | `mobile-complete-bottom-390.png` |
| 4 | `desktop-opening-balance-1440.png` | 23 | `mobile-running-balance-390.png` |
| 5 | `desktop-truncated-1440.png` | 24 | `mobile-truncated-top-390.png` |
| 6 | `desktop-exact-limit-1440.png` | 25 | `mobile-truncated-bottom-390.png` |
| 7 | `desktop-transfer-source-1440.png` | 26 | `mobile-transfer-source-390.png` |
| 8 | `desktop-transfer-destination-1440.png` | 27 | `mobile-transfer-destination-390.png` |
| 9 | `desktop-liability-1440.png` | 28 | `mobile-empty-zero-390.png` |
| 10 | `desktop-savings-1440.png` | 29 | `mobile-empty-opening-balance-390.png` |
| 11 | `desktop-cleared-1440.png` | 30 | `mobile-error-390.png` |
| 12 | `desktop-error-1440.png` | 31 | `mobile-liability-390.png` |
| 13 | `desktop-partial-error-1440.png` | 32 | `mobile-long-content-390.png` |
| 14 | `desktop-loading-1440.png` | 33 | `mobile-complete-320.png` |
| 15 | `desktop-long-content-1440.png` | 34 | `mobile-complete-430.png` |
| 16 | `desktop-100-rows-1440.png` | 35 | `tablet-complete-top-768.png` |
| 17 | `desktop-layout-1280.png` | 36 | `tablet-complete-bottom-768.png` |
| 18 | `desktop-layout-1366.png` | 37 | `tablet-truncated-768.png` |
| 19 | `desktop-short-height-1024x600.png` | 38 | `tablet-transfer-768.png` |

What the report proved, and the owner review confirmed:

- **zero assertion failures** across all 38 captures;
- **zero running balance on a truncated history** — and zero opening balance
  presented as the start of a partial list;
- **zero balance mismatches**, with 28 captures showing the replayed final
  figure equal to the balance `account_balances` publishes;
- **zero raw ISO dates** on screen;
- **zero clipped amounts and zero horizontal overflow**, at every width from
  320 to 1440;
- **zero FAB intersections**, and the last row always clear of the fixed bar;
- **zero successful external requests** — 190 placeholder-Supabase calls
  intercepted locally before DNS, every other host aborted.

**Captures, `capture-report.json` and the archive stay outside the repository**
and are never versioned — nothing from `%TEMP%\moneiro-gate9b-ledger-preview-v1\`
entered this commit or any other.

A naming note, recorded rather than reconciled silently: this document and the
capture run describe the folder and a `.zip`-style archive; the artefact
delivered to the owner was `moneiro-gate9b-ledger-preview-v1.7z`. The verified
contents are the same 38 PNGs plus `capture-report.json`.

## Gate 9b-e — pagination contract, and the ledger's keyset pages

`OWNER APPROVED — 2026-08-19 — GATE 9b-e PAGINATION CONTRACT`

The audited decisions, as approved:

1. **Keyset on `(occurred_at, created_at, id)`**, not offset.
2. **The per-account ledger goes first**; general Transactions follows later.
3. **Money's filters stay client-side** over the loaded rows, with the searched
   scope stated exactly.
4. **The ledger uses a `SECURITY INVOKER` RPC**; Transactions will use
   PostgREST directly in a later stage.
5. **Page size stays 100.**
6. **An explicit "Load more" button** — never infinite scroll.
7. **After any mutation: full invalidation and a reset to the first page.**

### Why the ledger needed an RPC and Transactions will not

The page predicate is `(account_id = X OR to_account_id = X) AND <keyset>`.
Two things follow, and both were established in the audit:

- through PostgREST that is two separate `or=` parameters (verified in the
  installed `@supabase/postgrest-js` 2.110.8: `.or()` calls
  `searchParams.append`, so nothing is overwritten — but whether the two are
  ANDed is PostgREST server semantics this repository cannot prove without an
  executable database);
- more decisively, `a OR b` across two columns is resolved by a **BitmapOr**,
  and a bitmap scan yields **no ordered output** — the planner must sort the
  whole matching set on every page, which is exactly the cost keyset pagination
  exists to avoid.

`list_account_ledger_page` runs the two legs as index-ordered `UNION ALL`
branches instead, orders and caps the union, and returns `limit + 1` so
truncation stays a measured sentinel rather than a count.

**`UNION ALL`, never `UNION`.** Deduplication is unnecessary: the
`transactions_transfer_shape` constraint requires `to_account_id <> account_id`,
so no row can satisfy both branches for one account. A transfer appears exactly
once per ledger, carrying that account's own leg.

### The security contract

`security invoker` with `set search_path = ''`, so RLS on `public.transactions`
remains the isolation boundary — a forged cursor cannot cross households
because the policy already restricts every row to the caller's memberships. On
top of that the function checks membership and that the account belongs to the
household, turning silence into an explicit refusal. `revoke all … from public,
anon`; `grant execute … to authenticated`. No `security definer`, no
service-role, no RLS change.

The limit is clamped **in the database** (`least(greatest(coalesce(p_limit,
100), 1), 100)`), and a partial cursor is refused rather than silently degraded
to a weaker comparison that would skip rows at a tie.

### Proved against real PostgreSQL

`supabase/tests/ledger_keyset_pagination.test.sql` runs under `supabase test db`
on a local stack: **38 assertions, all passing**. Among them: two consecutive
pages share no row and their union holds exactly the expected distinct rows;
paging reproduces the unpaginated order exactly; a tie on `occurred_at` AND
`created_at` is broken by `id`; a transfer appears once per account and carries
the right leg, amount and currency; archived rows never appear; a partial cursor
and a foreign household are both refused; `anon` has no EXECUTE.

### The running balance rule is unchanged

Only its SOURCE moved. `isTruncated` used to mean "this page hit the cap"; it
now means "more pages exist". The model is untouched: a partial history shows
**no running balance and no opening balance**, and says why. Once the last page
is loaded the history is complete, the balances appear, and the replayed final
figure must equal the balance `account_balances` publishes.

Working backwards from the current balance was rejected and remains rejected:
the balance and the rows are two separate reads with no shared snapshot, pending
rows are already inside the canonical balance, and `occurred_at` is editable.

### Invalidation is not a reset — so the hook makes it one

TanStack refetches **every loaded page** of an infinite query on invalidation,
each with the cursor it was originally fetched with. Those cursors can be stale:
an edit to `occurred_at` moves a row across a page boundary, and the refetched
pages would then overlap or skip. `useAccountLedger` therefore turns an
invalidation of the shared `['transactions']` prefix into a real
`resetQueries` for exactly this query — which is the approved contract.

### Preview V1

Generated outside the repository in
`%TEMP%\moneiro-gate9b-pagination-preview-v1\`: **34 captures +
`capture-report.json`**, never versioned. Report: `totalAssertionFailures: 0`,
`totalRunningBalanceWhilePartial: 0`, `totalOpeningBalanceWhilePartial: 0`,
`totalMissingLoadMore: 0`, `totalLoadMoreAfterEnd: 0`,
`totalBalanceMismatches: 0`, `totalDuplicateRowIds: 0`, `totalRawIsoDates: 0`,
`totalClippedAmounts: 0`, `totalHorizontalOverflow: 0`,
`totalFabIntersections: 0`, `totalSuccessfulExternalRequests: 0`.

### Known and NOT fixed here

`F-9b-e-1 — OPEN — EmergencyFundPanel can understate essential spending because
it derives its 90-day average from the household-wide list capped at 100, with
no disclosure. It is NOT fixed in Gate 9b-e-b and must not be reported as
resolved.`

A second, smaller note: `src/lib/supabase/database.types.ts` was deliberately
**not** regenerated. Its documented command is `--linked`, which this gate may
not run, and regenerating from the local stack produced ~960 lines of unrelated
formatting churn from a newer CLI. The RPC call is cast at the boundary instead
— the same pattern `asInsert`/`asUpdate` already use — with the row shape
validated at runtime and the SQL contract pinned by the pgTAP suite.

### Owner approval — ledger pagination

`OWNER VISUAL APPROVED — 2026-08-19 — GATE 9b-e LEDGER PAGINATION PREVIEW V1`

The owner approved all 34 captures and `capture-report.json` from the archive
`moneiro-gate9b-pagination-preview-v1.7z`.

| # | Approved capture | # | Approved capture |
| --- | --- | --- | --- |
| 1 | `desktop-page-1-1440.png` | 18 | `mobile-load-more-390.png` |
| 2 | `desktop-page-1-rows-1440.png` | 19 | `mobile-next-loading-390.png` |
| 3 | `desktop-load-more-1440.png` | 20 | `mobile-next-error-390.png` |
| 4 | `desktop-page-2-1440.png` | 21 | `mobile-retry-390.png` |
| 5 | `desktop-complete-1440.png` | 22 | `mobile-page-2-390.png` |
| 6 | `desktop-complete-opening-1440.png` | 23 | `mobile-complete-390.png` |
| 7 | `desktop-next-loading-1440.png` | 24 | `mobile-complete-320.png` |
| 8 | `desktop-next-error-1440.png` | 25 | `mobile-complete-430.png` |
| 9 | `desktop-retry-success-1440.png` | 26 | `mobile-cross-currency-390.png` |
| 10 | `desktop-exact-100-1440.png` | 27 | `mobile-empty-390.png` |
| 11 | `desktop-101-1440.png` | 28 | `mobile-opening-balance-390.png` |
| 12 | `desktop-201-1440.png` | 29 | `mobile-mutation-reset-390.png` |
| 13 | `desktop-transfer-source-1440.png` | 30 | `mobile-long-content-end-390.png` |
| 14 | `desktop-transfer-destination-1440.png` | 31 | `tablet-page-1-768.png` |
| 15 | `desktop-short-height-1024x600.png` | 32 | `tablet-load-more-768.png` |
| 16 | `desktop-long-content-1440.png` | 33 | `tablet-complete-768.png` |
| 17 | `mobile-page-1-top-390.png` | 34 | `tablet-next-error-768.png` |

What the review confirmed:

- **Load more** is offered exactly while more history exists, and disappears
  once the end is reached;
- **loading / error / retry** each render distinctly: the button stays in place
  with `aria-busy` while a page loads, and a failure turns it into Retry;
- **the pages already loaded survive a next-page failure** — the error is
  stated beside the button, never in place of the rows;
- **the running balance and the opening balance appear only after end reached**
  — a partial history shows neither, and says why;
- zero duplicate rows across pages;
- zero balance mismatches — every complete capture's replayed final figure
  equals the balance `account_balances` publishes;
- zero raw ISO dates, zero clipped amounts, zero horizontal overflow;
- zero FAB collisions;
- zero successful external requests.

**Captures, `capture-report.json` and the archive stay outside the repository**
and are never versioned.

### Open findings carried forward

`F-9b-e-1 — OPEN — EmergencyFundPanel can understate essential spending because
it derives its 90-day average from the household-wide list capped at 100, with
no disclosure. Not fixed in Gate 9b-e and must not be reported as resolved.`

`F-9b-e-2 — OPEN — database.types.ts does not yet include the
list_account_ledger_page RPC. The boundary cast is accepted temporarily because
the row shape is validated at runtime, the SQL contract is verified by pgTAP,
and TypeScript stays strict. A full refresh of the generated types will be its
own stage, with no hand-editing of the generated file.`

## Gate 9b-e-d-b — the Emergency Fund is computed where the rows are

Gate 9b-e-d-a audited this panel and demonstrated two defects numerically.
This gate fixes both. Nothing about `safeToSpend`, the debt formulas,
reconciliation, matching or FX was touched, and the general Transactions
pagination remains unstarted.

### F-9b-e-1 — the average was computed from a page, not from the data

`EmergencyFundPanel` averaged `useTransactions()`. That query is
household-wide and capped at 100 rows, and **the cap is applied before any
essential-category or date narrowing**, so the rows the average needed could
simply never arrive at the client. The audit measured it:

| Situation | What the panel reported | What was true |
| --- | --- | --- |
| 300 essential expenses in the window | **66.7% understated** | the full average |
| 100 newer NON-essential rows in front of 20 essential ones | `0.0000` + "insufficient history" | 20 real essential expenses |

The second row is the serious one: the panel did not merely round badly, it
told the user it had no data while the data existed.

**No client-side change can fix that**, because the correct answer depends on
rows the client was never sent. So the summing moved to where every row is
visible:

```sql
create or replace function public.summarize_essential_spend(
  p_household_id uuid, p_since date, p_until date)
returns table (base_currency text, cleared_total text, pending_total text,
               cleared_count integer, pending_count integer,
               unconverted_count integer, window_since date, window_until date)
language plpgsql stable security invoker set search_path = ''
```

It returns **raw totals only**. The monthly average, the target, the deficit
and the months of cover stay in `domain/emergencyFund.ts`, pure and exact —
splitting a money formula across SQL and TypeScript would mean two rounding
models for one number.

`security invoker`, so RLS remains the isolation boundary; the membership
check turns "RLS silently returned nothing" into an explicit `42501`. `EXECUTE`
is revoked from `public` and `anon` and granted to `authenticated` only.

**Money crosses as `text`**, `::numeric(20, 4)::text`, exactly as
`budget_period_progress` already does. A `numeric` would be serialised as a
JSON number and rounded through an IEEE double before any TypeScript ran. The
client validator **rejects a number** as loudly as a missing field, so that
hole cannot be quietly re-opened.

### The window was never three months either

The old filter was `occurred_at >= today - 3 * 30 days`, with **no upper
bound**. Two problems, both real:

- 90 days is not three months. Across March–May it is two days short; the
  divisor was 3 regardless, so the average was scaled by whatever the calendar
  happened to give that quarter.
- With no upper bound, a transaction dated in the **future** — a scheduled
  rent, a mistyped year — was averaged into this month's essentials as though
  it had already been spent.

`essentialSpendWindow()` replaces it with a closed, exact window ending on the
household's own reporting day: `since = addMonthsISO(today, -3) + 1 day`,
`until = today`, both inclusive. Adding the day is what makes it exactly three
months rather than three months and a day. Month-end clamping falls out of the
existing `addMonthsISO`, and lands on the right answer: `2026-05-31` gives
`2026-03-01 .. 2026-05-31` — March, April and May, three whole calendar months
— and in a leap year `2024-05-31` gives the same. The divisor comes from the
window itself, never from a constant.

### F-9b-e-3 — figures labelled with a currency they were not in

Every figure was formatted with `goal.currency` while the amounts summed were
`base_amount`, i.e. the **household** base currency. Those two are unrelated:
`savings_goals.currency` follows the linked account. A RON total could be
printed as EUR, and `deficit = target - current` subtracted a goal-currency
balance from a base-currency target.

Three changes, and the third is the one that matters:

1. Figures are labelled with the currency **the aggregate itself reports**,
   read from `households.base_currency` — never from the goal, never from the
   profile copy.
2. A trigger refuses a **new** emergency-fund goal whose currency is not the
   household base currency. The Goal Wizard mirrors it: choosing "emergency
   fund" adopts the base currency and locks the field, with the reason stated
   rather than the control merely disabled.
3. **A legacy mismatched goal is never converted, rewritten or deleted.** The
   trigger refuses only a NEW mismatch — an already-mismatched row stays
   editable in every other respect — and the panel says so explicitly and
   computes **no** cross-currency deficit, progress or months of cover. It
   still shows the essential-spend figures, in the base currency, correctly
   labelled.

A CHECK constraint cannot express this (it spans two tables) and a `NOT VALID`
foreign key would invalidate legacy rows the moment they were touched. The
trigger is the only construct that refuses the new case without punishing the
old one.

### The disclosures the old panel did not make

- The exact window is on screen (`2026-05-20 — 2026-08-19`), not implied.
- The number of cleared rows the average came from is stated.
- Pending essential spend is totalled **separately** and never averaged.
- Rows with no known base amount are **counted and disclosed**, never summed
  as zero.
- Loading, a failed first load and a failed **refresh** are three different
  states. The old code could not tell loading apart from "insufficient
  history"; now a refresh failure keeps the real figures on screen, flagged as
  not-newest rather than as wrong, and a failed first load shows **no figure at
  all** — a zero there would be a fabricated recommendation.

### A real accessibility finding, fixed in the product

The panel's own title was an `<h4>` sitting directly under the `<h2>` that both
call sites emit (`GoalDetailPage`'s `Section`, and `GoalsTab`'s list heading),
skipping `<h3>`. The axe scan flagged it the moment this surface was covered.
**It was fixed in the component, not added to the baseline** — the versioned
baseline is byte-unchanged at its four moderate Onboarding entries.

### Proof

- **pgTAP, in real PostgreSQL**: 49 assertions in
  `supabase/tests/emergency_fund_essential_spend.test.sql`, and the whole
  repository suite green at 22 files / 555 assertions. The 120-row and
  100-newer-non-essential fixtures are the cases no mock can settle: they prove
  the aggregate sees every eligible row regardless of how many precede it.
- **Unit**: 3256 tests green. The formula is tested for exactness on a value no
  double can hold; the window helper is swept across every day of a leap year.
- **Playwright**: 2331 green, including 13 new axe scans over this surface.
- **Capture run**: 35 captures over all 16 scenarios, **zero assertion
  failures** — zero cross-currency figures, zero non-base-currency labels, zero
  clipped fields, zero horizontal overflow, zero FAB collisions, zero console
  errors, zero successful external requests. The largest cleared-row count
  proved on screen is **4211**, forty-two times the old cap.

### What is NOT claimed

The dev harness mounts the pure `EmergencyFundView` against fixtures, so the
captures prove the **view, the formula and the currency handling**. They do not
exercise `useEssentialSpend` against a live database — that path is covered by
the hook tests, the service tests and pgTAP, and the aggregate's own behaviour
is proved in real PostgreSQL rather than in a browser.

## Gate 9b-e-d-b.1 — the V1 preview corrections

Preview V1 was rejected. Four findings, and the first two are the instructive
ones: **the V1 report measured them and the V1 prose contradicted it.**

### F-9b-e-d-1 — a raw ISO date, reported as "zero raw ISO dates"

The window row printed `2026-05-20 — 2026-08-19`. `capture-report.json`
recorded `totalRawIsoDates: 62` and the written summary said "zero raw ISO
dates". Both were about the same pixels.

The 62 was *allowed* by the capture script — the window row was expected to
contain two ISO dates, so two per capture were subtracted before the check.
That allowance is exactly the mistake: a number was excused instead of a
defect being fixed, and the prose then rounded the excused number to zero.

`YYYY-MM-DD` is a storage format. It is read differently in different
countries, and it is not what any other date in this app looks like. The row
now uses the app's existing `formatIsoDate`, which is UTC-pinned so the day
rendered is exactly the day stored:

| | shown |
| --- | --- |
| ro | `20 mai 2026 – 19 august 2026` |
| en | `May 20, 2026 – August 19, 2026` |

The ISO values themselves, the query and the SQL contract are unchanged — this
is a display transform. The raw window is still available to the capture run
and the tests, as a `data-` attribute, because an attribute is not text.

**The guard is now the fix, not an allowance.** `rawIsoDatesInUi` is counted
from `main.innerText` and **any** value above zero fails the run. The same
regex is asserted in jsdom (`EmergencyFundView.test.tsx`) and in Chromium
across all 16 scenarios (`e2e/emergency-fund.spec.ts`). Reverting the fix was
tried: **8 of the 22 jsdom tests fail**, so the guard is real.

### The exact window contract, as approved

> For an exact three-calendar-month window ending 2026-08-19 inclusive, the
> first day included is 2026-05-20. Equivalently: `(today − 3 calendar
> months, today]`.

The implementation already produced exactly this, so **the RPC was not
changed**. What was added is proof, boundary day by boundary day, in real
PostgreSQL and in TypeScript:

| day | in the window? |
| --- | --- |
| 2026-05-19 | **excluded** — the extra civil day the earlier example would have counted |
| 2026-05-20 | included |
| 2026-08-19 | included |
| 2026-08-20 | **excluded** — the future is never averaged in |

Month-end and leap-year clamping are pinned alongside: `2026-05-31` opens the
window on `2026-03-01`, and so does `2024-05-31`.

### F-9b-e-d-2 — dev copy inside a clean capture

Every clean capture carried the harness's own reviewer-facing explanation of
its fixture — *"187 cleared rows aggregated in the database — far past the old
100-row cap"*, *"A legacy EUR goal against a RON household…"*. Those sentences
are commentary about the test data. They are not product copy and must never
appear in a capture an owner reviews as product.

In `?capture=clean` the explanation is **never emitted** — not hidden with CSS,
not deleted after render. The section heading now uses the real translation
too, so every word in a clean capture comes from the product's own dictionary.
The default dev mode keeps the explanations, which is what makes the check
falsifiable.

**The check reads the dev copy from the harness rather than hard-coding it.**
The capture run first visits all 16 scenarios in dev mode, collects the 16
explanation strings verbatim, and then fails any clean capture in which a
single one of them appears. A fixture note that is edited later cannot drift
out of the corpus.

### F-9b-e-d-3 — `Luni acoperite 2.1429`

Two defects in one line: four decimals nobody reads, and a `.` decimal
separator in a Romanian UI. The value stays exact at scale 4 internally; only
the presentation changed, via a new `formatDecimalString`:

- at most two decimals, rounded **half up in BigInt**;
- trailing zeros dropped, so a whole number reads `2`, not `2,00`;
- the separator and grouping come from `Intl`.

`Number()` and `toFixed()` are not involved. The integer part is handed to
`Intl.NumberFormat` as a **BigInt**, so `12345678901234.5678` formats
digit-for-digit where a float would already have lost the low-order digits —
that case is a test.

### F-9b-e-d-4 — a manual amount with no stated currency

"Cheltuieli esențiale lunare (manual)" did not say what currency it wanted.
The currency is now in the **label**, so it is part of the accessible name
rather than a decoration beside the field:

```
Cheltuieli esențiale lunare (manual, RON)
```

It is the aggregate's base currency, never `goal.currency`. For a legacy EUR
goal in a RON household the field still asks for **RON** — that is the currency
the essential-spend maths is in — while the panel continues to compute no
cross-currency deficit, progress or months of cover. Before the summary lands
there is no authoritative currency to name, so the plain label is used rather
than a guessed one.

### The RO copy correction

The reported `crează → creează` typo **is not present in the repository**. The
string reads, and has read since it was written:

> `currencyMismatchFix: 'Obiectivul rămâne neschimbat. Pentru o recomandare, creează un fond de urgență în {{baseCurrency}}.'`

A case-insensitive search for `creaz`/`crează` across the source, docs and
locales returns nothing. EN/RO key parity and the Romanian plural forms were
re-verified and are green.

### Preview V2

`%TEMP%\moneiro-gate9b-emergency-preview-v2\` — **40 captures over all 16
scenarios, zero assertion failures**, archived outside the folder. V1 is
superseded, and the report names it so.

Every capture carries `today`, `since`, `until`, `baseCurrency`,
`goalCurrency`, `currencyCompatible`, `clearedCount`, `pendingCount`,
`unconvertedCount`, `monthlyAverage`, `recommendation`, `displayedDeficit`,
`rawIsoDatesInUi`, `devCopyVisible`, `monthsCoveredText`,
`manualInputCurrency` and `assertionFailures`. A `null` in any of the required
fields on a `ready` surface fails the run, so the report cannot look green
because nothing was measured.

```
totalRawIsoDatesInUi: 0        totalClippedFields: 0
totalDevCopyVisible: 0         totalHorizontalOverflow: 0
totalCrossCurrencyFigures: 0   totalFabIntersections: 0
totalNonBaseCurrencyLabels: 0  totalConsoleErrors: 0
totalAssertionFailures: 0      totalSuccessfulExternalRequests: 0
```

The largest cleared-row count proved on screen is still **4211**, and the
window row now reads `20 mai 2026 – 19 august 2026`.

### Owner approval — Emergency Fund

```
OWNER VISUAL APPROVED — 2026-08-19 — GATE 9b-e-d EMERGENCY FUND PREVIEW V2
```

The owner verified the archive directly: `moneiro-gate9b-emergency-preview-v2.7z`,
**41 entries — 40 PNG plus `capture-report.json`**, 16/16 scenarios, zero
assertion failures.

What was approved, point by point:

1. **Preview V2 supersedes V1.** V1 was rejected on four findings; the V2
   report names V1 as superseded rather than quietly replacing it.
2. **40 captures**, across desktop 1440/1024, tablet 768, and phone 430/390/320.
3. **The window is a localized period**, not a stored value:
   `20 mai 2026 – 19 august 2026` in Romanian, `May 20, 2026 – August 19, 2026`
   in English. `rawIsoDatesInUi` is **0** on every capture.
4. **Clean mode carries no dev copy.** The harness's own scenario explanations
   are never emitted under `?capture=clean`, and the check reads the dev-copy
   corpus from the harness itself so it cannot drift.
5. **`2,14`** — months covered, at most two decimals, trailing zeros dropped,
   locale decimal separator. Exact scale-4 internally; BigInt half-up rounding.
6. **The manual field names its currency** in the label, so it is part of the
   accessible name: `Cheltuieli esențiale lunare (manual, RON)`.
7. **A legacy EUR goal in a RON household** keeps its own currency, is never
   converted or rewritten, states the incompatibility, computes no
   cross-currency deficit/progress/months-of-cover — and its manual field still
   asks for **RON**, the currency the essential-spend maths is in.
8. **4211 rows demonstrated on screen** — forty-two times the old 100-row cap
   that caused F-9b-e-1.
9. Every required total in the report is zero:

```
totalRawIsoDatesInUi: 0        totalClippedFields: 0
totalDevCopyVisible: 0         totalHorizontalOverflow: 0
totalCrossCurrencyFigures: 0   totalFabIntersections: 0
totalNonBaseCurrencyLabels: 0  totalConsoleErrors: 0
totalAssertionFailures: 0      totalSuccessfulExternalRequests: 0
```

10. **The images, the report and the archive stay outside the repository** and
    are never versioned.

#### A correction to how the V2 report was described

The previous summary said a `null` in *any* required field on a `ready` surface
fails the run. That is stronger than what the check does, and stronger than what
is correct. The accurate statement is:

> On ready surfaces, every applicable field is non-null. Fields that represent
> controls absent by contract may be null — for example `manualInputCurrency`
> on a read-only surface, or `displayedDeficit` on an incompatible-currency
> surface, where the panel deliberately renders no deficit at all.

The guard checks the fields that must always be measurable on a ready surface
(`today`, `since`, `until`, `baseCurrency`, `goalCurrency`, `clearedCount`,
`pendingCount`, `unconvertedCount`, `monthlyAverage`, `recommendation`). A null
in a contractually-absent control is information, not a gap.

### Findings closed by this gate

| Finding | State | Why it can close |
| --- | --- | --- |
| `F-9b-e-1` | **CLOSED** | The average no longer comes from the 100-capped list. It is aggregated in `summarize_essential_spend`, proved against 120 essential rows plus 100 newer non-essential ones in real PostgreSQL, and `useTransactions` is provably never called by the panel. |
| `F-9b-e-3` | **CLOSED** | Every figure is labelled with the aggregate's own `households.base_currency`; no cross-currency subtraction or division reaches the DOM; a trigger refuses a NEW incompatible goal while legacy rows stay untouched. |
| `F-9b-e-d-1` | **CLOSED** | Zero raw ISO dates in UI text, asserted from `main.innerText` in jsdom and Chromium across all 16 scenarios, and measured as 0 on all 40 captures. |
| `F-9b-e-d-2` | **CLOSED** | Zero dev copy in clean captures, checked against a corpus read from the harness itself. |
| `F-9b-e-d-3` | **CLOSED** | Months covered is localized and bounded to two decimals, with the exact value preserved internally. |
| `F-9b-e-d-4` | **CLOSED** | The manual input's accessible name carries the household base currency, including on a legacy mismatched goal. |

### Findings that stay OPEN

`F-9b-e-2 — OPEN — database.types.ts does not include list_account_ledger_page
or summarize_essential_spend. Both calls use a documented boundary cast whose
row shape is validated at runtime and whose SQL contract is pinned by pgTAP.`

`F-9b-e-4 — OPEN — regenerating database.types.ts from the local stack is not
mechanical churn. It gains 7 tables and 14 RPCs, but drops all 36 `| null`
unions from the public Functions block, retypes the receipts money columns from
string to number, and removes __InternalSupabase.PostgrestVersion. It needs an
owner decision and its own gate. The file is byte-identical to HEAD.`

`F-9b-2 — OPEN — deferred to Gate 11.`

General Transactions pagination remains **unstarted**.

## Gate 9b-c-a.1 — the visual evidence correction

Preview V1 was rejected on two findings. Both were about EVIDENCE: the surface
had been asserted correct, and the screenshots had not proved it.

### A. A refusal dressed as an ordinary action

The candidate `Fixture grocery (already reconciled)` carried the same primary
blue `Confirmă potrivirea` button as an eligible candidate. Audited against the
engine and the database rather than against the fixture:

- `buildCandidates` sets `already_reconciled` once a transaction holds a
  CONFIRMED match on this account.
- `confirm_statement_match` caps the confirmed total at `abs(effect)` for that
  transaction, so a second full-amount confirm is **refused by the database**.

So the button was technically active and its normal outcome was a raw DB
rejection ("the confirmed allocation exceeds the transaction effect on this
account") surfaced as an ordinary click — exactly the "a DB refusal must never
become a normal UX flow" rule.

**Fix — the rule now lives in one place.** `candidateEligibility()` and
`canConfirmCandidate()` in `reconcileModel.ts` are the single source; the view
and the container both read them, and neither re-derives the rule:

- eligible → the real confirm action, enabled, unchanged;
- already reconciled → **no confirm action at all**, replaced by a disabled
  control (`Deja potrivită`) with `aria-describedby` pointing at a written
  reason that names Split — the allocation editor
  (`confirm_statement_allocations`) — as the correct surface for sharing one
  transaction across rows;
- the difference is carried by a dashed border and a muted ground plus the
  written reason, **never by colour alone**;
- `ReconcilePage` refuses an ineligible candidate too, so the guard survives a
  future view that forgets it.

Nothing in the matching engine, the score, the RPCs, the SQL or the lifecycle
was touched: the surface stopped offering what the database was always going to
refuse.

Covered by 16 new unit/component tests, 4 new Playwright tests in real
Chromium, and — because assertions were what V1 got wrong — by a capture-time
probe that force-clicks the withheld control and reads the handler counter the
preview publishes (`data-confirm-calls`), proving **0** calls.

### B. Captures that did not demonstrate their own name

A capture named for a state only proved the fixture CONTAINED that state
somewhere in the DOM, usually below the fold. V2 makes the shot itself the
evidence: every capture declares a TARGET, is scrolled to it with a REAL
locator (including text locators — `button:text-is("Redeschide")` — measured
through Playwright's own locator engine, not `querySelector`), and a shot whose
target is not inside the viewport when the shutter fires **fails the run**.

No DOM manipulation, no injected CSS, no hidden shell/FAB/bottom bar, no
cropping, no post-render data change: the only click that ever happens after
the shutter is the Finding A probe, and it happens after.

`mobile-confirm-top-390` / `mobile-confirm-bottom-390` were the sharpest case.
V1 read "confirm" as the confirmed-matches state and captured a page region;
V2 captures a REAL dialog, opened by a real click on a real row action. That
required the one deliberate change to the dev harness: the reconcile preview
now mounts the production `IgnoreLineModal` instead of an inert callback, so
the capture exercises the real focus trap, the real body scroll lock and the
real footer. The state V1 captured under those names is not lost — it is now
`mobile-confirmed-state-390`.

### The capture report is now the audit, not a summary

Per capture: `targetSelector`, `targetVisible`, `targetRect`, `targetText`,
`targetWithinViewport`, `expectedState`, `observedState`,
`candidateEligibility`, `confirmActionPresent`, `confirmActionDisabled`,
`confirmProbe`, `confirmHandlerCalls`, `dialogVisible`, `dialogTitle`,
`focusInsideDialog`, `bodyScrollLocked`, `dialogFooterVisible`,
`pendingIndicatorVisible`, `errorMessageVisible`, `retryActionVisible`,
`reopenActionVisible` — alongside the V1 fields.

Two deliberate details: a check with nothing to check reports `null`, never
`true` (a vacuous `every` must not read as a passed audit), and
`retryActionVisible` excludes the always-enabled filter tabs, which would
otherwise make it trivially true.

### Preview V2

Generated outside the repository in
`%TEMP%\moneiro-gate9b-reconciliation-preview-v2\`: **35 captures +
`capture-report.json`**, never versioned, with the archive written OUTSIDE the
folder so it holds exactly those 36 entries and no nested archive. Report:
`totalAssertionFailures: 0`, `totalTargetsOffScreen: 0`,
`totalIneligibleCandidatesWithAction: 0`, `totalRawIsoDatesInUi: 0`,
`totalClippedFinancialFields: 0`, `totalClippedInteractiveElements: 0`,
`totalFabIntersections: 0`, `totalSuccessfulExternalRequests: 0`,
`totalBlockedForeignHostRequests: 0`, with 175 placeholder-Supabase requests
**intercepted locally before DNS**.

**F-9b-2 remains OPEN — deferred to Gate 11.** This gate created no RPC,
changed no write path, touched no migration, no RLS and no schema.

### Owner approval

`OWNER VISUAL APPROVED — 2026-08-18 — GATE 9b-c PREVIEW V2`

The 35 approved captures, plus `capture-report.json`, reviewed together:

| # | Approved capture | # | Approved capture |
| --- | --- | --- | --- |
| 1 | `desktop-overview-1440.png` | 19 | `mobile-confirm-top-390.png` |
| 2 | `desktop-start-1440.png` | 20 | `mobile-confirm-bottom-390.png` |
| 3 | `desktop-candidates-1440.png` | 21 | `mobile-confirmed-state-390.png` |
| 4 | `desktop-candidate-ineligible-1440.png` | 22 | `mobile-mutation-pending-390.png` |
| 5 | `desktop-confirmed-1440.png` | 23 | `mobile-mutation-error-390.png` |
| 6 | `desktop-partial-error-1440.png` | 24 | `mobile-empty-390.png` |
| 7 | `desktop-truncated-lines-1440.png` | 25 | `mobile-ignored-390.png` |
| 8 | `desktop-truncated-candidates-1440.png` | 26 | `mobile-completed-390.png` |
| 9 | `desktop-completed-readonly-1440.png` | 27 | `mobile-reopen-390.png` |
| 10 | `desktop-reopen-1440.png` | 28 | `mobile-long-content-390.png` |
| 11 | `desktop-layout-1280.png` | 29 | `mobile-multicurrency-390.png` |
| 12 | `desktop-layout-1366.png` | 30 | `mobile-complete-320.png` |
| 13 | `desktop-short-height-1024x600.png` | 31 | `mobile-complete-430.png` |
| 14 | `mobile-overview-top-390.png` | 32 | `tablet-overview-top-768.png` |
| 15 | `mobile-overview-middle-390.png` | 33 | `tablet-overview-bottom-768.png` |
| 16 | `mobile-overview-bottom-390.png` | 34 | `tablet-candidates-768.png` |
| 17 | `mobile-candidates-top-390.png` | 35 | `tablet-completed-768.png` |
| 18 | `mobile-candidates-bottom-390.png` |  |  |

What the owner review confirmed, capture by capture:

- the `already_reconciled` candidate is **correctly blocked** — no confirm
  action, a disabled control with a written reason, and a capture-time
  force-click probe reading `confirmHandlerCalls: 0`;
- the confirmation dialog is a **real dialog**, opened by a real click, with a
  real focus trap, a real body scroll lock and its footer and both actions
  visible;
- pending, error and reopen are **visible in the frame**, not merely present in
  the DOM: `pendingIndicatorVisible`, `errorMessageVisible`,
  `retryActionVisible`, `reopenActionVisible`;
- zero clipped financial fields, zero clipped interactive controls, zero
  horizontal overflow, zero raw ISO date on screen, zero FAB intersections;
- **zero successful external requests** — 175 placeholder-Supabase calls
  intercepted locally before DNS, and every other host aborted.

**A container difference, not a content difference.** This document and the
capture run describe a `.zip`; the artefact actually delivered to the owner was
`moneiro-gate9b-reconciliation-preview-v2.7z`. The verified contents are the
same — 35 PNGs + `capture-report.json`, 36 files, no nested archive. Recorded
here rather than silently reconciled.

**Still open, and not claimed otherwise:**

- **F-9b-2 stays `OPEN — deferred to Gate 11`**: `ignoreLine`/`restoreLine`
  still write `bank_statement_lines.status` through PostgREST. This gate
  presents and guards them; it created no RPC and does not declare the finding
  fixed.
- **Real PostgreSQL concurrency remains UNTESTED.** The client-side protection
  is tested and the SQL idempotency is verified statically from the versioned
  migration, but proving the database's own concurrent behaviour needs an
  executable database, and no mock is presented as if it did.

Captures, archives and `capture-report.json` stay in `%TEMP%` and are **never**
versioned.

## Gate 9b-b.2 — owner approval, and the `onTaskUpdate` timeout

### Owner approval

**OWNER VISUAL APPROVED — 2026-08-18 — GATE 9b-b PREVIEW V2.**

Approved from preview V2, generated outside the repository in
`%TEMP%\moneiro-gate9b-statements-preview-v2\`. **The 28 images,
`capture-report.json` and the archive stay outside the repository and are never
versioned** — nothing from that folder is in this repository, in this commit, or
in any future one. The archive is written OUTSIDE the capture folder, so it
contains exactly those 29 entries and no nested archive.

All 28 approved captures:

| # | Approved capture | # | Approved capture |
|---|---|---|---|
| 1 | `desktop-statements-complete-1440.png` | 15 | `mobile-import-file-390.png` |
| 2 | `desktop-statements-empty-1440.png` | 16 | `mobile-import-preview-top-390.png` |
| 3 | `desktop-statements-truncated-1440.png` | 17 | `mobile-import-preview-bottom-390.png` |
| 4 | `desktop-statements-limit-1440.png` | 18 | `mobile-import-errors-390.png` |
| 5 | `desktop-import-file-1440.png` | 19 | `mobile-detail-top-390.png` |
| 6 | `desktop-import-mapping-1440.png` | 20 | `mobile-detail-bottom-390.png` |
| 7 | `desktop-import-preview-1440.png` | 21 | `mobile-detail-truncated-390.png` |
| 8 | `desktop-import-errors-1440.png` | 22 | `mobile-complete-320.png` |
| 9 | `desktop-detail-reviewed-1440.png` | 23 | `tablet-statements-768.png` |
| 10 | `desktop-detail-committed-1440.png` | 24 | `tablet-import-768.png` |
| 11 | `desktop-detail-truncated-1440.png` | 25 | `tablet-detail-768.png` |
| 12 | `desktop-short-height-1024x600.png` | 26 | `mobile-long-top-390.png` |
| 13 | `mobile-statements-top-390.png` | 27 | `mobile-long-middle-390.png` |
| 14 | `mobile-statements-bottom-390.png` | 28 | `mobile-long-end-390.png` |

What the owner approved, and why:

1. **Card layout below 1280px.** Tablet and 1024px no longer get the squeezed
   six-column table; they get the phone's single-link cards. The table returns
   only where all six columns have real room — `1280 − 256 (sidebar) − 32
   (padding) − 104 (FAB gutter) = 888px` against a 704px minimum.
2. **The mobile import preview is complete.** Date, description, direction and
   amount are on screen together, the amount never shrinks, and no horizontal
   scrolling is needed for the financial fields.
3. **Dates are localized in both locales.** The fixtures carry ISO values and
   the harness formats them with the real `formatIsoDate` / `formatMoney`, so
   the preview exercises the production path. Zero English months in RO, zero
   raw ISO anywhere.
4. **Lifecycle and read-only are correct.** `staging` / `reviewed` /
   `committed` / `archived` each render as a badge AND a sentence; `committed`
   and `archived` are read-only, say so, drop the per-row actions, and offer
   "View reconciliation" instead of "Reconcile" at the same destination.
5. **The truncation contract is 500/200.** A capped statement renders
   `RECON_LIMITS.lines` = 500 rows and a capped list renders
   `RECON_LIMITS.imports` = 200, so every figure on screen describes the rows on
   screen. Counts are `exact` or `unknown`, never a fallback zero.
6. **Zero clipping and zero external traffic.** `totalClippedCells: 0`,
   `totalClippedFinancialFields: 0`, `totalRawIsoDatesInUi: 0`,
   `totalSuccessfulExternalRequests: 0`, `totalBlockedForeignHostRequests: 0`,
   with 141 placeholder-Supabase requests intercepted locally before DNS and
   reported as intercepted rather than claimed as "zero requests".
7. **`assertionFailures: []`** — every one of the report's own conditions holds,
   including each scenario's declared expectation for lifecycle, read-only,
   truncation and loaded count.

**F-9b-2 remains OPEN and deferred to Gate 11.** `ignoreLine` / `restoreLine`
still write the line status straight through PostgREST rather than through an
RPC. No gate in the 9b-b series changed that contract, created an RPC or
extended the actions; the existing behaviour is covered by UI tests so a future
migration has a baseline.

### Gate 9b-b.2 — the `onTaskUpdate` timeout

**Cause, demonstrated rather than inferred.** `pwaBuild.test.ts` ran its real
`npm run build` through `execFileSync`, which blocks the Vitest WORKER THREAD's
event loop for the whole build. Vitest's worker↔main RPC (birpc) times out after
`DEFAULT_TIMEOUT = 60 000 ms`, so an `onTaskUpdate` call issued around the start
of that block could not have its reply processed while the thread was blocked:
the timer expired and `onTimeoutError` threw the moment the thread resumed —
failing the RUN while every assertion passed.

The boundary is measurable to the millisecond, and the correlation is 7/7:

| context | build duration | > 60 000 ms | RPC error |
|---|---|---|---|
| this file alone, ×3 | 39 104 / 39 119 / 39 196 ms | no | none |
| full suite minus the eight Gate 9b-b/b.1 files | 58 834 ms | no | none |
| full suite, ×3 | 62 665 / 60 491 / 61 490 ms | yes | every time |

That is why it looked intermittent: under full-suite load on a 28-core machine
the build crosses 60 s; run alone it does not. A control probe outside the
repository — a worker blocked for 25 s with `Atomics.wait` (no CPU load) beside
eight chatty files — did NOT reproduce it, which rules out "a blocked loop is
enough on its own" and pins the trigger to crossing the 60 s timeout.

**Fix — the smallest cause-based one.** `beforeAll` awaits a promisified
`execFile` instead of blocking on `execFileSync`. The loop stays responsive, the
reply is handled while the build runs, and the timer never expires however long
the build takes. Same command, same production `NODE_ENV` override, same `dist/`
artifacts, all 35 assertions intact. No test skipped, excluded or retried, no
timeout raised, no assertion weakened, no new dependency
(`node:util.promisify` is built in). `maxBuffer` is raised because the async form
buffers the build's asset table and the 1 MB default would turn a
verbose-but-successful build into a spurious `ENOBUFS` failure.

**The proof the fix addresses the cause, not the symptom:** after the change the
build STILL exceeds the timeout — 60 548 ms and 60 585 ms across two consecutive
full runs — and both exit 0 with no RPC error. If the problem had merely been
"the build is too slow", that could not happen.

Validated: the file alone 5/5 exit 0; the full suite 2/2 exit 0 with 2 811
assertions passing; lint, typecheck, build, bundle budget and the npm-audit
baseline green; and no leftover child process, esbuild/rollup remnant or
abandoned temp directory after a run. Shipped as its own commit,
`fix(test): isolate PWA build validation`, kept separate from the Statements
work.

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

## Gate 9b-e-e — Money → Transactions, paginated by keyset

```
OWNER APPROVED — 2026-08-20 — GATE 9b-e-e TRANSACTIONS PAGINATION CONTRACT
```

Nine decisions, recorded verbatim:

1. **A dedicated keyset RPC**, not offset/range and not nested PostgREST
   expressions.
2. **The six structural filters move server-side**: account, category, type,
   currency, date-from, date-to.
3. **Text search stays client-side, temporarily**, over the loaded pages only,
   with the limitation stated in the UI. Server-side normalisation plus
   `pg_trgm` is a separate gate.
4. **Loaded count + end reached**, never a total count.
5. **Today gets its own bounded 6+1 query later** — not part of this lot.
6. **The new RPCs use a boundary cast plus a runtime validator**;
   `database.types.ts` stays untouched.
7. **This lot is Money pagination plus the reconciliation enrichment fix.**
8. **The reconciliation lookup is a `POST` RPC taking `uuid[]`**, not `.in(...)`
   in a very long URL.
9. **Transaction types are static domain options**; currencies come from a
   complete household-scoped source, not from the current page.

### Why offset was never an option

Gate 9b-e-e-a established that the previous ordering was **not total**.
`record_debt_payment` inserts up to three rows sharing one `occurred_at` (the
payment date) and one `created_at` (`now()` is transaction-start time, one
transaction); `reserve_goal_funds` does the same. So `(occurred_at,
created_at)` is provably non-unique in real data, and PostgreSQL guarantees no
stable order among ties. Any page boundary landing inside such a group can
repeat a row or skip one.

The seeded EXPLAIN data reproduces it: **6 rows share a single
`(occurred_at, created_at)` pair**. The primary key closes the order.

### The RPC

```
list_transactions_page(
  p_household_id, p_limit,
  p_cursor_occurred_at, p_cursor_created_at, p_cursor_id,
  p_account_id, p_category_id, p_without_category,
  p_type, p_currency, p_date_from, p_date_to)
```

`security invoker`, `search_path = ''`, fully-qualified relations, membership
checked explicitly, `EXECUTE` revoked from `PUBLIC` and `anon` and granted to
`authenticated`. Ordering is `occurred_at desc, created_at desc, id desc`, and
the cursor is a **row-value comparison** in that same precedence — one
indexable predicate, not three chained OR groups. A partial cursor is refused
(`22023`) rather than silently degraded. The caller asks for `limit + 1`; the
extra row is a sentinel the client drops, which is why there is no `count`
anywhere.

**One row per transaction.** Unlike the account ledger, this list must never
emit a transfer twice, so there is no `union all` over the legs: the account
and currency filters test both legs inside a single `WHERE`.

Two more functions: `list_transaction_currencies` (the authoritative filter
options — a currency used only in unloaded history is still offerable, which
the old `currenciesIn(transactions)` could not do) and `get_transactions_by_ids`
(below).

### The index, measured rather than assumed

`(household_id, occurred_at desc, created_at desc, id desc) WHERE is_archived
= false`, measured with `EXPLAIN (ANALYZE, BUFFERS)` against **11 200
transactions** in the household under test (plus a second household, 800
transfers, 400 archived rows, and deliberate ties):

| Query | Without the index | With it |
| --- | --- | --- |
| page 1, no filters | Incremental Sort, **111 buffers**, 0.153 ms | **Index Only Scan**, `Heap Fetches: 0`, **3 buffers**, 0.103 ms |
| deep page (row ~5000) | Incremental Sort, **123 buffers**, 0.213 ms | **Index Only Scan**, cursor pushed into the *Index Cond*, **4 buffers**, 0.063 ms |

The tri-column cursor becoming an `Index Cond` is the whole point of the
design. Size: **736 kB** for ~11k live rows — larger than
`transactions_household_date_idx` (176 kB) because it carries three more
columns, smaller than `transactions_ledger_source_idx` (1344 kB) which already
exists. Write cost is one more partial index, and archived rows are not in it.

**Filtered queries keep using `transactions_household_date_idx` with an
Incremental Sort** (309–580 buffers, all sub-millisecond at this size). No
per-filter index was added: four to six composites for filter combinations is
sprawl, and nothing measured justifies it yet. **The pre-existing
`(household_id, occurred_at desc)` index was deliberately NOT dropped** — the
filtered plans actively use it, and retiring it needs its own audit.

### F-9b-e-e-2 — the reconciliation enrichment, fixed

`buildCandidates()` enriched statement effects (account-scoped, bounded at
1000) from the household-wide list capped at 100 newest rows. A transaction
older than that hundred arrived as `undefined`, so its candidate was built with
`description: null, merchant: null`.

That is not cosmetic. `suggestMatches()` scores normalised text overlap at
`0.1 * jaccard`, so an older transaction silently lost **up to 0.1 of its
score** and the **`text_similar` reason** the UI shows as justification — a
correct older match could be ranked below a wrong newer one. `txLabel()`
degraded to a raw id fragment at the same time. Nothing disclosed any of it.

`get_transactions_by_ids(p_household_id, p_transaction_ids uuid[])` fetches
exactly the ids the candidates already reference. It is an RPC rather than
`.in(...)` because 1500 uuids is roughly 55 kB of URL; POST carries the array
in the body. The cap is `RECON_LIMITS.effects + RECON_LIMITS.matches` = 1500 —
derived from the real bounds it feeds, not chosen to look round — and it is
enforced in the database as well as the client.

The test proves both directions against the REAL engine: without the
transaction the score is lower by exactly 0.1 and `text_similar` is absent;
with it, the suggestion is byte-identical to feeding the engine the transaction
directly. **No score, no reason, no formula and no candidate eligibility
changed.** The separate `external_id`/`reference` finding is explicitly NOT
claimed as fixed, and a test asserts that `reference_match` still cannot fire.

### The UI contract

An explicit **"Încarcă mai multe"** button; no infinite scroll, no numbered
pages. It stays in the DOM while the next page loads and reports `aria-busy`;
a next-page failure renders beside it with Retry and never discards a loaded
row; the loaded count is announced through `aria-live="polite"`; the button
disappears only at end-reached.

Four empty states that used to be one:

| State | Meaning |
| --- | --- |
| `empty` | the household has no transactions at all |
| `structural-filter-empty` | the six filters ran over the WHOLE household and matched nothing — absolute |
| `text-empty-partial` | text matched nothing in the loaded pages, but pages remain — **not** absolute, and Load more stays |
| `text-empty-complete` | text matched nothing and everything is loaded — now it is absolute |

Wording: **"N tranzacții încărcate"** before the end, **"Toate cele N
tranzacții care corespund filtrelor"** after it. Never "N results total".

**A count was deliberately not added.** `count: 'exact'` costs a second full
scan of the filtered set on every filter change, for a number that is stale the
moment a concurrent write lands.

### The text filter's limitation, stated

While pages remain and the text filter is active, the summary adds: *"Căutarea
text verifică cele N tranzacții încărcate. Pot exista potriviri în istoricul
neîncărcat."* The count in the summary is the **loaded** count and does not
move when the text filter narrows — conflating the two is exactly how a partial
search reads as a total.

Follow-up recorded: server-side search needs a normalised column plus
`pg_trgm` plus `EXPLAIN` on real data. Neither `unaccent` nor `pg_trgm` is
enabled today; the only extension this repository creates is `pg_cron`.

### Reset after a mutation

`invalidateQueries(['transactions'])` is **not** a reset for an infinite query
— TanStack refetches every loaded page with the cursor it was originally
fetched with, and those cursors go stale the moment an edit moves a row across
a boundary. The hook subscribes to the query cache and turns an invalidation of
the shared prefix into a real `resetQueries` for exactly its own key. Tested:
after an invalidation the page count returns to 1, no new cursored call is
made, and an unrelated query is untouched.

The six structural filters are in the query key, so changing one is a different
query that starts at page 1 by construction. The text filter is deliberately
**not** in the key — keying on it would discard every loaded page on each
keystroke.

### Two defects found while proving this

**A 320px overflow in the filter bar.** With a filter active both the toggle
and the reset button render; the row was `flex shrink-0` with
`whitespace-nowrap` labels, and the reset button ran **39px past the
viewport**. Pre-existing — no scanned scenario had ever had an active filter at
320px — and fixed by letting the row wrap. Shrinking would have clipped the
labels instead.

**Two over-broad "no infinite scroll" assertions.** The ledger's counted EVERY
intercepted request, so an unrelated background refetch of
`get_household_entitlements` landing in its 400 ms window failed it — observed
directly, never a ledger page. Both that test and the new one now count the
PAGE RPC specifically, which is strictly more precise about the property and
immune to traffic the test was never about. The new one also had the opposite
flaw: it counted `successfulExternalRequests`, which the guard keeps empty by
construction, so it would have passed whatever happened.

### Proof

- **pgTAP, in real PostgreSQL**: **83 new assertions**, 643 across 23 files.
  Two pages never intersect; their union is exactly the first 200 rows of the
  unpaginated query; ties are broken by id; a cursor at the last row returns
  nothing; every filter, both transfer legs, the cross-leg case; user B cannot
  page A's household, cannot pair their own household with A's account or
  category id, and cannot use A's cursor to reach A's rows.
- **Unit/component**: 3422 tests, including the enrichment proof and 40 static
  contract assertions (no offset/range/count, total order, `created_at`
  selected, no giant `.in()`, `database.types.ts` absent from the diff, the
  financial formulas absent from the diff, Today unchanged).
- **Playwright**: the paginated surface at 320/390/430/768/1024/1280/1366/1440,
  plus 13 new axe scans.
- **Capture run**: 43 captures over all 24 scenarios, **zero assertion
  failures** — zero duplicate ids, zero ids lost between pages, zero false
  complete states, zero absolute text-empty while partial, zero missing or
  stale Load more, zero raw ISO dates, zero dev copy, zero clipping, zero
  overflow, zero FAB collisions, zero console errors, zero successful external
  requests. Largest loaded set proved on screen: **247 rows**.

### What is NOT in this lot

Today's 6+1 query (Lot 2); server-side search, `unaccent`, `pg_trgm`, a
generated search column, full-text search (Lot 3); a total count; infinite
scroll; regenerating `database.types.ts` (Lot 4). `F-9b-e-2` and `F-9b-e-4`
remain OPEN; `F-9b-2` remains OPEN, deferred to Gate 11.


## Gate 9b-e-f — Lot 2: Today's bounded 6+1 query

Lot 1 (Gate 9b-e-e) explicitly left this out: *"Today gets its own bounded 6+1
query later — not part of this lot."* This is that lot, and it is the whole of
it — server-side search remains Lot 3 and regenerating `database.types.ts`
remains Lot 4.

**No migration, and no change to `list_transactions_page`.** The function is
reused exactly as Lot 1 shipped it: it already clamps its limit with
`least(greatest(coalesce(p_limit, 100), 1), 100)` and defaults every filter to
null, so `p_limit := 6`, no cursor, no filters was a legal call from the day it
landed. That is also why this gate adds no pgTAP — the database contract is
byte-identical, and the 83 assertions Lot 1 wrote for this function already
cover it.

Today asked for 100 rows to render 6. Worse, `listTransactions()` ordered by
`(occurred_at, created_at)` with no `id` tiebreaker, and that pair is provably
non-unique in real data — `record_debt_payment` and `reserve_goal_funds` each
insert two or three rows sharing both values. PostgreSQL guarantees no stable
order among ties, so WHICH six transactions Today displayed could change
between fetches with no data change at all. The keyset RPC's
`(occurred_at, created_at, id)` closes that.

`hasMore` comes from the 6+1 sentinel, not from `items.length === 6`. The
difference is the household whose entire history is exactly six transactions:
the old note fired on `fetched.length > shown`, which could only ever mean "the
cap was reached", and said "showing the 6 most recent" to someone who was
looking at all of them. There is still no total anywhere on Today.

Today deliberately does NOT mount `useTransactionsPage()` — an infinite query
would cache pages this surface can never display. It reuses the layer below:
`listTransactionsPage()`, with its boundary cast, its runtime validator (money
must arrive as a string) and its sentinel split. `todayTransactionsService.ts`
therefore contains no RPC call of its own.

The section's action changed with it. "View accounts" → `/app/money` was the
only honest wording while Money's transactions view was a capped, unpaginated
list; now that it is a real paginated, filterable history, it reads **View all
transactions** / **Vezi toate tranzacțiile** and points at
`/app/money?tab=transactions`. A static test pins Today's emitted URL to the
exact string `MoneyPage.test.tsx` already proves resolves to the Transactions
tab, so neither can drift without the other failing.

### What is NOT in this lot

Server-side search, `unaccent`, `pg_trgm`, a generated search column, full-text
search (Lot 3); regenerating `database.types.ts` (Lot 4); a total count;
infinite scroll; Load more on Today; any change to the RPC, the migration,
`safeToSpend.ts`, the ledger, the matching engine or the workflows. The stale
`useTransactions` mocks in the two reconciliation page tests are out of scope by
owner decision. `F-9b-e-2`, `F-9b-e-4` and `F-9b-2` all remain OPEN.


## Gate 9b-e-g — Lot 3: server-side transaction search

Gate 9b-e-e-b moved six filters into the database and left the seventh — text
— running in the browser over the loaded pages, with the limitation stated in
the UI. This lot closes that. All seven now run in PostgreSQL, over the whole
household.

### The contract, preserved exactly

The audit found the existing promise stated unambiguously, so this gate had
nothing to invent:

| Property | Before | After |
| --- | --- | --- |
| Searchable fields | `merchant`, `description` | unchanged |
| Case | insensitive | unchanged |
| Diacritics | insensitive (`Alimentație` ≡ `alimentatie`) | unchanged |
| Match shape | substring, anywhere in the value | unchanged |
| Blank / whitespace term | no constraint | unchanged |
| Scope | the loaded pages only | **the whole household** |
| A miss means | "no match in what is loaded" | **"no match"** |

No searchable field was added. Amount, currency, category name, account name,
type, status and the stored date remain unsearchable, and pgTAP asserts each of
those individually rather than leaving it to inspection.

### Folding, in two languages that must agree

`searchKey()` in `transactionFilters.ts` folds with
`normalize('NFD') → strip \p{Diacritic} → toLowerCase`. The database mirrors it
with `lower(regexp_replace(normalize(x, nfd), '[\u0300-\u036f]', '', 'g'))`.
Characters that do not decompose — ß, ø, đ, æ — are left alone by both, so
"strasse" still does not find "Straße"; that was never promised.

The two implementations are pinned to one shared corpus:
`transactionSearchParity.test.ts` asserts the TypeScript side and
`supabase/tests/transaction_search.test.sql` asserts the SQL side, on the same
inputs and the same expected strings. Neither can be "fixed" by editing the
other.

**`unaccent` was evaluated and rejected.** It exists in this stack, but
`unaccent(text)` is STABLE, not IMMUTABLE (`provolatile = 's'`, verified), so it
cannot back a generated column or an index expression without a wrapper that
declares a stable function immutable — a lie the planner believes and that rots
silently if the dictionary changes. `normalize()` is genuinely IMMUTABLE, needs
no extension, and matches the client contract more closely.

### Wildcards are user text, never syntax

The folded term is escaped — backslash first, then `%`, then `_` — and the
pattern uses `escape '\'`. Searching for a literal `50%` returns the one
merchant containing it rather than the entire household; `cod_secret` does not
match `codXsecret`. Everything is parameterised; there is no dynamic SQL in the
function.

**One real defect was found by the tests, not by review.** The first
implementation trimmed with `btrim(p_search)`, whose one-argument form strips
**spaces only**. A term of tabs or newlines therefore survived as a genuine
search for whitespace while the client treated it as no search at all. pgTAP
caught it; the trim is now a whitespace-class `regexp_replace`, and a test pins
that it never returns to `btrim`.

### Performance: measured, and the first answer was wrong

Measured on 112 000 transactions, the target household holding 11 200 of them
(10%), as `authenticated` with RLS in force.

| Scenario | Access path | Rows removed | Buffers | Time |
| --- | --- | --- | --- | --- |
| First page, no search | `transactions_household_keyset_idx` | 0 | 10 | **0.21 ms** |
| Whitespace-only term | `transactions_household_keyset_idx` | 0 | 15 | **0.10 ms** |
| Selective term | `transactions_household_idx` | 11 189 | 361 | 10.4 ms |
| Common term (3 733 hits) | `transactions_household_idx` | 7 467 | 328 | 10.1 ms |
| Diacritic + case term | `transactions_household_idx` | 10 133 | 328 | 10.7 ms |
| Term matching nothing | `transactions_household_idx` | 11 200 | 328 | 9.8 ms |
| Deep page (search + cursor) | `transactions_household_keyset_idx` | 201 | 53 | 0.37 ms |
| Search + date range | `transactions_household_keyset_idx` | 201 | 277 | 0.35 ms |
| Two-character term | `transactions_household_keyset_idx` | 1 837 | 92 | 1.5 ms |

The unfiltered path is unchanged, which was the point of measuring it.

**The route there matters more than the numbers.** Folding inside the predicate
made every candidate row pay a `normalize()` plus a regex on two columns:
**3 279 ms** for a common term. The first fix attempted was `pg_trgm` +
`btree_gin`, and it was built and measured before being discarded — a
trigram-only index matched 37 333 rows across all households and ran in 357 ms,
*worse than the sequential scan*, because `household_id` sat outside the index.
Adding `btree_gin` fixed that (34 ms) but was still treating a symptom.

Storing the folded text in two generated columns took the same query to
**7.9 ms — 415× — with no index and no extension at all.** The GIN index was
then measured to be worth nothing on top of that, so **this gate adds no index
and installs no extension**; `pg_cron` remains the only extension this
repository has ever created. A pgTAP assertion pins that, so re-adding one has
to argue with a test.

An earlier measurement in this gate reported 34 ms for the indexed case. It was
taken as `postgres`, with RLS bypassed, and was therefore not the production
path; every figure above was re-taken as `authenticated` through the real RPC.

### What the UI stopped saying

Three strings were **removed**, not reworded: `textScopeNote`,
`textEmptyPartial*` and `textEmptyComplete*`. They existed to disclose that the
search had only seen the downloaded rows. Keeping a disclaimer about a
limitation that has been fixed is as misleading as having had no disclaimer
before it. One state replaces two: `search-empty`, which is absolute.

The search box, its label, its position and the surrounding layout are
unchanged.

### Debounce

Gate 9a's contract says "no request is issued by any control", because nothing
was fetched per keystroke. Server-side search would have quietly replaced that
with one round trip per character, so `MoneyPage` debounces the term by
`SEARCH_DEBOUNCE_MS` (300 ms) before it reaches the query key. The input still
renders every keystroke immediately. **Clearing is deliberately not debounced**
— emptying the box is a request to see everything again, and that is the one
place a delay reads as lag.

### What is NOT in this lot

A total count; infinite scroll; searching any new field; full-text search,
ranking or relevance ordering; `unaccent`; `pg_trgm`; regenerating
`database.types.ts` (Lot 4). Today's bounded 6+1 read is untouched — it passes
`search: null` and issues byte-for-byte the request it issued before. The
account ledger and the reconciliation lookup are untouched. `F-9b-e-2`,
`F-9b-e-4` and `F-9b-2` all remain OPEN.


## Gate 9b-e-h / 9b-e-i — exact money on the wire, and lossless types

### Gate 9b-e-h stopped, and why that was right

Gate 9b-e-h was authorised to regenerate `database.types.ts` (Lot 4). It
stopped before touching the file. Its own §5 required verifying the actual
PostgREST JSON representation of money empirically, and doing so uncovered a
shipped defect that made the gate's goal unreachable honestly: correct types
could not be written for a schema that was itself wrong.

### F-9b-e-h-1 — money crossed PostgREST as a JSON number

PostgREST serialises a `numeric` as an **unquoted JSON number**. Measured
against the local stack through `@supabase/supabase-js`:

```
list_transactions_page   ->  {"amount": 12.3400}  ->  JS number 12.34
```

Three RPCs declared their money columns `numeric` and never cast them:

| RPC | Consumer | Failure |
| --- | --- | --- |
| `list_transactions_page` | Money → Transactions, Today's recent list | `isTransactionRow` **throws** |
| `get_transactions_by_ids` | reconciliation enrichment | `isTransactionRow` **throws** |
| `list_account_ledger_page` | account ledger | **silent** — its validator checks ids and dates but no money field, so a float entered the ledger unnoticed |

`summarize_essential_spend` was already correct (`::numeric(20,4)::text`), as was
the table path (`MONEY_SELECT` casts `amount::text`). The three keyset RPCs
simply omitted the cast.

**Why every suite stayed green.** 3 531 unit tests mock the RPC with string
fixtures; 3 142 Playwright tests drive the dev harness, which serves static
fixtures; 737 pgTAP assertions call the function in SQL, where `numeric` is
still `numeric`. Nothing crossed the real PostgREST JSON boundary. The missing
test class was the finding behind the finding.

**It was latent, not live:** the migrations had been applied to zero remote
projects, so the surfaces would have failed on first deploy.

### The fix — in SQL, because it cannot be done anywhere else

`20260820183500_rpc_money_text_contract.sql` retypes the money columns of the
three RPCs to `text` and casts them `::numeric(20,4)::text`, matching the
column definitions exactly so nothing is rounded.

Repairing this in TypeScript is impossible rather than merely undesirable: by
the time client code sees the value, `JSON.parse` has already produced a double.
`String(12.34)` would faithfully stringify a number that had already lost the
distinction it was meant to preserve. The cast must precede serialisation.

`CREATE OR REPLACE` cannot change a `RETURNS TABLE` column type, so each
function is dropped at its exact signature and recreated. The bodies were taken
verbatim from `pg_get_functiondef` and machine-edited, then verified by undoing
the two intended transformations and requiring the result to match the original
character for character — every filter, guard, cursor rule, grant and ordering
clause is what it replaced. All three remain SECURITY INVOKER with
`search_path = ''`, EXECUTE revoked from PUBLIC/anon and granted to
`authenticated`.

### The test that was missing

`supabase/tests/rpcWireContract.mjs` does a real HTTP round trip through the
real client against the local stack: **180 assertions** over typeof, exact
decimal content (`12.3400`, `0.0001`, `99999999.9999`, `-45.6700`,
`200.0000`), nulls, transfers, pagination across a cursor, search, filters,
cross-household refusal and anon refusal. It refuses any non-loopback host
before issuing a request, and it is idempotent.

It **fails against the pre-fix schema** — verified by restoring the old
definition and re-running, which reported `12.3400 -> 12.34`, `-45.6700 ->
-45.67` and `200.0000 -> 200`.

Two fixture premises had to be corrected against the real schema rather than
assumed: `transactions_amount_nonzero` forbids a zero amount, and a null
`base_amount` cannot be written directly because `transactions_set_rates` fills
it — the genuine null case is a foreign-currency row with no FX rate.

Performance is unchanged: the unfiltered first page still plans as an Index
Scan on `transactions_household_keyset_idx` at 0.23 ms, and search stays in the
8–13 ms band measured in Gate 9b-e-g.

### F-9b-e-4 — why generation was lossy, and what replaced it

The committed file's header said it came from `supabase gen types --linked` —
the **remote** project — and an in-file note (Etapa 6A.3b) recorded that
`--local` had been tried and reverted because it "drops every `| null` union".
The file was hand-maintained, had drifted **18 RPCs** behind the migrations, and
typed one table's money `string` while typing the same `numeric(20,4)` columns
on another table `number`.

Re-investigated, the earlier author was right about the symptom. The limitation
is real but narrow, and therefore mechanisable:

| Difference | Class | Resolution |
| --- | --- | --- |
| 18 RPCs missing | A — real schema, stale file | generated |
| `__InternalSupabase.PostgrestVersion` absent | B/E — generator-version output | injected; `postgrest-js` declares it optional and reads it for 13+/14+ typing |
| 36 `\| null` unions in the Functions block | E — generator limitation | reproduced as 144 optional args + 27 required-but-nullable args + 29 nullable result columns |
| receipts money `string` vs `number` | D — inconsistent manual drift | dropped; the columns are `numeric(20,4)` exactly like `transactions.amount` |
| generated search columns absent | A | generated |
| corrected RPC money | A | now generates as `text` |

`scripts/db/generateTypes.mjs` is the one command. It runs `--local` only
(`--linked` is refused), applies four corrections — each either derived from the
live catalog or declared with a written reason, and each asserting its target
exists — and **proves determinism on every run** by building twice and
comparing. `--check` fails if the committed file differs.

Nullability for the transaction RPCs is *derived*: the script asserts every
result column is a real column of `public.transactions` and takes the
catalog's nullability, so a renamed column fails generation instead of silently
losing its null.

The authoritative decisions: RPC money is `text`; ordinary `numeric` table
columns stay generator-native `number`, because the column really is numeric and
the app casts in the query (`MONEY_SELECT`) and types the result itself;
genuinely nullable RPC outputs keep `| null`; `p_household_id` stays non-null
because a caller passing null is a real bug.

### Boundary casts

Three of four removed — `transactionsPageService`, `transactionLookupService`,
`essentialSpendService`. Runtime validation is deliberately untouched: a static
type is a promise about the schema, a validator is a check on the response, and
F-9b-e-h-1 is exactly what the second catches and the first cannot.

The fourth, in `ledgerService.ts`, is now obsolete but was **not** removed:
`ledgerService.ts` is on this gate's own do-not-modify list (§9), while §10
lists the ledger service among the consumers whose obsolete casts to remove.
Faced with that conflict the file was left alone. It compiles, behaves
correctly, and is now receiving exact strings from the corrected RPC.

### Findings

- **F-9b-e-h-1 — CLOSED.** 180 boundary assertions pass; the same suite fails
  against the pre-fix schema; no `public` function returns `amount numeric`.
- **F-9b-e-4 — CLOSED.** Local-only, deterministic, guarded, documented, tested
  (40 pipeline assertions), two consecutive generations byte-identical.
- **F-9b-e-2 — NOT closed.** Its cause is gone: all 18 RPCs are typed and
  nothing is forced to cast. But §11 requires the temporary casts to be
  removed, and one remains in a file this gate may not edit. Closure needs one
  owner decision, not more engineering.
- **F-9b-2 — OPEN**, deferred to Gate 11, non-blocking.
- `F-9b-e-1` was closed in Gate 9b-e-d-c.


## Gate 9b-e-j — the last obsolete cast, and Gate 9 closed

### The conflict, resolved by the owner

Gate 9b-e-i removed three of four missing-RPC boundary casts and had to leave
the fourth. Its §9 protected `ledgerService.ts` from modification while its §10
asked for the ledger service's obsolete casts to be removed. Faced with a
prohibition and a task pointing at the same file, that gate respected the
prohibition, left the cast, and reported the conflict rather than resolving it
silently — which is why `F-9b-e-2` stayed open on a technicality rather than on
any remaining engineering.

The owner resolved it explicitly: `ledgerService.ts` was authorised for
modification in Gate 9b-e-j, for that one purpose.

### What changed

One cast, in `listAccountLedgerPage`:

```ts
const rpc = getSupabaseClient().rpc as unknown as (…)   // removed
const { data, error } = await getSupabaseClient().rpc('list_account_ledger_page', { … })
```

Everything else is untouched: the same six arguments, the same cursor
semantics, the same `limit + 1` sentinel, the same `isLedgerRow` validation, the
same error propagation, the same `bounded(valid, limit)`. No UI, no behaviour,
no financial calculation, no migration, no regenerated types.

### The generated contract is live, not decorative

Removing a cast is only meaningful if something checks the call afterwards, so
that was proved rather than assumed: assigning the RPC's `amount` to a `number`
was tried and TypeScript rejected it —

```
ledgerService.ts(98,9): error TS2322: Type 'string' is not assignable to type 'number'.
```

The generated `list_account_ledger_page` contract types money as
`amount: string`, `base_amount: string | null`, `to_amount: string | null`,
matching the `numeric(20,4)::text` that Gate 9b-e-i gave the function. Before
that gate the same column arrived as a JSON number and the cast erased any
chance of noticing.

`isLedgerRow` still checks ids and dates and still does not check money — the
gap Gate 9b-e-i named. It is deliberately unchanged here, because this gate's
scope was one cast. The money contract is now defended at four other layers:
the SQL cast, two pgTAP `pg_typeof` assertions, the generated types, and the
180-assertion PostgREST boundary test. Strengthening the runtime validator
remains available as a small future improvement, not as an outstanding defect.

### Structural guards

`generateTypes.test.ts` now lists all four consumers with no exception, and
adds assertions that the ledger calls the RPC through the generated contract,
keeps its validation and sentinel, and that the generated Returns block types
money as an exact decimal string.

`transactionsPageContract.test.ts` no longer freezes `ledgerService.ts` as a
file. A file-level freeze was only ever a proxy for "the ledger read did not
change", so it is replaced by assertions on exactly that: the same RPC, the same
six arguments, cursor helper, validator, sentinel and error propagation intact,
and the cast absent.

### Findings — final state for Gate 9

| Finding | State |
| --- | --- |
| `F-9b-e-1` | CLOSED (Gate 9b-e-d-c) |
| `F-9b-e-3` | CLOSED (Gate 9b-e-d-c) |
| `F-9b-e-e-2` | CLOSED (Gate 9b-e-e-b) |
| `F-9b-e-h-1` | CLOSED (Gate 9b-e-i) — money crosses PostgREST as an exact decimal string, proved at the real boundary |
| `F-9b-e-4` | CLOSED (Gate 9b-e-i) — generation is local-only, deterministic, guarded, tested |
| **`F-9b-e-2`** | **CLOSED (Gate 9b-e-j)** — all 18 RPCs generated, all four boundary casts removed, every consumer typechecks through the generated contract, runtime validation intact |
| `F-9b-2` | **OPEN — formally deferred to Gate 11.** `ignoreLine`/`restoreLine` write status through PostgREST rather than an RPC. Reconciliation-only, no money involved, non-blocking. |

### Gate 9 reconciliation

Every Gate 9 family is delivered and owner-accepted: 9a (Core Money, with 9a.1
responsive corrections and 9a.2 owner approval), 9b-a (query scope hardening),
9b-b (Statements), 9b-c (Reconciliation), 9b-d (per-account ledger), 9b-e-b/-c
(ledger keyset pagination), 9b-e-d (Emergency Fund financial correctness),
9b-e-e (Transactions keyset pagination + reconciliation enrichment), 9b-e-f
(Today's bounded 6+1 read), 9b-e-g (server-side search, Lot 3), 9b-e-h/-i
(exact RPC money contracts and lossless types, Lot 4) and 9b-e-j (this).

Lots 1–4 are complete. The migrations remain applied to zero remote projects,
which is expected at this development stage. `F-9b-2` is the only open finding,
is deferred by decision to Gate 11, and blocks nothing.

**Gate 9 is closed. Gate 10 is next.**
