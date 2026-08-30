# Moneiro Premium 1.0 — Product Contract & Information Architecture

**Gate 3.** Documentation only — no code, config, route, or dependency change.
Written from a direct, read-only inspection of the current repository (routes,
navigation, AppShell, every main page, entitlements, onboarding, feature
flags, and existing tests — file citations throughout), not from the earlier
baseline-audit summary alone. Starting commit:
`4be08779200664a32cfa377c062f4e148b86440f`.

This document is the target Gates 5–13 implement against. Where the current
app already matches the target, that is stated as fact. Where it doesn't, the
gap is named explicitly and a recommendation is made — recommendations are
never self-approving; see § 17.

**Gate 3a, 2026-08-13 — owner decision closure.** All seven decisions in
§ 17 are now `OWNER APPROVED`. This is a decision record only — Gate 3a
changed no code, route, or component. Implementation (AppShell, navigation,
Simple/Advanced) is not complete and is not started; it remains Gate 4+'s
own, separately-authorized work. See § 17 for the exact approved contract
of each decision and the consolidated handoff findings.

---

## 1. Scopul produsului

Moneiro is a personal/household finance app that answers three questions
honestly, in real numbers, without inventing anything: *how much can I safely
spend right now*, *what is my actual situation across every account and
currency I use*, and *what is coming up that needs my attention*. It is built
for anyone who manages real money — a household in Moldova with a MDL current
account and a EUR savings deposit, a freelancer tracking multiple currencies,
a retiree checking a pension account — regardless of financial literacy or
age. The result it delivers is a single trustworthy number
(Safe-to-Spend, `src/features/planning/safeToSpend.ts`) and a clear picture of
accounts, bills, debts, and goals, computed with exact decimal math and a
transparent, explainable formula — never a black box. What differentiates it
is precisely that transparency (every number can be explained), correctness
(no floating-point money, no false currency aggregation), and that it treats
both a first-time user and a power user as first-class, via Simple/Advanced
rather than two different products. Moneiro does not try to be an investment
platform, a robo-advisor, a bank, or a bill-pay service — it never moves real
money and never gives investment advice.

## 2. Principiile produsului

- **Clarity before density.** A screen answers one question first; supporting
  detail is available, not upfront.
- **Progressive disclosure.** Advanced tooling exists one step away from
  Simple, never removed — see § 6.
- **One clear primary action per surface.** Every page/section has exactly
  one obvious "next thing to do"; secondary actions are visually secondary.
- **Destructive actions are separated and confirmed.** Archive/delete/reset
  actions are never one accidental tap from a primary flow, and always ask.
  The codebase already does this consistently (`ConfirmDialog`, the
  case-sensitive `DELETE` phrase for account deletion,
  `DeleteAccountDialog.tsx`).
- **Reversible where the model allows it.** Archive over delete wherever a
  domain supports it (accounts, categories, rules, goals, debts, savings
  products) — see § 11 for the current archive/restore gap.
- **Never aggregate money across currencies as if it were one number.**
  Confirmed as an existing, real rule: `TodayPage.tsx`'s net-worth totals are
  grouped strictly per currency (`Overview()`, `src/features/today/
  TodayPage.tsx:67-74`) — this must never regress.
- **Every calculation is explainable.** Safe-to-Spend already ships a "See the
  calculation" breakdown (`SafeToSpendCard.tsx`); this pattern — never a
  number without a "why" — extends to every future computed figure (Reports,
  interest, projections).
- **The user keeps control.** No silent auto-actions on financial data;
  every mutation is explicit and user-initiated.
- **AI never executes financial actions.** Ask Moneiro is read-only advice
  and explanation in Premium 1.0 — see § 5's Ask Moneiu section and § 16.
- **Simple hides complexity, not data.** Switching modes never deletes,
  archives, or hides a user's own records from them permanently — see § 6's
  mandatory contract.
- **Advanced does not change financial rules.** The math, RLS, and
  entitlements are identical in both modes — only which controls are shown
  changes.
- **Free/Pro is not the same axis as Simple/Advanced.** A Free user can use
  Advanced mode; a Pro user can use Simple mode. See § 14.

## 3. Inventarul rutelor actuale

Confirmed directly from `src/app/routes.tsx`, `src/app/navigation.ts`,
`src/lib/env.ts`, and each page component. Status legend: **COMPLETE** (real,
working, no placeholder), **PARTIAL** (real but with a confirmed functional
gap), **PLACEHOLDER** (self-labeled `PagePlaceholder`, no real logic),
**FLAG-GATED** (visibility/behavior depends on a build flag), **INTERNAL**
(dev-only, never shipped), **LEGACY** (none found — no dead/legacy routes
exist in this codebase today).

| Route | Page/component | Funcție actuală | Status | Feature flag | Acces Free/Pro |
|---|---|---|---|---|---|
| `/` | `HomePage.tsx` (`HomeRoute`) | Public landing, redirects an already-authenticated visitor to `/app/today` | COMPLETE | — | public |
| `/pricing`, `/security`, `/contact`, `/privacy`, `/terms`, `/refund` | `PricingPage`, `SecurityPage`, `ContactPage`, `PrivacyPage`, `TermsPage`, `RefundPage` | Public marketing/legal/trust pages | COMPLETE | — | public |
| `/auth/sign-in`, `/auth/sign-up`, `/auth/forgot-password` | Sign-in/up/forgot-password | Password auth entry | COMPLETE | `captchaEnabled` affects CAPTCHA only | public |
| `/auth/verify-email`, `/auth/reset-password` | Email verification, recovery | Reachable regardless of auth state | COMPLETE | — | public |
| `/onboarding` | `OnboardingPage.tsx` | 3-step: profile (display name) → region (country/fiscal/locale/currency/timezone) → preferences (Simple Mode toggle + summary) | COMPLETE (intentionally narrow scope) | — | any authenticated, pre-onboarding |
| `/app/today` | `TodayPage.tsx` | Greeting, Safe-to-Spend, GoalsTodayCard (deposit maturities ≤60d), per-currency net worth, 6 most recent transactions; first-run onboarding state when zero accounts | COMPLETE | — | Free & Pro |
| `/app/money` | `MoneyPage.tsx` | Accounts list (archived toggle), links to FX converter and Categories, "add account" wizard | **PARTIAL** — no transaction/ledger list exists anywhere on this page; see § 5 | — | Free & Pro (accounts count gated) |
| `/app/money/converter` | `FxConverterPage.tsx` | Reference-rate currency converter | COMPLETE | — | Free & Pro |
| `/app/money/categories` | `CategoriesPage.tsx` | System (read-only) + custom category management, archive | COMPLETE | — | Free & Pro |
| `/app/money/statements`, `/statements/import`, `/statements/:importId` | `StatementsListPage`, `StatementImportPage`, `StatementImportDetailPage` | Bank statement import (CSV/OFX/QIF/CAMT), mapping, review | COMPLETE | — | Free & Pro (import count gated) |
| `/app/money/:accountId` | `AccountDetailPage.tsx` | Balance, badges, edit/archive, statement/reconcile actions, adaptive terms (card/loan/savings) | **PARTIAL** — no per-account transaction list; see § 5 | — | Free & Pro |
| `/app/money/:accountId/reconcile` | `ReconcilePage.tsx` | Statement-line-to-transaction matching/allocation | COMPLETE | — | Free & Pro |
| `/app/plans` (`?tab=overview\|recurring\|budget\|debts\|goals\|savings`) | `PlansPage.tsx` + 6 tab components | Overview, recurring rules, budgets, **debts** (payoff strategy/payments/contracts over liability accounts), **goals**, **savings** (deposit products over savings accounts) | COMPLETE | — | Free & Pro (budgets/recurring/goals count gated) |
| `/app/plans/debt/:accountId` | `DebtContractPage.tsx` | Full debt-contract wizard/edit | COMPLETE | — | Free & Pro |
| `/app/plans/goals/:goalId` | `GoalDetailPage.tsx` | Goal detail, contributions, projections | COMPLETE | — | Free & Pro (goal count gated) |
| `/app/documents` | `DocumentsPage.tsx` → `ReceiptsListPage.tsx` | Production Documents IA with an explicit Capture → Review → Save explanation, privacy contract, role-aware scan CTA, saved-receipts list and `ReceiptDetailModal`; the same local flow remains reachable from global Add | COMPLETE (Gate 26); built-in and unflagged | — | Free & Pro (successful saves/month gated) |
| `/app/reports` | `ReportsPage.tsx`; `ReportsView.tsx`; `reportModel.ts`; `reportService.ts`; `reportWorkbook.ts` | Bounded per-currency overview in both modes; Advanced filters, equal-period comparison and owner-only explicit workbook export | COMPLETE (Gate 28); built-in and unflagged | — | Free & Pro; display mode changes presentation, not entitlement (§ 14) |
| `/app/ai` | `AiPage.tsx`; `AiView.tsx`; `insightModel.ts`; `insightEngine.ts` | Provider-free read-only experience with five preset questions over existing Safe-to-Spend, overdue, per-currency cash-flow, budget-progress and debt-schedule outputs; explicit source and unavailable states | COMPLETE (Gate 30); built-in and unflagged | — | Free & Pro; no provider quota or entitlement distinction |
| `/app/settings` | `SettingsPage.tsx`; `SettingsExperience.tsx` | Exact seven-group account experience: Profile; Region & language; Simple/Advanced Mode; Plan & billing; Privacy & security; Help & support; Legal & about | COMPLETE (Gate 31); existing controls/permissions unchanged, generic profile error/retry added | — | Free & Pro; Settings is never mode-gated |
| `/app/help` | `HelpPage.tsx` | 3-step getting-started guide, language note, verified support channel and factual accessibility guidance | COMPLETE (Gate 31); reachable from desktop Sidebar, mobile More and Settings | — | Free & Pro |
| `/dev/*`, `/dev/ui` (13+ harness routes) | Various `*Harness.tsx` | Isolated component/flow harnesses for local dev and Playwright | INTERNAL | `import.meta.env.DEV` / `VITE_E2E` | n/a |
| `*` | `NotFoundPage.tsx` | 404 fallback | COMPLETE | — | public |

**Confirmed structural fact, not an assumption**: Debts and Savings are
**not** Money sub-pages — they are Plans tabs that operate on the *same*
liability/savings accounts Money creates and lists (`DebtsTab.tsx:28` and
`SavingsTab.tsx:27` both call `useAccounts()` directly). Money owns account
CRUD (create, edit, archive, balance); Plans owns the *financial-product*
layer on top (payoff strategy, contract terms, interest recording, savings
projections). This split already exists in the code and § 5 formalizes it
rather than inventing it.

## 4. Arhitectura principală recomandată

Two realistic variants, evaluated against the mandatory seven destinations
(Today, Money, Plans, Documents, Reports, Ask Moneiro, Settings).

### Variant A — Persistent sidebar (desktop) + bottom bar (mobile) — evolve the current pattern

This is what the app already has, real and tested
(`Sidebar.tsx`, `MobileNavigation.tsx`, `AppShell.tsx`, `filterNavItemsForBuild`
covered by `navigation.test.ts`).

- **Desktop** (`lg:` breakpoint, 1024px+): fixed 256px-wide left sidebar,
  all visible destinations in one vertical list, active-state accent bar,
  sign-out at the bottom. No profile/plan badge today (§ 8 proposes adding
  one).
- **Tablet**: currently falls back to the *mobile* pattern below the `lg`
  breakpoint (`Sidebar` is `hidden lg:flex`, `MobileNavigation` is
  `lg:hidden`) — a portrait tablet gets the phone bottom bar today, not a
  scaled-down sidebar. This is real current behavior, not a gap to silently
  fix here (§ 17 decision #2).
- **Mobile**: fixed bottom bar (Today, Money, raised center Add FAB, Plans,
  a 5th slot), a compact top header with a hamburger opening a `BottomSheet`
  for the rest (today: Documents, Reports, Settings, Help).
- **Advantage**: zero migration risk — already built, already accessible
  (skip link, focus-visible, `aria-label`s, safe-area insets), already
  covered by tests. Evolving it (visual refresh, added plan badge/breadcrumbs)
  is strictly additive.
- **Disadvantage**: a sidebar wastes horizontal space on narrower desktop
  windows; seven items plus Help plus a future plan badge is getting close to
  what a vertical list can hold gracefully without a visual redesign pass.
- **Complexity**: low — the redesign work is visual/spacing, not structural.
- **Compatibility with current routes**: full — no route changes needed.
- **Effect on Simple/Advanced**: sidebar items are pure top-level sections;
  hiding Advanced-only *sub*-items (e.g., an Advanced Plans tab) happens
  inside each section's own content, never by removing a whole top-level
  destination — Simple never removes Money, Plans, or Documents themselves.

### Variant B — Top header navigation (desktop) + same mobile pattern

- **Desktop**: a horizontal top bar (website-style tabs) instead of a
  sidebar; profile/settings/plan collapse into a corner menu.
- **Tablet**: same ambiguity as Variant A unless a dedicated tablet
  breakpoint is added (out of scope to decide here).
- **Mobile**: unchanged from Variant A — a top bar cannot hold seven
  destinations on a phone either, so mobile still needs its own bottom-bar
  pattern regardless of the desktop choice.
- **Advantage**: reclaims the left column for content (useful for
  Reports/dense tables later); feels closer to a "web app" than a "native
  app" — arguably more familiar to a first-time desktop user coming from a
  browser tab bar.
- **Disadvantage**: a full desktop-nav rebuild, re-testing every keyboard/
  landmark/focus behavior from scratch; loses the sidebar's always-visible
  active-section clarity (a top bar with 7-8 items competes with the page's
  own header for attention); no reuse of the elderly-friendly, already-
  validated always-visible list pattern.
- **Complexity**: medium-high — new component, new tests, a real behavior
  change users must relearn.
- **Compatibility with current routes**: full — no route changes needed
  either way.
- **Effect on Simple/Advanced**: same principle as Variant A (hide inside
  a section, never remove a top-level destination).

**Recommendation: Variant A**, evolved rather than replaced. It is already
built, tested, accessible, and matches the "usable by a 10-year-old and an
80-year-old" requirement better — an always-visible vertical list with icons
and labels is lower cognitive load than a horizontal tab strip competing with
page content. This is a recommendation for Gates 5+ to execute, not an
approved decision — see § 17 decision #1.

## 5. Contractul fiecărei secțiuni

### Today

- **Întrebarea utilizatorului**: "Can I safely spend right now, what's my
  situation, what's coming, what needs attention?"
- **Informația principală**: Safe-to-Spend (existing formula,
  `safeToSpend.ts` — never redefine it here; see `docs/safe-to-spend.md`).
- **Acțiunea principală**: the global Add action (transaction/transfer/
  account — `AddFlow.tsx`, reached from the FAB, present on every `/app/*`
  page today, not Today-specific).
- **Acțiuni secundare**: "View accounts" (→ Money), goal/deposit shortcuts
  from `GoalsTodayCard`.
- **Subsecțiuni**: Safe-to-Spend card (with its own "See the calculation"
  breakdown); `GoalsTodayCard` (deposits maturing ≤60 days, real, existing);
  per-currency net worth (never aggregated — § 2); 6 most recent
  transactions (`TransactionList`, editable/archivable inline).
- **Ce nu aparține acolo**: full transaction history (→ Money), budget
  configuration (→ Plans), account creation forms (→ Money, via the Add
  flow).
- **Confirmed gaps against the prompt's own expectations** — "recurring
  apropiat" (upcoming bills) and "insight-uri deterministe" (deterministic
  insights) are **not implemented on Today today**. `RecurringTab`'s
  overdue/planned occurrence logic exists but is not surfaced here; there is
  no insights module anywhere in `src/features/today/`. This is a real
  content gap for Gates 5+ to close, not something to silently invent a
  citation for.
- **Stări obligatorii**: loading (skeleton), first-run/zero-accounts
  (dedicated onboarding-style empty state, already real), populated. No
  distinct error state exists on Today itself today (each sub-widget handles
  its own query failure).
- **Mobil**: single scrolling column, cards stack vertically (current).
- **Desktop**: same single-column layout today (`max-w-6xl` shell) — no
  desktop-specific multi-column arrangement exists yet; a future desktop
  layout could use the freed width for a secondary column (e.g. upcoming
  items beside Safe-to-Spend) — proposal only, not decided here.
- **Free/Pro**: identical content; entitlement limits apply to what CAN
  exist (accounts/goals/etc.), never to what's shown once it exists.
- **Simple/Advanced**: fully visible in both — Today is the primary Simple
  surface (§ 6).

### Money

Confirmed organization today (§ 3): a flat account list plus two link-outs
(converter, categories) plus per-account detail pages that host
statement/reconciliation actions. **No transaction ledger exists anywhere.**

Recommended organization for Gates 5+ (a decision point, § 17 #5):

- **Tabs within `/app/money`**: **Accounts** (current list, default) and a
  **new Transactions tab** — a real ledger (filterable by account/date/
  category/type) that does not exist today. This directly fixes the
  confirmed gap: `TransactionList` currently renders only 6 rows on Today
  and nowhere else (`grep` confirms zero other call sites besides a dev
  harness).
- **Transfers**: not a separate tab — a transaction *type*, created via the
  existing Add flow and shown filtered inside Transactions, exactly as the
  data model already treats them (`TransactionView.type === 'transfer'`).
- **Categories, FX converter**: stay as they are today — reachable actions/
  sub-pages from Money, not tabs (they're configuration/tools, not ledgers).
- **Statements, Reconciliation**: stay as per-account contextual actions
  (already the current, correct pattern via `AccountDetailPage`) plus the
  existing `/app/money/statements` list for a cross-account view.
- **Debt contracts**: **stay under Plans**, not Money (§ 3's confirmed
  structural fact) — Money only ever owns the liability *account* itself
  (name, type, balance, archive). Duplicating debt-contract UI into Money
  would fork the same data into two places.
- **Pagini de detaliu**: `AccountDetailPage` gains a real per-account
  transaction list (same gap, account-scoped instead of global) alongside
  its existing balance/terms/actions.

### Plans

Confirmed organization today: 6 tabs — Overview, Recurring, Budget, Debts,
Goals, Savings (`PlansPage.tsx:11`) — already more than the prompt's
3-item framing (budgets/recurring/goals); Debts and Savings are real,
existing Plans tabs and stay exactly where they are (§ 3, § 5 Money).

- **Active/paused/completed/archived**: already differentiated per domain
  today and must stay differentiated, not collapsed into one generic status:
  recurring rules have `active`/`suspended`/`archived`
  (`RecurringTab.tsx:157`); budget periods have `active`/`archived`
  (`BudgetTab.tsx`); goals and debts have their own archive flags
  (`is_archived`) plus domain-specific completion (a goal reaching its
  target, a debt reaching zero). Premium 1.0 must preserve every one of
  these distinctions — a generic "archived" catch-all would lose real
  information (e.g. "paused because I'm between jobs" vs "done, goal
  reached").
- **Ce nu aparține acolo**: account creation (→ Money), receipt/OCR review
  (→ Documents).

### Documents

- **Receipts**: always-real core destination — the bounded saved-receipts list
  (`ReceiptsListPage.tsx`), each opening a detail modal linked to its
  transaction.
- **OCR**: the role-aware entry point is explicit on Documents and remains in
  the global Add flow. Both lazily mount the same `ReceiptFlow.tsx`
  Capture → on-device OCR → Review → Save sequence; no duplicate workflow or
  provider path exists.
- **Review**: `ReceiptReviewModal.tsx` — merchant/date/total/account/category
  confirmation before saving, with duplicate detection.
- **Privacy**: the receipt photo is **never persisted** — confirmed
  explicitly in the component's own doc comment (`ReceiptsListPage.tsx:14`,
  "The photo is never shown — it was never kept") and in
  `receiptModel.ts`'s own contract comment ("NOTHING here is persisted until
  the user confirms: no photo, object URL, blob, raw OCR text or evidence").
  This must never regress (§ 16 non-goal).
- **Quota**: Free = 10 receipts/month (`FREE_PLAN_LIMITS.receiptOcrPerMonth`,
  `src/features/billing/pricing.ts:30`), Pro = unlimited, enforced
  server-side via `usePlanLimitGate`'s `receipt_ocr` feature.
- **Relația cu tranzacțiile**: a confirmed receipt always creates (or is
  reviewed against) a real transaction — Documents is a view *onto*
  transaction data with receipt metadata attached, never a parallel ledger.
- **Statement imports**: live under Money (`/app/money/statements`), not
  Documents — a statement is a bank-provided reconciliation source, not a
  user-captured document; Gates 5+ should not merge these two without an
  explicit decision, since they serve different purposes (reconciliation vs
  expense capture).

### Reports

Structure only — no library choice here (explicitly out of scope).

- **Overview**: a landing view summarizing spend/income/net-worth trend,
  reusing already-correct money formatting/decimal math — never a new,
  parallel calculation engine when `safeToSpend.ts`/`money.ts` already have
  the primitives.
- **Filters**: date range, account(s), category(ies), currency — consistent
  with filters already used elsewhere (e.g. `ReceiptsListPage`'s archived
  toggle, `TransactionList`'s existing filtering patterns) rather than a
  bespoke filter UI.
- **Report types**: at minimum, spending-by-category, income-vs-expense over
  time, net-worth-over-time, per-currency breakdowns (never aggregated
  falsely — § 2).
- **Export Excel**: a real, explicit user-triggered export — mirrors the
  existing `dataExport` feature's own discipline (owner-scoped, explicit
  field allowlist, no silent background job) rather than a new,
  independently-designed export path.
- **Implemented catalog**: Cash Flow, Spending by Category and Net Worth,
  plus per-currency summary and an owner-only workbook with Summary, Cash Flow,
  Categories and Net Worth sheets. No charting library is used.

Gate 27 now makes the minimum data families concrete without widening this UI
contract: three authenticated, RLS-authoritative, read-only summaries provide
daily income/expense, spending by category, and daily net worth for an inclusive
maximum 366-day interval. Monetary values remain exact decimal strings;
pending/cleared rows and source counts stay explicit; original currencies are
never combined or converted; net worth uses the same signed effects as
`account_balances`. Gate 28 renders this contract in both display modes. Simple
shows the overview; Advanced adds date/account/category/currency/status filters,
an equal-length previous-period comparison and owner-only explicit workbook
export. Exact money remains text in the workbook, Reports is unflagged, and no
new formula, FX aggregate, entitlement or pricing distinction was introduced.

### Moneiro AI

- **Poziționarea în navigație**: the 6th of the seven primary destinations
  (already reserved: `id: 'ai'`, `navigation.ts:34-40`).
- **Catalogul determinist Gate 29**: Safe-to-Spend breakdown, overdue
  obligations, cash flow, budget progress and debt interest. The engine receives
  typed, already-computed product outputs and never invents or recomputes a
  figure.
- **Ce nu poate face**: create, edit, archive, or delete anything; move
  money; change settings; access another household's data. Read-only,
  explicitly, in Premium 1.0 (§ 16).
- **Relația cu insight-urile deterministe**: Moneiro AI surfaces and explains
  the *same* deterministic calculations Today/Reports/Plans already show
  (Safe-to-Spend's own breakdown, budget progress, overdue bills) — it is a
  conversational lens onto existing, auditable math, never a second,
  independent source of truth.
- **Suprafața Gate 30**: exact five preset questions, no text box/free-form
  prompt, no provider selection and no write control. Each answer renders the
  copied facts, explicit uncertainties and a link to its authoritative source.
- **Stări offline/unavailable**: missing, loading, error, offline or incomplete
  sources render explicitly and emit no fallback facts. Safe-to-Spend and
  overdue disable occurrence generation and fail closed unless their shared
  horizon is already complete. There is no quota state because the local engine
  has no provider and makes no network request.
- **Read-only în Premium 1.0**: explicit, mandatory — see § 16.
- **Provider**: not chosen here (explicitly out of scope) — cost/architecture
  evaluation is its own future gate per `docs/launch-roadmap.md` § 9 item 3.
- **Output boundary**: source attribution and uncertainties are explicit;
  suggestions and actions are empty, and provider/network/writes/new financial
  calculations are declared absent and structurally tested.

### Settings

Gate 31 implements the owner-approved structure exactly, organizing existing
controls rather than inventing settings:

1. **Profile** — account email plus display name.
2. **Region & language** — country, fiscal residence, UI language, currency
   and timezone, with the existing profile update behavior.
3. **Simple/Advanced Mode** — the existing peer selector and permanent
   reassurance that changing mode never deletes or stops data (§ 6).
4. **Plan & billing** — the existing `PlanSection`, with no entitlement,
   pricing or payment-behavior change.
5. **Privacy & security** — existing session sign-out, `ExportSection` and
   `DeleteAccountSection`; no new privacy/security control.
6. **Help & support** — link to `/app/help` and the verified canonical support
   email from `legalConfig`; no second channel or secret-handling flow.
7. **Legal & about** — links to the existing public Terms, Privacy and Refund
   routes plus the existing Install App option; no duplicated legal copy,
   version claim or publication/effectiveness assertion.

A failed profile query now renders a generic retryable error instead of a
permanent loader, while genuine pending/no-data states retain the loader. The
underlying failure is never printed. Settings remains identical in Simple and
Advanced access, and no account permission or write contract changed.

## 6. Simple versus Advanced

**Current reality, confirmed**: `simple_mode` is a stored boolean
(`profiles.simple_mode`, defaults `false` at signup — `OnboardingPage.tsx:45`)
with **zero functional effect anywhere in the app today**. This section
defines the target contract Gates 5+ must implement; nothing below is
already built.

**Principiul obligatoriu**: Simple Mode must be a fully usable money-management
app on its own — not a trimmed demo. A Simple-only user must be able to:
see their real financial position, add income/expenses/transfers, set up a
basic budget, track recurring bills, save toward goals, and capture receipts
— without ever needing Advanced.

| Funcție | Simple | Advanced | Motiv |
|---|---|---|---|
| Today (Safe-to-Spend, net worth, recent activity) | ✅ | ✅ | Core value proposition; never gated. |
| Accounts — create/edit/view (checking, cash, savings, card, loan) | ✅ | ✅ | Managing money requires accounts to exist; hiding account creation would break the "fully usable" principle. |
| Transactions — record income/expense | ✅ | ✅ | Core daily use. |
| Transfers — simple, same-currency | ✅ | ✅ | Common, low-complexity action. |
| Transfers — cross-currency with manual rate override | Simplified (auto reference rate only) | Full (rate source choice: reference/bank-actual/manual) | The existing `FxRateSelector` already exposes provider/manual choice — Simple keeps the auto path only, per "hide complexity, not data": the transfer itself and its amount are never hidden. |
| Budgets — create period, allocate per category, view progress | ✅ (basic) | ✅ (+ archived-period history, advanced allocation tuning) | Budgeting is core; historical/archived period drill-down is a power-user need. |
| Recurring — create/edit/pause/skip a bill or income rule | ✅ (basic fields) | ✅ (+ goal-contribution linking, `include_in_safe_to_spend` toggle) | Basic recurring bills are essential; linking a rule to fund a goal automatically is an advanced configuration choice. |
| Goals — create, contribute, track | ✅ | ✅ | Already simple UX; no reason to gate. |
| Documents/Receipts — scan, review, save | ✅ | ✅ | Core capture flow; must stay available in Simple per the mandatory principle. |
| Debts — record a debt account, make a payment | ✅ (record payment only) | ✅ (+ payoff-strategy ordering, APR/contract editing, card-charge recording) | Paying down debt is essential; strategy configuration and contract-term editing are power-user tooling. The debt *account itself* and its balance are always visible in both modes (§ 2 — data is never hidden). |
| Savings — view a savings account, record a manual deposit | ✅ | ✅ (+ rate-change history, payoff/contribution simulator) | Viewing/using savings is core; the simulator and rate-change tooling are advanced. |
| FX converter (multi-source, manual rate) | Basic reference-rate lookup only | Full converter page (`/app/money/converter`) | Most users need "what's this worth," not source comparison. |
| Statements import / Reconciliation | Hidden from primary nav, reachable (§ 7) | ✅ | Bank-statement reconciliation is a bookkeeping-power-user workflow, not an everyday need. |
| Categories management (custom categories) | ✅ (add/use) | ✅ (+ archive management UI) | Categorizing spend is essential; archived-category housekeeping is advanced. |
| Reports — overview | ✅ | ✅ | A simple summary view belongs in Simple. |
| Reports — detailed filters, comparisons, Excel export | Hidden | ✅ | Power-user analysis. |
| Ask Moneiro | ✅ | ✅ | Read-only help benefits everyone, especially a less-confident user. |
| Settings — profile/region/language/currency/timezone/Simple↔Advanced/plan/export/delete/help | ✅ (essential set) | ✅ (same, unchanged) | Settings itself is never mode-gated — a Simple user still owns their account. |

**Candidat recomandat pentru Simple** (per the prompt's own suggested list,
verified against the real feature set above, adjusted where a real feature
didn't fit the prompt's assumption): Today; accounts (view + basic create/
edit); transactions; simple transfer; budgets (basic); recurring (basic);
goals; Documents; Settings essentials. **Confirmed correct as proposed.**

**Candidat recomandat pentru Advanced** (same verification): FX converter
(full); statements/reconciliation; debt contracts (strategy/terms, not the
account itself); complex filters (Reports); advanced configuration
(recurring goal-linking, budget archived-period drill-down); detailed
reports; savings simulator/rate-change tooling. **Confirmed correct as
proposed, with the debt/savings account-vs-tooling distinction above added
for precision.**

### Contract obligatoriu (mandatory for every Gates 5+ implementation)

- Switching Simple↔Advanced **never deletes, archives, or mutates data**.
- Calculations remain byte-for-byte identical regardless of mode —
  Safe-to-Spend, interest, budget math never branch on `simple_mode`.
- RLS and authorization never depend on `simple_mode` — it is a pure
  client-side display preference, never a security boundary (already true
  structurally: `simple_mode` never appears in any RLS policy or Edge
  Function today, confirmed by its total absence outside the two components
  named above).
- Entitlements (Free/Pro limits) are fully independent of Simple/Advanced —
  a Free user hits the same account/budget/goal limits in either mode.
- A feature hidden by Simple keeps its underlying data untouched; switching
  to Advanced reveals it exactly as it was.
- Returning to Simple **never** auto-pauses, auto-archives, or otherwise
  silently changes a recurring rule, budget, debt strategy, or any other
  in-progress process that Advanced had configured.

## 7. Comportamentul rutelor directe

**Recommended primary rule: Option A** — a direct route to an Advanced-only
*tool/management* surface (FX converter, statement import, reconciliation)
accessed while in Simple Mode redirects to the parent section (Money) with a
clear, non-blaming explanatory message ("This is an Advanced feature — switch
to Advanced to use it," with a one-tap switch action in the message itself,
never a silent bounce).

**One justified exception (Option B)**: a direct link to a *detail page for a
user's own already-existing record* that happens to be Advanced-tagged — the
debt-contract detail page (`/app/plans/debt/:accountId`) reached from a
bookmark, a notification, or a previous Advanced session — must **not**
redirect away from the user's own data. It renders read-only with a visible
"Switch to Advanced to edit" action instead. Redirecting a user away from
their *own* debt contract would read as data loss even though nothing was
actually deleted, violating § 2's "no data loss" principle in spirit if not
in fact.

**Why not Option C** (show the full Advanced page regardless of nav):
rejected as the default — it would make Simple Mode meaningless the moment
any user learns a direct URL, undermining "Simple hides complexity" for no
real benefit; kept only for the narrow, justified exception above.

**Simple Mode must never be used as an authorization mechanism.** This is
purely a display/UX rule — nothing in Gates 5+ may treat "is in Simple Mode"
as equivalent to "is not allowed to." The distinction from entitlements:

- A Free user hitting a Pro-gated feature keeps the existing, correct
  behavior — `usePlanLimitGate`'s dialog (`PlanLimitDialog.tsx`), server-
  authoritative (`handleError`), never a route redirect.
- "This needs Advanced" (a UX/display choice, reversible instantly by
  flipping a Settings switch) must **never** be presented with the same
  visual language as "this needs Pro" (a billing decision) — conflating the
  two would make a free power-user feature look like a paywall, and vice
  versa. Two distinct message patterns, two distinct visual treatments.

## 8. Navigația desktop

- **Sidebar** (Variant A, § 4): fixed left, 256px today — keep as the base,
  refine visually.
- **Ordinea destinațiilor**: Today, Money, Plans, Documents, Reports, Ask
  Moneiro, Settings — the existing, fixed order (`navigation.ts:28-42`);
  unchanged.
- **Active state**: already implemented — left accent bar + soft background +
  icon/text color change (`Sidebar.tsx:41-49`); keep.
- **Collapsed/expanded**: not currently justified — the sidebar is narrow
  enough (256px) and the item count small enough (≤8) that a collapse toggle
  would add interaction cost without a clear payoff; revisit only if a
  future item count grows materially.
- **Acces la profil/settings**: Settings is a normal nav item today; no
  separate profile-avatar affordance exists. Recommend adding a small
  profile/plan summary above sign-out at the sidebar's bottom (name +
  Free/Pro badge) — new UI, not yet built, flagged for Gates 5+.
- **Plan badge**: recommend a small, calm badge ("Free" / "Pro") near the
  profile area — informational, never a nagging upgrade prompt inline in
  navigation (no dark pattern per § 2); an upgrade CTA belongs in Settings'
  Plan section, which already exists and already handles this correctly.
- **Responsive max-width**: the shared content shell already caps at
  `max-w-6xl` (`AppShell.tsx:50`) — keep for readability on very wide
  monitors.
- **Breadcrumbs/back navigation**: no reusable breadcrumb component exists
  today — every detail page hand-rolls its own "back to X" link
  (`AccountDetailPage.tsx`'s `BackLink`, `FxConverterPage.tsx`'s inline
  `Link`, `DebtContractPage`/`GoalDetailPage` likely following the same
  pattern). Recommend a small shared `BackLink`/`Breadcrumb` primitive in
  Gates 5+ to stop this duplication — not a new pattern, just consolidating
  the existing one.
- **Keyboard navigation**: already solid — every interactive element uses
  `focus-visible:outline` consistently; `Modal.tsx` has a real focus trap
  (`useFocusTrap.ts`) with Escape-to-close.
- **Skip link**: already exists and works (`AppShell.tsx:29-34`, jumps to
  `#main-content`) — keep unchanged.
- **Landmarks**: `<nav aria-label>` on both Sidebar and MobileNavigation
  (`navigation:primary`), `<main id="main-content">` — already correct,
  keep.

## 9. Navigația mobilă

Confirmed current implementation (`MobileNavigation.tsx`): bottom bar with
Today, Money, a raised central Add FAB, Plans, and a 5th slot (AI, when
`showAiPlaceholderPage` is true — absent in a real production build today,
since AI is still a placeholder) — a **hybrid** of "bottom nav (≤5 items)"
and "header menu/drawer for the rest" already, not a choice still to make
structurally, but a real usability gap exists in what fills those five slots.

- **Destinațiile primare** (bottom bar): recommend **Today, Money, [Add],
  Plans, Settings** — replacing today's AI slot. Rationale: Settings is
  needed far more often, and by a wider range of users (including the
  least tech-confident, per § 1's "10 to 80" requirement) than a read-only
  AI assistant that can wait one tap away in More; AI is not even shown in
  a real production build today anyway (`showAiPlaceholderPage` is false in
  `PROD`), so the current 5th slot is effectively unused in production as
  it stands.
- **Conținutul "More"** (the existing header menu `BottomSheet`): Documents,
  Reports (once real), Ask Moneiro, Help — plus Settings stays reachable
  from both places is unnecessary; move it fully to the primary bar per
  above, and drop it from the sheet.
- **Accesul la Settings**: fixed by the above — a primary bottom-bar slot
  instead of buried in a sheet.
- **Preserved route state**: not implemented today (no scroll-position or
  form-state restoration on tab switch) — acceptable for Premium 1.0, not a
  blocker; flagged only.
- **Safe-area**: already handled correctly —
  `pb-[env(safe-area-inset-bottom)]` on the bar itself and matching bottom
  padding reserved in `AppShell.tsx:50`.
- **Keyboard/focus**: `focus-visible` outlines present on every bar item and
  the FAB; no keyboard trap.
- **Foarte mici ecrane**: the bar already uses `min-w-touch`/`min-h-touch`
  and `whitespace-nowrap` — no observed overflow risk down to typical small-
  phone widths; not re-verified pixel-by-pixel here (visual QA is a Gates
  5+ task, not this docs-only gate).

**Recommendation**: keep the existing hybrid architecture (bottom bar +
FAB + header menu sheet) — it already satisfies "not cramming seven items
into a bottom bar" — but swap AI for Settings in the primary slot, and
simplify More's contents accordingly. This is a small, low-risk adjustment
to an already-correct pattern, not a rebuild.

## 10. Ierarhia informației

Standard order for every page, confirmed as the pattern already followed by
`TodayPage`, `MoneyPage`, `AccountDetailPage`, `PlansPage`, and formalized
here for consistency going forward:

1. **Context/titlu** — page `<h1>`, sometimes with a back-link above it.
2. **Informația principală** — the one number/status the page exists to
   show (Safe-to-Spend, an account balance, a debt's owed amount).
3. **Acțiunea principală** — the one obvious next step (Add, Save, Confirm).
4. **Starea curentă** — badges, status pills (archived, active, overdue).
5. **Detalii** — supporting cards/lists/tables.
6. **Acțiuni secundare** — edit/archive/export, visually subordinate to the
   primary action.
7. **Ajutor/explicații** — hints, "See the calculation," empty-state
   guidance.

**PageHeader**: title + optional back-link + optional single primary action,
right-aligned on desktop, stacked on mobile — the pattern `MoneyPage.tsx`'s
header already follows (`<header className="flex items-center justify-
between">`); formalize as a shared component in Gates 5+ rather than
continuing to hand-roll it per page.

**SectionHeader**: a lighter-weight version for in-page subsections (e.g.
Today's "Recent" heading) — same principle, smaller scale.

**Cards**: the primary content container today (`Card`, with `elevation=
"plain"` for flatter list rows) — keep as the base primitive.

**Lists vs tables**: lists (card-per-row) for anything primarily mobile-
consumed (accounts, transactions, receipts); a real table only where dense
tabular comparison genuinely helps (a future Reports detail view) — no
table component exists in the UI kit today (`src/components/ui/` has no
`Table.tsx`), so this is new work for Gates 5+/Reports specifically, not an
existing pattern to preserve.

**Tabs**: query-param-driven (`?tab=`), already the pattern for Plans
(`PlansPage.tsx`) — reuse for Money's new Transactions tab (§ 5) rather than
inventing a second tab mechanism.

**Filters**: no standalone filter-bar component exists today; each surface
(archived toggle, tab switch) rolls its own minimal filter. A shared filter
pattern is new work for Reports/Money-Transactions in Gates 5+.

**Modals vs pages**: the existing rule, confirmed consistently across the
codebase, is: a *quick, single-purpose* action (record a payment, edit a
category, confirm an archive) is a `Modal`; a *multi-step or data-heavy*
flow (debt contract, goal detail, onboarding) is its own page/route. Keep
this distinction.

**Desktop master-detail**: not used anywhere today (every detail view is a
full route, e.g. `/app/money/:accountId`, not a split-pane). Introducing
master-detail (e.g. an account list beside its detail on wide desktop) is a
real, larger UX change — flagged as a Gates 5+ option, not decided here.

**Mobile sequential flow**: already the pattern (list → tap → full-screen
detail/route) — keep.

## 11. Matricea stărilor obligatorii

Every primary surface must define all seven states below. "✓ pattern exists"
means the exact mechanism is already implemented somewhere and should be
reused, not reinvented.

| Suprafață | Loading | Empty | Error | Offline | Limit reached | Read-only | Success |
|---|---|---|---|---|---|---|---|
| Today | Page and per-section `Skeleton` ✓ | first-run plus honest per-section `EmptyState` ✓ | generic per-section `ErrorState` + real retry ✓; cached accounts/transactions stay visible with a warning on background failure | global `OfflineBanner` ✓ | n/a | n/a | implicit (data renders) |
| Money (accounts) | `Skeleton` ✓ | `EmptyState` + CTA ✓ | generic `ErrorState` + real retry ✓; cached account data survives background failure | global `OfflineBanner` ✓ | `PlanLimitDialog` on create ✓ | n/a | toast on save (existing pattern) |
| Money — Transactions (§ 5) | initial and next-page loading ✓ | zero-transactions and filtered-empty are distinct ✓ | initial and next-page errors are retryable ✓; already loaded pages survive a next-page failure | global banner applies | n/a (no transaction-count limit exists) | n/a | toast on save (existing pattern) |
| Plans (each tab) | dependency-aware `Skeleton` ✓ | `EmptyState` ✓ | every required query failure is generic and retryable ✓; no failed dependency collapses into empty/partial truth | global banner applies | `PlanLimitDialog` ✓ | viewer controls remain read-only ✓ | toast ✓ |
| Documents | context/detail loading is explicit ✓ | receipt list and detail empties ✓ | retryable context/detail errors ✓; a receipt list remains visible when only a supporting query fails | global banner applies | `PlanLimitDialog` (OCR) ✓ | role and prerequisite states ✓ | implicit |
| Reports | page loading ✓ | zero-data result ✓ | fatal and partial/filter failures are retryable ✓; cached report output remains visible during background failure | global banner applies | n/a | export remains owner-only ✓ | explicit generated result/export |
| Moneiro AI | source loading is explicit ✓ | fail-closed unavailable state ✓ | source failure is retryable ✓; missing/loading/error/offline/incomplete inputs never fabricate facts | explicit unavailable/offline state ✓ | n/a (provider-free surface) | ✓ always read-only (§ 16) | deterministic attributed answer |
| Settings | `FullScreenLoader` ✓ | n/a | `ProfileGate`'s retryable `Alert` ✓ | global banner applies | n/a | n/a | toast ✓ |
| Global app shell | `FullScreenLoader`/`HouseholdGate` skeleton ✓ | n/a | `HouseholdGate`'s retryable `Alert` ✓, `RouteErrorBoundary` ✓ | `OfflineBanner` (native online/offline events) ✓ | n/a | n/a | n/a |
| Unknown route / unavailable detail | n/a | global `*` route uses `NotFoundPage`; detail pages distinguish successful-empty/not-found from failed reads ✓ | failed reads never claim not-found ✓ | global banner applies | n/a | preserves the existing indistinguishable inaccessible/missing contract ✓ | recovery action returns to a real route ✓ |

Every state, per the prompt's own requirement:

- **Mesaj**: plain language, no raw error/SQL text — already the enforced
  rule (`ProfileGate`/`HouseholdGate` show only generic, localized copy;
  `RouteErrorBoundary.tsx` deliberately never logs/displays the caught
  error because it may carry financial data).
- **Acțiune**: a real retry where recoverable (`ProfileGate`/`HouseholdGate`
  pattern) — never a dead-end error with no next step.
- **Accesibilitate**: `role="status"`/`aria-live="polite"` on loading
  spinners (already used in `HouseholdGate.tsx:62`) — required on every new
  loading/error surface too.
- **Ce date rămân vizibile**: cached data must stay visible during a
  background refetch/error (TanStack Query's default `isError` still allows
  reading stale `data` where sensible) — do not blank a screen just because
  a refetch failed.
- **Ce nu trebuie pierdut**: in-progress form input, exactly like Gate 1d's
  loading→loaded rule for date fields (`docs/date-time-contract.md`) — the
  same discipline extends to every future async-dependent form field, not
  just dates.

## 12. Terminologie

Canonical English terms for i18n (`src/i18n/locales/en/*`), confirmed against
the real key contract where a real key already exists:

| Term | Confirmed existing key | Note |
|---|---|---|
| Today | `navigation:today` | — |
| Safe to Spend | (planning namespace, e.g. `planning:safeToSpend.*`) | already the exact term used in `SafeToSpendCard.tsx` |
| Money | `navigation:money` | — |
| Account | `money:account.*` | — |
| Transaction | `money:txn.*` | key prefix is `txn`, not `transaction` — flagged below |
| Transfer | `money:transfer.*` | — |
| Plan (the section) | `navigation:plans` | plural in nav; singular "Plan" also means the Free/Pro subscription tier (`settings:plan.*`) — **ambiguous term, flagged below** |
| Budget | `planning:budget.*` | — |
| Recurring | `planning:recurring.*` | — |
| Goal | `planning:goal*` (via `GoalDetailPage` etc.) | — |
| Document | `documents:*` | — |
| Receipt | `receipts:*` | — |
| Report | `reports:title` only today (placeholder) | full vocabulary doesn't exist yet |
| Moneiro AI | `navigation:ai` and `ai:title` = **"Moneiro AI"** | aligned by the owner decision and shipped consistently in Gate 30 |
| Simple Mode | `onboarding:preferences.simpleMode` | — |
| Advanced Mode | no existing key (Advanced doesn't exist as a concept in code yet) | new term for Gates 5+ |
| Archive | `money:account.archive`, `planning:recurring.*` reuse the same verb | consistent already |
| Restore | Accounts, custom categories, generic transactions, goals, reserve/interest events, recurring rules, budget periods and import profiles have checked paired verbs | Parent-owned rows restore only through their parent lifecycle; destructive delete remains out of scope |
| Pause | `planning:recurring.suspend` uses "suspend," not "pause" | **terminology mismatch — flagged below** |
| Complete | goal completion exists conceptually, no single canonical "Complete" label confirmed across domains | needs a consistent term in Gates 5+ |

**Termeni ambigui semnalați** (surfaced, not resolved here):

1. **"Plan"** means both a top-level nav section (Plans: budgets/recurring/
   debts/goals/savings) and the subscription tier (Settings → "Plan"
   section, Free/Pro). Two different concepts, same English word, in the
   same app. Recommend Gates 5+ keep "Plans" (nav, plural) vs "Subscription"
   or "Billing plan" (Settings) to disambiguate in UI copy, without renaming
   any route or i18n namespace here.
2. **"Pause" vs "Suspend"** — the prompt's own required terminology list
   uses "Pause," but the real, shipped key is `recurring.suspend`
   ("Suspend"). Both mean the same thing to a user. Recommend standardizing
   on "Pause" going forward (friendlier, more common consumer-app term) —
   a copy-only change for a future gate, not made here.
3. **"Restore"** was originally limited to a skipped recurring occurrence.
   Gates 22 and 23 added paired checked verbs for accounts/custom categories and
   generic transactions. Gate 24 completes goals, reserve/interest events,
   recurring rules, budget periods and import profiles while preserving exact
   prior statuses and parent ownership. This Gate 3 note is retained as
   provenance; the current product no longer has that restore asymmetry.

**Nu se rescriu traducerile existente** — this section documents, it does
not change, any `.ts` locale file.

## 13. Reguli de accesibilitate

Confirmed already real, keep unchanged as the baseline every new Premium
surface must match:

- **Structură semantică**: `<nav aria-label>`, `<main id="main-content">`,
  heading hierarchy per page (`<h1>` once per page, confirmed pattern).
- **Keyboard**: full tab-order support, no keyboard traps, `Modal.tsx` has a
  real focus trap (`useFocusTrap.ts`) with Escape-to-close.
- **Screen reader labels**: `aria-label` on icon-only buttons (`IconButton`,
  the mobile menu trigger, the Add FAB) — confirmed pattern to continue.
- **Focus visible**: consistent `focus-visible:outline` utility class used
  everywhere — continue, never remove for a "cleaner" look.
- **Focus restoration**: modals return focus to their trigger on close (part
  of `useFocusTrap`'s existing contract) — extend the same discipline to any
  new sheet/drawer/dialog.
- **Target tactil**: `min-h-touch`/`min-w-touch` utility classes already
  enforced on every interactive control — continue for every new control.
- **200% zoom/reflow**: not automatedly tested today (no reflow test in
  `src/test/`) — a real gap, flagged for Gates 5+ QA, not fixed here.
- **Reduced motion**: `prefers-reduced-motion` handled app-wide
  (`global.css:68-77`) — continue.
- **Contrast**: the semantic color-token system exists
  (`tailwind.config.ts`) but has **no automated contrast-ratio verification**
  (already flagged in `docs/launch-roadmap.md` § 4.F) — unresolved, carried
  forward, not solved by this gate.
- **Mesaje care nu depind doar de culoare**: status badges already pair
  color with text/icon (e.g. `Badge tone="danger"` always has accompanying
  label text) — continue this pairing for every new status indicator.
- **Grafice cu alternativă textuală**: no chart component exists yet
  (Reports is a placeholder) — a hard requirement for Gates 5+'s Reports
  implementation: every chart needs a real textual/tabular equivalent, not
  an afterthought.
- **Formulare cu erori asociate câmpurilor**: already the pattern (`Input`'s
  `error` prop renders inline, associated text, confirmed across every form
  component read during this audit) — continue.
- **Limbaj ușor de înțeles**: existing copy is already plain (no jargon
  observed in i18n strings reviewed) — a standing rule for every new string,
  not a retrofit task.

## 14. Free/Pro versus Simple/Advanced

Confirmed independent axes — no code path today conflates them (`simple_mode`
never appears near any entitlement/RLS check; `usePlanLimitGate` never reads
`simple_mode`).

| Exemplu | Free Simple | Free Advanced | Pro Simple | Pro Advanced |
|---|---|---|---|---|
| Accounts | up to 3 (`FREE_PLAN_LIMITS.accounts`), basic create/edit | up to 3, same limit — Advanced adds no extra account slots | unlimited, basic create/edit | unlimited, full account tooling |
| Budgets | up to 5 periods, basic allocation UI only | up to 5 periods, + archived-period drill-down | unlimited, basic UI | unlimited, + archived-period drill-down |
| Recurring rules | up to 5, basic fields only | up to 5, + goal-linking config | unlimited, basic fields | unlimited, + goal-linking config |
| Goals | up to 3 | up to 3 (Goals has no Advanced-only tooling per § 6) | unlimited | unlimited |
| Statement imports | 1/month, hidden from Simple nav (§ 7) but reachable | 1/month, full reconciliation tools | unlimited, hidden from Simple nav but reachable | unlimited, full tools |
| Receipt OCR | 10/month, full capture flow (Simple-visible per § 6) | 10/month, same | unlimited, same flow | unlimited, same flow |
| FX converter | basic reference lookup only | full converter page | basic reference lookup only | full converter page |
| Debt payoff-strategy tooling | not shown (record-payment only) | shown, full strategy/contract editing | not shown (record-payment only) | shown, full strategy/contract editing |

**Prices unchanged**: Pro — $5.99/month, $49.99/year
(`src/features/billing/pricing.ts:11`, `PRO_PRICE_USD`) — confirmed source,
not restated from memory, not modified here.

**Free-plan limits unchanged**: accounts 3, budgets 5, recurring rules 5,
goals 3, statement imports 1/month, receipt OCR 10/month
(`FREE_PLAN_LIMITS`, same file) — Pro is unlimited (`null`) on every one of
these, confirmed via the same RPC every entitlement gate already reads
(`get_household_entitlements()`).

**Nicio funcție Premium nouă discutată în acest document nu are nevoie de un
entitlement nou** — Simple/Advanced is a pure display-mode axis over
*existing* entitlement-gated features; nothing in § 5/§ 6 proposes a new
billable capability. If a future gate proposes one (e.g. a Reports-export
row limit, an Ask Moneiro message quota) without an approved entitlement,
that specific item must be marked:

`DECISION REQUIRED — GATE 17`

No such item exists in this document today — flagged as a rule for future
gates to follow, not because one was found here.

## 15. Feature flags și placeholder-uri

Confirmed inventory, `src/lib/env.ts`:

| Feature flag | Valoare implicită | Suprafața | Motivul | Criteriul de eliminare |
|---|---|---|---|---|
| `showAiPlaceholderPage` | `!isProduction` (true in dev/test, false in any real build) | AI nav entry + route only | AI remains a literal placeholder and cannot appear as a clickable promise in production | Remove when AI has a real implementation, then show it unconditionally |
| `captchaEnabled` (`VITE_CAPTCHA_ENABLED`) | `false` | Sign-in/sign-up CAPTCHA challenge | Opt-in until Turnstile is provisioned for the target environment | Remove once Turnstile (or a replacement) is permanently active everywhere it's needed |
| `sentryEnabled` (`VITE_SENTRY_ENABLED`) | `false` | Global error monitoring | Opt-in until a DSN is wired for the target environment (`docs/launch-roadmap.md` § 9 decision log #7) | Becomes an environment-only toggle once Sentry is permanently live in production — not a product decision at that point |
| `isSupabaseConfigured` (derived, not a manual flag) | computed from env vars | `ConfigGate` — blocks the entire app | Hard requirement, not a product toggle | n/a — always required |

**Not a code-level flag today**: "maintenance mode" and "invite-only" are
referenced in Gate 3's own brief as current operational states, but an
exhaustive case-insensitive grep across `src/` for "maintenance"/"invite"
found **no such gate implemented anywhere in application code** — these are
operational/deployment-level states (no public deploy has happened;
signup-gating decisions are recorded in
`docs/launch-roadmap.md` § 7 "Etapa 12C.2b" and § 12C.2a's blocked
invite-session finding), not a `src/lib/env.ts` flag this document can
inventory as one. Not touched, not implemented, by this gate.

**Placeholder-uri reale care trebuie înlocuite în Premium**: exactly one page
surface — **Ask Moneiro** (`AiPage.tsx`, zero logic). Gate 26 made Documents a
real built-in feature, and Gate 28 did the same for Reports.

## 16. Non-goals pentru Premium 1.0

Explicit, per the prompt's own list, each confirmed against current reality:

- **Dark mode** — deferred past Premium 1.0 (context-confirmed decision);
  no dark-theme tokens exist in `tailwind.config.ts` today.
- **AI executing financial actions** — Ask Moneiro is read-only in Premium
  1.0 (§ 5); no mutation capability may be added to it in any Gates 5+ work
  under this contract.
- **Guaranteed financial/investment advice** — Moneiro explains its own
  deterministic calculations; it does not and must not present speculative
  or advisory financial guidance as fact (§ 1).
- **Storing receipt photos without approval** — confirmed as already true
  today (§ 5 Documents) and must remain true; any future "keep the photo"
  option would need its own explicit, separate, informed-consent decision,
  not a silent default flip.
- **App stores before Gate 41** — not attempted here; no store-listing
  artifact exists in the repo.
- **Public signup/beta before Gate 28** — confirmed still blocked per
  `docs/launch-roadmap.md` § 7 "Etapa 12C.2b" (public signup closed,
  invite-only not implemented, beta begins only after Premium 1.0) — Gate 3
  does not reopen or advance that decision.
- **Anything not on the roadmap** — no feature is proposed in this document
  that requires inventing a new backend capability without flagging it
  under § 14's `DECISION REQUIRED — GATE 17` rule.

## 17. Decizii necesare de la proprietar

**Status: all seven decisions below are `OWNER APPROVED — Gate 3a,
2026-08-13`.** Each entry keeps its original § 3 (Gate 3) question/options/
recommendation/argument as historical argumentation, followed by the
owner's exact approved contract. **Approval is a decision record only —
nothing in this document or in Gate 3a changed any code, route, or
component.** Implementation is Gate 4+'s job, gated on its own separate
authorization; see the closing note after decision 7.

### 1. Arhitectura navigației desktop
**Întrebarea**: keep evolving the current persistent sidebar, or rebuild as
top header navigation?
**Opțiuni**: (A) evolve the sidebar (Variant A, § 4) · (B) rebuild as a top
header bar (Variant B, § 4).
**Recomandare**: (A).
**Argument**: already built, tested, accessible; lower risk; better fits the
"10-year-old to 80-year-old" clarity requirement than a horizontal tab strip.
**Efect asupra etapelor următoare**: (A) means Gates 5+ do a visual/spacing
refresh of `Sidebar.tsx`; (B) means a ground-up rebuild with new tests.

**OWNER APPROVED — Gate 3a, 2026-08-13**: **Varianta A** — sidebar
persistent, evoluat din AppShell-ul existent. Contract obligatoriu pentru
Gates 5+:
- se reutilizează infrastructura actuală (`Sidebar.tsx`, `AppShell.tsx`),
  nu se reconstruiește de la zero;
- sidebar-ul rămâne accesibil, responsive și keyboard-friendly (păstrează
  skip link, `focus-visible`, landmarks — § 8, § 13);
- destinația activă rămâne clar vizibilă (accent bar + culoare, ca azi);
- Settings și Profile sunt accesibile clar (§ 8 propune un rezumat profil/
  plan lângă sign-out — rămâne propunere, nu implementare);
- o stare collapsed/expanded poate exista **numai** dacă rămâne accesibilă
  și persistă predictibil (nu se pierde la reload/navigare) — nicio decizie
  obligă introducerea ei;
- **nu** se înlocuiește cu un header orizontal desktop (Varianta B, respinsă);
- **nu se modifică încă implementarea** — acest gate rămâne docs-only.

### 2. Arhitectura navigației mobile
**Întrebarea**: keep the bottom-bar + FAB + menu-sheet hybrid, and if so,
which five destinations get the primary bar?
**Opțiuni**: (A) keep hybrid, swap AI→Settings in the primary bar (§ 9) ·
(B) keep hybrid exactly as-is (Today/Money/Add/Plans/AI) · (C) redesign
entirely (e.g. drawer-only, no bottom bar).
**Recomandare**: (A).
**Argument**: Settings is needed more often and by more users than a
read-only AI assistant that isn't even visible in production today.
**Efect**: (A)/(B) are both small, low-risk `MobileNavigation.tsx`/
`navigation.ts` edits; (C) is a full rebuild affecting every mobile user's
muscle memory.

**OWNER APPROVED — Gate 3a, 2026-08-13**: **model hibrid** — bottom
navigation + FAB pentru acțiunea financiară principală + More sheet pentru
destinațiile secundare. Structura țintă exactă pentru Gates 5+:
- **Bottom navigation (maximum 4 destinații persistente)**: 1. Today ·
  2. Money · 3. Plans · 4. Settings.
- **FAB**: Add transaction rămâne acțiunea principală; dacă FAB-ul deschide
  un action sheet, acesta poate include și celelalte acțiuni financiare deja
  aprobate (transfer, cont nou), dar tranzacția rămâne acțiunea principală,
  nu una dintre mai multe opțiuni egale.
- **More** (sheet-ul existent, `MOBILE_MENU`): Documents · Reports ·
  Moneiro AI · Help · orice altă destinație secundară aprobată în acest
  document.
- **Reguli**: maximum patru destinații persistente plus FAB (confirmă și
  formalizează recomandarea (A) de mai sus — Today/Money/Plans/Settings,
  identic cu ce propusese acest document); `Moneiro AI` nu mai ocupă slotul
  principal din bottom bar existent azi; eliminarea slotului AI din bottom
  bar **nu** înseamnă dezactivarea funcției (rămâne complet funcțională din
  More, § 5 Ask Moneiro / Moneiro AI); Settings devine accesibil direct din
  bara principală (închide și golul confirmat la § 3/§ 9 — Help rămâne însă
  în More, nu în bara principală, spre deosebire de Settings); More trebuie
  să fie accesibil printr-un control clar (butonul hamburger existent) și
  să păstreze focusul la deschidere/închidere (extensie a regulii de focus
  restoration deja existente pentru modale, § 13).
- **Nu se implementează încă modificarea** — acest gate rămâne docs-only.

### 3. Lista Simple/Advanced
**Întrebarea**: approve the § 6 matrix as the Gates 5+ implementation target?
**Opțiuni**: (A) approve as proposed · (B) approve with named changes ·
(C) reject, request a different split.
**Recomandare**: (A).
**Argument**: verified feature-by-feature against real code, not assumed
from the prompt's own suggested list; every entry has a stated reason.
**Efect**: (A) lets Gates 5+ start implementing mode-gating directly against
§ 6; (B)/(C) require a revision pass on this document before implementation
starts.

**OWNER APPROVED — Gate 3a, 2026-08-13**: **matricea din § 6 este aprobată**
ca target de implementare pentru Gates 5+, cu următoarele reguli obligatorii
reconfirmate explicit (identice cu § 2 și § 6 din acest document — nu sunt
reguli noi, sunt reconfirmate ca parte a deciziei):
- Simple Mode trebuie să rămână o aplicație complet funcțională pentru
  gestionarea banilor — minimum: Today; accounts; transactions; transfer
  simplu; budgets de bază; recurring de bază; goals; Documents; Settings
  esențiale;
- Advanced poate expune suplimentar: FX converter avansat; statements;
  reconciliation; debt contracts; filtre complexe; configurări avansate
  pentru budget/recurring; rapoarte detaliate; alte funcții marcate explicit
  Advanced în matricea § 6;
- Simple nu șterge date; Simple nu oprește reguli recurente existente;
  Simple nu schimbă formule financiare (Safe-to-Spend, dobândă, FX rămân
  identice indiferent de mod);
- Advanced nu schimbă RLS sau autorizarea;
- funcțiile ascunse în Simple își păstrează datele — trecerea în Advanced
  le afișează exact cum erau;
- Free/Pro și Simple/Advanced rămân axe independente (§ 14);
- `simple_mode` **nu** este și nu devine un mecanism de securitate/
  autorizare;
- orice neclaritate față de matricea din § 6, descoperită în Gates 5+, se
  raportează explicit proprietarului — nu se reinterpretează unilateral.

### 4. Comportamentul rutelor Advanced în Simple Mode
**Întrebarea**: approve the § 7 rule (redirect-with-message default, read-
only exception for a user's own existing-record detail pages)?
**Opțiuni**: (A) approve as proposed · (B) redirect always, no exception ·
(C) never redirect, always show full read-only Advanced content.
**Recomandare**: (A).
**Argument**: balances "Simple hides complexity" against "never lose access
to your own data" without making Simple Mode meaningless via a known URL.
**Efect**: (A) is a moderate implementation (two behaviors, one exception
rule); (B) is simpler to build but risks feeling like data loss; (C)
undermines Simple Mode's own purpose.

**OWNER APPROVED — Gate 3a, 2026-08-13**: regula principală din § 7 este
aprobată, cu detalii suplimentare obligatorii pentru Gates 5+:
- **Regula principală**: redirect către secțiunea părinte disponibilă +
  mesaj accesibil care explică faptul că funcția este disponibilă în
  Advanced Mode + acțiune clară pentru schimbarea modului (un tap/click,
  nu un drum separat prin Settings) + fără redirect loop; ruta solicitată
  inițial poate fi păstrată pentru a reveni la ea automat după schimbarea
  modului, **dacă acest lucru se poate face sigur** (fără a expune date/
  acțiuni neautorizate în tranziție) — nu este obligatoriu dacă siguranța
  nu poate fi garantată.
- **Excepția** (§ 7's read-only exception): o pagină de detaliu pentru o
  înregistrare proprie a utilizatorului poate fi afișată read-only, dar
  numai dacă **toate** condițiile de mai jos sunt îndeplinite: (a)
  ascunderea ei ar împiedica accesul utilizatorului la propriile date; (b)
  nu expune funcții neautorizate; (c) acțiunile Advanced sunt ascunse sau
  dezactivate, cu o explicație vizibilă a motivului; (d) există o cale de
  navigare înapoi sigură; (e) comportamentul este testat explicit înainte
  de a fi considerat complet.
- **Free/Pro rămâne complet separat**: o funcție Advanced nu devine automat
  Pro; o funcție Pro nu devine automat Advanced; server-side entitlement
  (`usePlanLimitGate`, `get_household_entitlements()`) rămâne singura
  autoritate pentru limite Free/Pro; mesajele "Switch to Advanced" și
  "Upgrade to Pro" trebuie să rămână vizual și textual distincte — niciodată
  confundate.

### 5. Organizarea Money
**Întrebarea**: approve adding a real Transactions tab to `/app/money` (the
confirmed missing ledger, § 3/§ 5), keeping Debts/Savings under Plans?
**Opțiuni**: (A) approve as proposed · (B) approve the Transactions tab but
also move Debts/Savings into Money · (C) defer the Transactions tab, ship
Premium 1.0 without a ledger view.
**Recomandare**: (A).
**Argument**: (A) fixes a real, confirmed functional gap (no transaction
list exists anywhere but Today's 6-row preview) with the least structural
disruption, preserving the already-correct Debts/Savings-as-Plans-products
architecture; (B) would fork account-product data across two owning
sections; (C) ships Premium 1.0 without a basic ledger, which is hard to
justify for a finance app.
**Efect**: (A) is new, additive UI work (a tab + a filterable list reusing
`TransactionList`); (B) requires re-deciding ownership of debt/savings data
display; (C) is zero work here but a known gap at launch.

**OWNER APPROVED — Gate 3a, 2026-08-13**: Money va avea un tab/subspațiu
real **Transactions** — auditul a confirmat că lista completă lipsește
astăzi. Organizarea țintă obligatorie pentru Gates 5+:
- **Accounts** — lista actuală, neschimbată ca funcție;
- **Transactions** — ledger real, filtrabil (contul confirmat lipsă, § 3/§ 5);
- **Transfers** — acțiune de transfer în contextul potrivit (nu neapărat tab
  separat — un transfer rămâne un tip de tranzacție, vizibil filtrat în
  Transactions, exact cum tratează deja modelul de date);
- **Categories** — gestionare secundară (rămâne acțiune/subpagină, nu tab
  principal, ca azi);
- acces clar către detaliile unui cont și tranzacțiile asociate lui
  (`AccountDetailPage` capătă propria listă de tranzacții per cont);
- **filtre și search** — amânate pentru etapa dedicată de implementare, nu
  se proiectează exhaustiv aici;
- **responsive**: master-detail pe desktop (listă + detaliu unul lângă
  altul, când lățimea permite), flux secvențial pe mobil (listă → tap →
  ecran de detaliu), conform § 10.
- **Debts rămâne în Plans**; **Savings rămâne în Plans** — arhitectura
  reală confirmată (§ 3, § 5) nu se schimbă;
- **statements și reconciliation** rămân accesibile din Money, dar pot fi
  marcate Advanced (§ 6);
- **converter-ul** poate fi o acțiune/subsecțiune Advanced (§ 6);
- **nu se mută încă fișiere, rute sau componente** — acest gate rămâne
  docs-only.

### 6. Organizarea Settings
**Întrebarea**: approve the § 5 Settings regrouping (Profile / Region &
language / Simple-Advanced / Plan / Privacy & security (Export + Delete
grouped) / Help link added / Legal-About section added later)?
**Opțiuni**: (A) approve as proposed · (B) approve only the regrouping,
defer adding a Help link and any new Legal/About section · (C) keep
Settings' current flat structure.
**Recomandare**: (A).
**Argument**: purely organizational for existing controls, plus closing the
confirmed "Help has no desktop entry point" gap (§ 3) with a one-line fix
(a link from Settings), which is low-risk and clearly beneficial.
**Efect**: (A)/(B) are cosmetic regrouping + a small link addition; (C)
leaves the confirmed Help-reachability gap unresolved.

**OWNER APPROVED — Gate 3a, 2026-08-13**: Settings va fi regrupat exact în
cele 7 grupuri de mai jos pentru Gates 5+:

1. **Profile** — display name; informațiile personale deja existente.
2. **Region & language** — country; tax residence; language; currency;
   timezone (deja grupate azi, formalizate aici).
3. **Simple/Advanced Mode** — selectorul de mod; o explicație clară a
   efectului (ce se schimbă, § 6); confirmarea explicită, vizibilă în UI,
   că datele nu sunt șterse la schimbarea modului.
4. **Plan & billing** — Free/Pro; limitele reale (§ 14); manage
   subscription/portal, când e disponibil (deja există, `PlanSection.tsx`).
5. **Privacy & security** — export (existent, `ExportSection.tsx`); account
   deletion (existent, `DeleteAccountSection.tsx`); orice control de
   sesiune/securitate deja existent; preferințe reale legate de
   confidențialitate — **nu se inventează controale noi fără infrastructură
   sau roadmap**.
6. **Help & support** — Help (`/app/help`, închide golul de acces desktop
   confirmat la § 3); contact/support (nu există încă — doar loc rezervat,
   nu se construiește acum); ghidare de accesibilitate deja existentă.
7. **Legal & about** — Terms, Privacy, Refund (paginile publice existente,
   linkuite, nu duplicate); app/version/about, dacă e disponibil (nu există
   azi — loc rezervat, nu se construiește acum).

**Nu se inventează setări fără infrastructură sau roadmap** — orice element
de mai sus care nu există încă în cod (contact/support, app/version/about)
rămâne exact ce este: un loc rezervat în organizare, nu o funcție nouă
aprobată implicit.

**GATE 31 IMPLEMENTED — 2026-08-25**: gruparea exactă a fost livrată. Între
timp, registrul juridic canonic a stabilit adresa verificată
`moneiro@moneiro.app`, astfel că Help & support o linkuiește din
`legalConfig`; aceasta nu inventează un al doilea canal. Terms, Privacy și
Refund sunt numai linkuri către paginile publice existente. App/version/about
rămâne neimplementat, iar nicio setare, permisiune sau afirmație juridică nouă
nu a fost adăugată.

### 7. Numele final afișat: `Ask Moneiro` versus `Moneiro AI`
**Întrebarea**: which name ships in Premium 1.0?
**Opțiuni**: (A) `Ask Moneiro` (this gate's brief's own working title) ·
(B) `Moneiro AI` (the currently shipped, real i18n string,
`navigation:ai` = "Moneiro AI", `src/i18n/locales/en/navigation.ts:10`).
**Recomandare**: (B), `Moneiro AI`.
**Argument**: it is already the real, shipped, tested string today —
changing it costs a translation/QA pass across every locale for a purely
cosmetic reason, with no functional benefit identified in this audit;
`Ask Moneiro` reads slightly more inviting/conversational, but that
subjective preference is exactly the kind of decision this document exists
to surface rather than silently resolve.
**Efect**: (A) requires a coordinated i18n string change across `en`/`ro`
(and any future locale) before or alongside Gates 5+'s Ask Moneiro build;
(B) requires no change at all — the string already exists and is already
correct.

**OWNER APPROVED — Gate 3a, 2026-08-13**: numele oficial și unic al
destinației este **`Moneiro AI`**. Reguli obligatorii pentru Gates 5+:
- **navigation label**: `Moneiro AI`;
- **page title**: `Moneiro AI`;
- **documentația de produs**: folosește exclusiv `Moneiro AI`;
- **i18n canonical term**: `Moneiro AI` (deja `navigation:ai`,
  `src/i18n/locales/en/navigation.ts:10` — neschimbat de acest gate);
- `Ask Moneiro` **nu** devine un al doilea nume al funcției — rămâne
  respins ca nume oficial;
- formulări precum "Ask Moneiro AI about your finances" **pot** fi folosite
  ca îndemn/microcopy în interiorul paginii (un verb de acțiune, nu un nume
  de destinație) — permis explicit, distinct de numele oficial de mai sus;
- **nu se redenumesc** codul, ruta (`/app/ai`) sau cheile i18n
  (`navigation:ai` etc.) în acest gate — numele era deja corect, nu e nevoie
  de nicio schimbare de cod;
- furnizorul AI **rămâne neselectat** — nu este parte din această decizie;
- Moneiro AI **rămâne read-only** în Premium 1.0 (§ 5, § 16) — nicio
  acțiune financiară executabilă prin AI;
- la Gate 3a, **implementarea rămânea blocată** până la gate-urile proprii.
  Deciziile ulterioare `OD-019`/`OD-021` au autorizat explicit varianta locală,
  fără provider: Gate 29 livrează motorul determinist, iar Gate 30 livrează
  suprafața UI read-only cu întrebări presetate. Selectarea sau folosirea unui
  provider rămâne blocată.

---

## Findings pentru handoff (consemnate, neremediate în Gate 3a)

Reconfirmate din § 3/§ 5/§ 11, consolidate aici explicit pentru Gates 5+ —
niciunul nu este rezolvat de acest gate:

- `/app/money` nu are încă lista completă Transactions (§ 3, § 5, decizia 5).
- `/app/help` nu are un punct de acces desktop clar (§ 3) — decizia 6
  adaugă un link din Settings ca remediu propus, neconstruit încă.
- `/app/reports` este placeholder (§ 3, § 15).
- `/app/ai` (Moneiro AI) era placeholder la Gate 3a; Gate 30 îl înlocuiește cu
  suprafața read-only, provider-free, bazată pe cinci întrebări presetate.
- `/app/documents` este feature-flagged, real doar când flag-ul e activ
  (§ 3, § 15).
- Today și Money nu au astăzi toate stările obligatorii distincte (lipsește
  o stare de eroare dedicată pe fiecare — § 11).

Acestea rămân scope pentru gate-urile ulterioare (Gate 4+), nu sunt
remediate în Gate 3a.

**Gate 4 este următorul gate autorizabil** pentru implementarea navigației/
AppShell/Simple-Advanced pe baza deciziilor de mai sus — necesită propria
autorizare separată, explicită. Nimic din Gate 3a nu implementează, nu
modifică AppShell-ul, rutele, sau codul de navigație.

---

## Actualizarea roadmap-ului

`docs/launch-roadmap.md` records this gate append-only under its existing
"Etapele rămase" section — see that document's own new entry for the exact
wording. No historical entry in that file was rewritten.
