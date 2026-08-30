# Today dashboard (Premium 1.0 — Gate 8)

> **OWNER VISUAL APPROVED — 2026-08-18 — PREVIEW V2.**
> Built in Gate 8a, corrected in Gate 8a.1, approved and shipped in Gate 8b.

Today is the household's financial centre. It answers three questions and
nothing else:

1. **How much can I safely spend?** → Safe-to-Spend, from the existing engine.
2. **What is coming up?** → open obligations inside that same horizon, plus
   goals and deposits near their dates.
3. **What is my money situation right now?** → balances per currency, and the
   most recent transactions.

Everything on the page is a fact this household already has. There is no AI,
no prediction, no score, no personalized recommendation and no invented
figure anywhere in the production code path.

## Architecture

| File | Role |
|---|---|
| `src/features/today/TodayPage.tsx` | **Container.** Reads the app's existing hooks, picks the first-run / loading / dashboard branch, and passes everything down. Also exports `TodayFirstRun` (the zero-accounts branch). |
| `src/features/today/TodayDashboard.tsx` | **Pure view.** Prop-driven; owns the section order and the responsive grid. |
| `src/features/today/todayModel.ts` | Pure derivations: per-currency totals, the obligations slice, and the two display limits. |
| `src/i18n/format.ts` | Gate 8a.1 — `isoDayToUtc` / `formatIsoDate`: the one place a stored `YYYY-MM-DD` becomes display text. |
| `src/features/today/todayAlerts.ts` | Pure, total function producing the local alerts. |
| `src/features/today/components/TodaySection.tsx` | One titled `<section>` + its `<h2>`. |
| `src/features/today/components/TodayAlertList.tsx` | Renders derived alerts. |
| `src/features/today/components/NetWorthCard.tsx` | Balances per currency. |
| `src/features/today/components/ShortcutsCard.tsx` | Secondary navigation. |
| `src/features/today/components/ObligationsCard.tsx` | Upcoming bills/payments. |
| `src/features/today/components/RecentTransactionsCard.tsx` | Recent transactions. |
| `src/features/planning/components/SafeToSpendCard.tsx` | Split into `SafeToSpendCard` (container) + `SafeToSpendView` (pure). Gained a `compact` variant and a `titleAs` prop; the `full` default is unchanged for `OverviewTab`. |
| `src/features/planning/components/GoalsTodayCard.tsx` | Split into `GoalsTodayCard` (container) + `GoalsTodayView` (pure), plus an opt-in `showEmpty` empty state. |

The container/view split exists so the dev preview can render the **real**
components from static fixtures, with no backend and no second, lookalike
implementation of any Today surface.

### Section order

DOM order, which is also the visual order at every breakpoint — this page
uses **no CSS `order` anywhere** (asserted in
`e2e/today-dashboard.spec.ts`):

1. page header (`h1` "Today") + greeting + the household's civil date
2. **Safe-to-Spend** — full width, the dominant figure
3. **local alerts**
4. balances per currency | shortcuts *(two columns from `lg`)*
5. upcoming obligations | goals *(two columns from `lg`)*
6. recent transactions — full width

**OWNER VISUAL APPROVED — 2026-08-18 — PREVIEW V2.** The alerts sit at
position 3 rather than last: every alert explains why the figure directly
above it looks the way it does, and a `danger`-level alert placed after four
other sections is below the fold on a 390px phone. This is the approved
order, not an open deviation.

**Multi-currency presentation carries the same approval**: a separate total
per currency, explicit Safe-to-Spend exclusions, zero conversion. See
"Multi-currency policy" below.

## Financial contract

`src/features/planning/safeToSpend.ts` is, and remains, the **only**
implementation of the Safe-to-Spend calculation. Gate 8a did not touch it.

Today consumes it exclusively through `useSafeToSpend()`. It never calls
`computeSafeToSpend()` itself, never recomputes a "simplified" variant, and
performs no money arithmetic beyond the exact BigInt helpers in
`features/finance/money.ts` (`sumAmounts` for the per-currency balance
totals, `formatMoney` for display).

This is enforced statically, not by review:
`src/features/today/todayFinancialContract.test.ts` asserts that

- `computeSafeToSpend` is declared in exactly one file in `src/`;
- no file under `src/features/today/` mentions `computeSafeToSpend`;
- `TodayPage.tsx` imports and calls `useSafeToSpend()`;
- `TodayDashboard.tsx` renders `safeToSpend.result` and contains no engine call;
- no file under `src/features/today/` uses `parseFloat`, `toFixed`, or casts
  money to `Number`;
- the only money helpers imported from `finance/money` are `formatMoney` and
  `sumAmounts`.

Debt payments, goal reserves, planned contributions, horizon semantics,
recurrence, the timezone contract, the known "tab left open past midnight"
limitation and FX semantics are all unchanged.

The state contract added to `useSafeToSpend.ts` is **purely additive**:
`isError` identifies any failed composed query and `retry()` refetches those
read sources. The retry remains read-only for read-only consumers: occurrence
generation is retried only when the caller explicitly enabled it and active
rules require it. No calculation or existing field changed meaning.

## Section → source matrix

| Section | Real source | Household isolation | Limit / pagination | Timezone | Currency | States |
|---|---|---|---|---|---|---|
| Header + date | `useProfile()` (display name), `useProfileToday()` | `profiles` row is the caller's own | — | **`profiles.timezone`** via `todayISO()`; formatted as UTC-midnight so the rendered day equals the household day exactly | — | always renders |
| Safe-to-Spend | `useSafeToSpend()` → `computeSafeToSpend()` | every composed query is `.eq('household_id', …)` (accounts, rules, occurrences, debts, reserves, budget reserves) | horizon-bounded: next income date, else today + 30 days | household day threaded into the horizon, bills and budget range | base currency only; foreign items are listed as exclusions, never converted | loading / error / normal |
| Local alerts | derived from the Safe-to-Spend result + overdue count — **no query of its own** | inherits | — | inherits | base currency | absent when no condition holds; absent entirely while loading/failed |
| Balances | `useAccounts()` | `listAccounts(householdId)` — `.eq('household_id', …)` on both `accounts` and `account_balances` | none needed (accounts are bounded per household) | — | **one total per currency**, never summed across | loading / error / empty / normal |
| Shortcuts | static list of existing routes | — | — | — | — | always renders |
| Obligations | `useSafeToSpend().upcomingBills` — the same open occurrences the engine consumes; **no new query** | inherits | horizon-bounded, then capped at `OBLIGATIONS_LIMIT = 5` with an explicit "showing X of Y" note | household day (`effectiveOccurrenceStatus`) | amount in the rule's own currency | loading / error / empty / truncated / normal |
| Goals | `useGoals()`, `useGoalReserved()`, `useAccounts()`, `useSavings()` | each `.eq('household_id', …)` | one primary goal + one deposit maturing ≤ 60 days | household day for the 60-day horizon | goal's own currency | loading / retryable error / empty / normal |
| Recent transactions | `useTodayTransactions()` | bounded household transaction query | **6 + 1 sentinel** proves truncation; display capped at `RECENT_TRANSACTIONS_LIMIT = 6`, with a "showing the 6 most recent" note | occurrence date as stored | each transaction in its own currency | loading / retryable error / cached-warning / empty / truncated / normal |

**No query, service call, RPC or migration was added in this gate.** Every
row above uses a hook that already existed.

## Multi-currency policy

- Balances are grouped **strictly per currency**. Two currencies produce two
  labelled rows; there is never a combined figure, because there is no
  authorised FX conversion for balances and inventing one would fabricate a
  number.
- As soon as a second currency is present, the page says so in words
  (`money:today.balancesPerCurrencyNote`).
- Two different, explicitly labelled totals per currency:
  **Net worth** (signed balances of `include_in_net_worth` accounts — a
  liability subtracts) and **Available to spend** (non-liability accounts
  flagged `available_for_spending`). They are never added together.
- Obligations and transactions each keep the currency of the record that
  produced them.
- Safe-to-Spend stays a **base-currency** figure. Everything the engine had
  to leave out is listed as an exclusion inside the card — kept in the
  `compact` variant precisely so a partial number never looks complete.
- No transfer, reserve or FX value is double-counted: the deductions come
  from the engine's own single pass, and Today only formats them.

## Local alert rules

Each alert has a deterministic condition, a semantic severity, a plain-words
explanation and a real destination. Severity order is also render order.
Every rule has a test for both its presence and its absence
(`todayAlerts.test.ts`).

| Alert | Condition (exact) | Severity | Destination |
|---|---|---|---|
| Deficit | `result.deficit !== '0.0000'` | danger | `/app/plans?tab=budget` |
| Overdue payments | `overdueCount > 0`, where overdue is the domain's own `effectiveOccurrenceStatus` | warning | `/app/plans?tab=recurring` |
| Uncovered reservations | `result.reservationsUncovered !== '0.0000'` | warning | `/app/plans?tab=goals` |
| No spendable account | `result.availableBalance === '0.0000'` | info | `/app/money` |
| No planned income | `nextIncomeDueDate === null` (the engine's 30-day fallback) | info | `/app/plans?tab=recurring` |

Nothing fires when there is no account yet (Today shows its first-run branch
instead), when there is no base currency, or when the engine has no result
(loading or failed) — an alert is never a guess.

Severity is never carried by colour alone: each alert states its condition in
its own title and body, `Alert` pairs the tone with a distinct icon, and
`danger` uses `role="alert"` (`status` otherwise).

## Actions

The **primary action stays the global Add flow** — the `+` FAB / bottom-bar
centre button mounted once in `AppShell` (Gate 7), which is where "add
transaction / transfer / account / scan receipt" lives on every `/app/*`
page. This matches the approved product contract
(`docs/premium-product-contract.md` § Today) and is why Today deliberately
does **not** duplicate an add menu: two competing entry points for the same
action on one screen is exactly what Gate 8a forbids. The shortcuts card
points at the real one in words.

Secondary actions are navigation only, all to routes that already exist:

| Label | Destination |
|---|---|
| View accounts | `/app/money` |
| Bills and recurring | `/app/plans?tab=recurring` |
| Goals and savings | `/app/plans?tab=goals` |
| Import a statement | `/app/money/statements` |
| Currency converter | `/app/money/converter` |
| Receipts | `/app/documents` — always available as a core destination |

Plus the per-section links: balances → `/app/money`, obligations →
`/app/plans?tab=recurring`, goals → `/app/plans?tab=goals` and the goal
detail route, recent → `/app/money`.

## States

| State | Where handled | Behaviour |
|---|---|---|
| Loading (accounts) | `TodayPage` | Skeletons. Never the first-run branch, never an empty state. |
| Loading (section) | each card | Per-section `Skeleton`. |
| First run / zero accounts | `TodayPage` → `TodayFirstRun` | The pre-existing honest onboarding branch, unchanged. Also used when every account is archived. |
| Onboarding incomplete | route level | `OnboardingGuard` (`src/app/routes.tsx`) never lets a pre-onboarding user reach `/app`, so Today has no branch of its own for it. |
| Empty (accounts / obligations / goals / transactions) | each card | Its own `EmptyState` with a real CTA where one exists. |
| Error (section) | each card | Generic `ErrorState` with a real Retry action, visibly distinct from an empty state. |
| **Partial failure** | per section | One failed query degrades exactly one section; every other section stays fully usable. Proven in `TodayDashboard.test.tsx` and `e2e/today-dashboard.spec.ts`. |
| Accounts query failed | `TodayPage` | Without cached data, renders the dashboard with the balances section in retryable error — never the first-run branch, because "could not load" and "you have none" are different facts. With cached accounts, keeps the known dashboard visible and adds a retryable warning. |
| Background transaction failure | recent card | Keeps the already loaded recent rows visible and adds a retryable warning; it never replaces known data with a false empty state. |
| Truncation | obligations, recent | Explicit "showing X of Y" / "showing the N most recent" note. |
| Offline / fetch-paused | not implemented | TanStack Query does not expose a distinct paused state through these hooks today, and inventing a second offline detector was explicitly out of scope. `OfflineBanner` (PWA) already covers the app-wide case. See findings. |

## Responsive and accessibility

- Mobile: one column, Safe-to-Spend first.
- Tablet: same single column; the balances/shortcuts and obligations/goals
  pairs only split from `lg`.
- Desktop: Safe-to-Spend full width and visually dominant, secondary
  sections in a two-column, row-major grid — visual order therefore equals
  DOM order.
- Verified at 320, 390, 430, 768, 1024×600, 1366 and 1440: zero horizontal
  overflow on every scenario (`e2e/today-dashboard.spec.ts`, all six
  Playwright projects plus an explicit 1024×600 case).
- Heading outline is `h1` → `h2` with no gaps; every section is a real
  `<section>` labelled by its own `<h2>`.
- No meaning is carried by colour alone (overdue is a word; alerts state
  their condition in text).
- Reduced motion, safe areas, focus rings and the Gate 7 header/bottom
  navigation are untouched and still pass their own guardrails.
- **No chart was added.** Gate 8a permits one only when it answers a clear
  financial question from real data with a text alternative; nothing on
  Today met that bar, so nothing decorative was introduced.

## Dev-only preview

The Gate 7 harness route was **extended, not replaced** — no new route
exists. `/dev/app-shell/:context?` now also accepts Today scenarios:

`today-complete`, `today-multicurrency`, `today-empty`, `today-first-run`,
`today-partial-error`, `today-loading`, `today-long`.

Each renders inside the **real** `AppShell`, with the real pathname driving
`ActivePathOverrideProvider` (every Today scenario maps to the one real
`/app/today` destination, never to its own slug, so the active nav state
stays truthful).

Fixtures live in `src/features/dev/todayFixtures.ts`: entirely synthetic, no
real person/account/merchant, every date a hard-coded constant so a capture
is byte-identical across days. **The Safe-to-Spend figures are produced by
the real `computeSafeToSpend()` applied to those fixtures**, so the preview
can never display a number production would not produce.

Isolation from production is unchanged and re-verified:
`src/app/devRoutesIsolation.test.ts` is green, and a real `npm run build`
(no `VITE_E2E`) contains zero matches for `/dev/`, `/dev/app-shell`,
`todayFixtures`, `AppShellPreviewHarness`, `today-complete`,
`dev-preview-household-fixture` or `TODAY_SCENARIO`.

## Gate 8a.1 — visual-review corrections

The owner reviewed the V1 preview, approved the architecture, and asked for
six corrections. All six are implemented; the V2 preview is what awaits
approval now.

### A. Clean capture mode

`/dev/app-shell/:context?**?capture=clean**` renders the previewed page with
the harness's own scenario switcher removed, so a capture shows the product's
real fold — on a 390px viewport the switcher consumed enough height to push
Safe-to-Spend down the page.

- The flag is read in exactly one place, `useCleanCaptureMode()` in
  `AppShellPreviewHarness.tsx`. No route, provider, shell or production
  component reads `capture`, and the whole module is stripped from a real
  build.
- It suppresses harness chrome and nothing else: the scenario still comes
  from the real pathname, and the page content is asserted byte-identical
  between the two modes (`AppShellPreviewHarness.test.tsx`,
  `e2e/today-dashboard.spec.ts`).
- No DOM manipulation after render, no CSS injected from Playwright.
- The default mode keeps the switcher, so manual exploration and the
  click-through checks are unaffected. Any value other than the exact string
  `clean` is ignored.

### B. Localized dates

`formatIsoDate(day, locale, options?)` in `src/i18n/format.ts` is the single,
pure helper. It parses the stored day from explicit `Date.UTC` parts and
formats it with `timeZone: 'UTC'`, so the rendered day is always the day that
was stored — `new Date('YYYY-MM-DD')` formatted in the local zone lands on
the previous day west of Greenwich, which is exactly the drift this avoids.
Out-of-range parts are rejected by a round-trip check, so a malformed value
comes back unchanged rather than rendering a plausible-but-wrong date.

Format: the app's existing `dateStyle: 'medium'` convention — RO
`5 sept. 2026`, EN `Sep 5, 2026`. Today's own header keeps the full form
(`marți, 18 august 2026`). No second convention was invented.

Localized: the Safe-to-Spend period and next-income line, the obligations
period note and every due date, transaction dates, and the deposit maturity
date.

**Stored values are untouched.** Every horizon, comparison, sort and query
still uses the raw ISO string; this is display only. Covered by
`src/i18n/format.test.ts` (RO, EN, five machine timezones, malformed input)
and by tests asserting that no bare `YYYY-MM-DD` appears anywhere in the
rendered dashboard in either language (jsdom and real Chromium).

### C. Transaction rows on a phone

At 390px V1 clipped both the merchant and the date (`Alimente · 2026-0…`).
The row now keeps the same DOM grouping — so desktop is unchanged — and on
phones stacks the amount above the row actions, which narrows the right-hand
column and gives the text column most of the width:

- the category/date line no longer truncates (it wraps if it must);
- the amount and its currency are never truncated;
- only the free-text title may be cut, and it carries a `title` attribute
  with the full value;
- edit/archive stay siblings (no nested interactive elements) and still meet
  the 44px touch target;
- verified in real Chromium at **320px and 390px**: zero clipped cells, zero
  horizontal overflow, no ellipsis in the date line.

### D. Capture strategy for viewports with a fixed bottom bar

Playwright's `fullPage` compositing repeats a `position: fixed` bar partway
down the image — an artifact of the capture, not of the page. Phone and
tablet captures are therefore **viewport** screenshots at three real scroll
positions (top / middle / end), each recording its `scrollY`, the bottom
navigation's rect and the bottom of the last content. The end-of-page capture
asserts that the last content clears the fixed bar, so the real padding and
safe area are proven rather than assumed. Desktop has no fixed bottom bar and
keeps `fullPage`. The bottom navigation and the FAB are never hidden.

### E. Capture-report semantics

V1 counted `[role="alert"]`, which the design system also uses for a normal
financial message — so the healthy scenario reported `sectionErrors: 1`.
Section state is now read from explicit markers instead:

| Marker | Meaning |
|---|---|
| `data-today-alert` (+ `data-today-alert-tone`) | one derived FINANCIAL alert |
| `data-today-state="error"` + `data-today-section` | one section whose query failed |
| `data-today-state="loading"` | one section still loading |
| `data-today-state="empty"` | one section with no data |

The report separates `financialAlerts`, `sectionErrors`, `loadingStates`,
`emptyStates`, `interceptedPlaceholderRequests` and
`successfulExternalRequests`, and **fails** if the complete or multi-currency
scenario reports any `sectionErrors`. The same assertions run in
`e2e/today-dashboard.spec.ts`, so this cannot regress silently.

Measured in V2: complete `sectionErrors: 0` (one `overdue` financial alert),
multi-currency `sectionErrors: 0`, partial-error
`sectionErrors: ['obligations', 'recent', 'safe-to-spend']` with zero alerts
(a failed engine never produces derived alerts).

### F. Network isolation

`e2e/netGuard.ts` (and the capture script's own copy of the same rule)
intercepts every request before it reaches the network stack:

- the local preview origin is the only thing allowed onto the wire;
- a `placeholder.supabase.co` request is answered **locally** with an empty
  JSON body and counted as `intercepted` — no DNS lookup, no connection;
- any other host is aborted and recorded as a violation, which fails the test.

This makes the claim exact. The requests exist (they come from `AddFlow`,
mounted by the real `AppShell`, not from any Today component) but they never
leave the process. V2 measured **82 intercepted placeholder requests and 0
successful external requests** across 16 captures.

## Findings and deferments

1. **Offline / fetch-paused is not surfaced on Today.** The existing hooks do
   not expose a paused state, and the gate forbids inventing a second offline
   detector. Deferred.
2. **`/app` has no transactions list route.** The "recent transactions"
   section therefore links to `/app/money` (accounts), which is the only real
   destination today. This is the pre-existing PARTIAL gap already recorded
   in `docs/premium-product-contract.md` § 3 — not introduced here.
3. **SHELL BACKLOG — the Gate 7 FAB may float over the corner of a
   full-width surface.** It is `fixed bottom-8 end-8`, while `main` is
   `max-w-6xl` with ~16px of margin at 1440, so it overlaps the bottom-right
   corner of whatever is there.
   - **Pre-existing Gate 8** — it is a property of the Gate 7 shell, not
     something Today introduced.
   - **Reproduces on pre-Gate-8 pages too**, `MoneyPage`'s account rows
     included.
   - **In the approved V2 preview it hides no information and no critical
     control** — verified across all sixteen captures.
   - **It did not block Gate 8.**
   - **It is NOT declared resolved.** It needs its own decision about desktop
     positioning, in a shell gate. `AppShell`, the FAB, `Sidebar` and
     `MobileNavigation` were not touched in Gate 8a, 8a.1 or 8b.
4. **The `/dev/app-shell` harness issues requests to the placeholder Supabase
   host.** They come from `AddFlow`, which `AppShell` imports statically and
   which runs its own hooks as soon as the harness seeds a household id.
   Verified **pre-existing**: the untouched `/dev/app-shell` route emits the
   exact same five request URLs, and Gate 8a's own preview components issue
   zero queries of their own. **Closed in Gate 8a.1** by intercepting them —
   see "Network isolation" below. The finding remains recorded because the
   underlying `AddFlow`-in-`AppShell` behaviour itself is unchanged.
5. **`SafeToSpendCard`'s `full` variant still renders its own deficit /
   overdue / reservations alerts and its own top-3 bills**, because
   `OverviewTab` (Plans) depends on them. Only Today's `compact` variant
   suppresses them, to avoid saying the same thing twice on one screen.
   Consolidating the Plans overview onto the same section components is a
   later gate's call.
6. **Budgets are not surfaced as their own Today section.** They already
   reduce Safe-to-Spend (`budgetReserved`) and are visible in the breakdown;
   a separate budget-progress block would need per-category progress the
   dashboard does not currently query. Deferred.

## Owner approval

**OWNER VISUAL APPROVED — 2026-08-18 — PREVIEW V2.**

Approved from the V2 preview, generated outside the repository in
`%TEMP%\moneiro-gate8-preview-v2\` (never versioned, never committed —
neither the images, the archive, nor `capture-report.json`):

| # | Approved capture |
|---|---|
| 1 | `desktop-complete-top-1440.png` |
| 2 | `desktop-complete-full-1440.png` |
| 3 | `desktop-multicurrency-1440.png` |
| 4 | `desktop-partial-error-1440.png` |
| 5 | `desktop-first-run-1440.png` |
| 6 | `desktop-loading-1440.png` |
| 7 | `desktop-short-height-1024x600.png` |
| 8 | `mobile-complete-top-390.png` |
| 9 | `mobile-complete-middle-390.png` |
| 10 | `mobile-complete-bottom-390.png` |
| 11 | `mobile-transactions-390.png` |
| 12 | `mobile-empty-top-390.png` |
| 13 | `mobile-empty-bottom-390.png` |
| 14 | `mobile-complete-320.png` |
| 15 | `tablet-complete-top-768.png` |
| 16 | `tablet-complete-bottom-768.png` |

What the owner approved:

- **Today Premium as an architecture** — container/pure-view split, section
  components, no second implementation of any surface.
- **Safe-to-Spend as the primary element**, full width and visually dominant.
- **The alert order** — alerts immediately after Safe-to-Spend.
- **The multi-currency policy** — a separate, labelled total per currency,
  never a combined figure.
- **Localized calendar dates** — RO `5 sept. 2026`, EN `Sep 5, 2026`; the
  stored ISO values and every comparison unchanged.
- **The transaction row layout at 320px and 390px** — the full localized
  date, the full amount and its currency always visible.
- **first-run**, **empty**, **loading** and **partial failure** states.
- **Responsive behaviour** on desktop, tablet and mobile.
- **Clean captures** with no dev selector.
- **Zero false FX conversion.**
- **Zero change to the Safe-to-Spend formula.**

## Files shipped in this gate

Modified:

- `src/features/today/TodayPage.tsx`
- `src/features/planning/useSafeToSpend.ts`
- `src/features/planning/components/SafeToSpendCard.tsx`
- `src/features/planning/components/GoalsTodayCard.tsx`
- `src/features/dev/AppShellPreviewHarness.tsx`
- `src/features/dev/AppShellPreviewHarness.test.tsx`
- `src/i18n/format.ts`, `src/i18n/format.test.ts` (Gate 8a.1 date helper)
- `src/features/finance/components/TransactionList.tsx` + its test (Gate 8a.1 phone row)
- `src/i18n/locales/en/money.ts`, `src/i18n/locales/ro/money.ts`
- `src/features/today/TodayPage.test.tsx`
- `src/test/a11yToday.test.tsx`
- `e2e/accessibility.spec.ts`
- `docs/launch-roadmap.md`

New:

- `src/features/today/TodayDashboard.tsx`
- `src/features/today/todayModel.ts`
- `src/features/today/todayAlerts.ts`
- `src/features/today/components/{TodaySection,TodayAlertList,NetWorthCard,ShortcutsCard,ObligationsCard,RecentTransactionsCard}.tsx`
- `src/features/today/{TodayDashboard,todayModel,todayAlerts,todayFinancialContract}.test.*`
- `src/features/dev/todayFixtures.ts`
- `e2e/today-dashboard.spec.ts`
- `e2e/netGuard.ts`
- `docs/today-dashboard.md`

No dependency, no migration, no workflow, no deploy configuration, no
`package-lock.json` change, and nothing under `.claude/`.


## Gate 9b-e-f — Today's bounded 6+1 recent-transactions query (2026-08-20)

Append-only. Nothing above this heading is rewritten; where this gate makes an
earlier statement obsolete, the superseded line is named explicitly below.

### Gate 9b-e-f-a — read-only contract audit

A read-only audit established, before a line was changed:

- **The contract already existed** and was recorded four times — twice in
  `docs/money-experience.md` ("Today gets its own bounded 6+1 query later — not
  part of this lot"; "What is NOT in this lot: Today's 6+1 query (Lot 2)") and
  twice in `docs/launch-roadmap.md`. The four statements agree, so this gate
  had no design question to answer.
- **Today was the last production consumer of `useTransactions()`.** The two
  reconciliation pages that appeared to call it turned out to carry only doc
  comments recording that they used to.
- **Today's money never came from the transaction list.** Net worth and
  available are summed from `accounts`; Safe-to-Spend comes from the engine.
  The recent list is display-only, which is why this gate carries no
  financial-correctness risk.
- **Two real defects, one of them invisible.** Today fetched 100 rows to render
  6; and `listTransactions()` ordered by `(occurred_at, created_at)` with no
  `id` tiebreaker. `record_debt_payment` and `reserve_goal_funds` each insert
  2-3 rows sharing BOTH values, so which six rows Today showed — and in what
  order — could change between fetches with no data change at all.
- **No migration was needed.** `list_transactions_page` normalises its limit
  with `least(greatest(coalesce(p_limit, 100), 1), 100)` and defaults every
  filter to null, so `p_limit := 6` with no cursor and no filter was already a
  legal call.

### Owner decisions (OWNER APPROVED — 2026-08-20)

1. Identifiers: **9b-e-f-a** (audit) → **9b-e-f-b** (implementation and
   preview) → **9b-e-f-c** (commit, push, remote validation).
2. **Option B is binding**: Today stays a fixed summary of at most 6
   transactions, loaded deterministically through `list_transactions_page` with
   `p_limit = 6` and a 6+1 sentinel.
3. Today uses **none** of: `useTransactionsPage`, `useInfiniteQuery`, cursor
   pagination in the UI, Load more, infinite scroll, a total count, or the old
   `listTransactions` with its limit of 100.
4. The section's link becomes `/app/money?tab=transactions`.
5. Its label names the destination: **View all transactions** / **Vezi toate
   tranzacțiile**, through i18n with both locales in parity.
6. Because the link and its text change visibly, a visual preview is required.
7. The stale `useTransactions` mocks in `ReconcilePage.test.tsx` and
   `StatementImportDetailPage.test.tsx` are out of scope and stay as they are.

### The read, section by section

| Section | Source | Scope | Limit | Truncation |
| --- | --- | --- | --- | --- |
| Recent transactions | `useTodayTransactions()` → `listRecentTransactions()` → `list_transactions_page` | `p_household_id`, RLS, membership-checked in the RPC | `p_limit = 6`, fetched as 6+1 | the sentinel, never an array length |

**This supersedes the "Recent transactions" row of the section → source → scope
→ limit matrix earlier in this document**, which recorded
`useTransactions()` / `listTransactions(householdId)` / "query capped at 100".
Every other row of that matrix is unchanged.

The behaviour, exactly:

| Rows in the household | Rendered | Truncation note |
| --- | --- | --- |
| 0 | empty state (never an error) | no |
| 1-5 | all of them | no |
| exactly 6 | 6 | **no** |
| 7 or more | 6 | yes |

The "exactly 6" row is the case the previous implementation got wrong by
construction: the note was shown when the fetched array was longer than the
display slice, so it could only ever say "the cap was reached", which for a
household whose entire history is six transactions is a claim the user cannot
check and that happens to be false.

### What did NOT change

- No migration, and no change to `list_transactions_page`. The function Gate
  9b-e-e-b added for Money is reused verbatim, which is also why this gate adds
  no pgTAP: the database contract is identical.
- No change to `safeToSpend.ts`, the ledger service or hook, the matching
  engine, `reconMatching.ts`, `database.types.ts`, the workflows, `package.json`
  or the lockfile.
- No change to the card's visual structure beyond the link's destination and
  label, and the note's new condition.
- `todayFinancialContract.test.ts` is untouched and still green: net worth and
  available still come from accounts, Safe-to-Spend still comes only from the
  engine, and no file under `src/features/today/` performs money arithmetic
  beyond `formatMoney` and `sumAmounts`.

### Why Today does not reuse `useTransactionsPage()`

It is an infinite query. Mounting it here would load and cache pages this
surface can never display, and would bring cursor plumbing to a screen with no
second page. What IS reused is the layer below: `listTransactionsPage()` owns
the boundary cast, the runtime row validator that rejects money arriving as a
JavaScript number, and the sentinel split. A second copy of that contract is
exactly how the two would eventually disagree, so `todayTransactionsService.ts`
holds no RPC call of its own — only the no-filter constant, the limit, and the
`{ items, hasMore }` shape.

### The query key

`['transactions', householdId, 'today-recent', 6]`

It stays under the shared `'transactions'` prefix on purpose: `useInvalidateFinance()`
already invalidates that prefix after every create, edit, archive, import and
reconcile, and TanStack matches by prefix — so this query refreshes after a
write without one new invalidation call. Unlike Money's paginated query,
invalidation here is a correct refresh rather than a stale-cursor hazard: there
is one page, refetched from the start. `householdId` is in the key and nothing
sets `placeholderData`, so a household switch renders its own loading state and
can never show the previous household's rows.

### Findings

Reusing the RPC adds a fourth call-site of the documented boundary cast.
**`F-9b-e-2` remains OPEN** (closing it needs a clean regeneration of
`database.types.ts`, which is Lot 4 and depends on **`F-9b-e-4`**, also OPEN).
**`F-9b-2` remains OPEN**, still deferred to Gate 11.

**Superseding finding 2 of the Gate 8a findings list** ("`/app` has no
transactions list route… the recent transactions section therefore links to
`/app/money` (accounts)"): since Gate 9b-e-e-b, Money → Transactions IS a real
paginated, filterable history, so the section now links to it directly. The
other Gate 8a findings — offline/fetch-paused not surfaced, and the shell FAB
backlog item — are unchanged and still open.

### Files

New:

- `src/features/today/todayTransactionsService.ts` + `.test.ts`
- `src/features/today/useTodayTransactions.ts` + `.test.tsx`
- `src/features/today/todayTransactionsContract.test.ts`
- `e2e/today-recent-transactions.spec.ts`

Modified:

- `src/features/today/TodayPage.tsx`, `TodayDashboard.tsx`,
  `components/RecentTransactionsCard.tsx`, `todayModel.ts` (comment only)
- `src/features/today/TodayPage.test.tsx`, `TodayDashboard.test.tsx`
- `src/test/a11yToday.test.tsx`
- `src/features/dev/todayFixtures.ts`
- `src/i18n/locales/en/money.ts`, `src/i18n/locales/ro/money.ts`
- `docs/today-dashboard.md`, `docs/money-experience.md`,
  `docs/launch-roadmap.md`
