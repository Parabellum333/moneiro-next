# UI design foundations

Premium 1.0 Gate 5. This document consolidates Moneiro's existing visual
language — design tokens, typography, spacing, motion, and a small set of
new shared primitives — into one documented source of truth. **It does not
redesign any page and does not rebuild AppShell.** Every value here already
existed somewhere in the codebase before this gate (documented for the
first time, not invented) unless explicitly marked "new in Gate 5" below.

## Light-only, dark mode deferred

`src/styles/tokens.css` defines exactly one `:root` color block and sets
`color-scheme: light`. There is no `prefers-color-scheme`/`[data-theme]`
override anywhere, and none was added in this gate. Dark mode and a theme
switcher are explicitly out of scope for Gate 5 and every prior gate —
deferred to a future, separately-authorized gate.

## Source of truth

Colors live in exactly one place: CSS custom properties in
`src/styles/tokens.css`, consumed by `tailwind.config.ts`'s
`theme.extend.colors` via `rgb(var(--color-x) / <alpha-value>)`. Every
component uses the resulting Tailwind utility classes (`bg-surface`,
`text-ink-muted`, …) — never a raw hex value for a semantic concept.
`src/styles/tokens.test.ts` enforces this mapping stays in sync (every CSS
custom property has a matching Tailwind reference) and that the token
values below are the live ones, not stale documentation.

Typography, spacing, radii, and shadows are **not** expressed as new named
tokens — they're the Tailwind utility classes already used consistently
across real pages (`text-2xl font-semibold tracking-tight`, `gap-6`, `p-6`,
`rounded-xl`, `shadow-card`, …), documented below as the semantic scale.
Introducing a second, parallel token system for these (e.g. a
`text-page-title` utility class nobody adopts) was considered and rejected
— it would fragment the one real system this gate is meant to consolidate.

## Semantic colors

| Token | Value | Role |
|---|---|---|
| `canvas` | `#F4F7FC` | Page background |
| `surface` | `#FFFFFF` | Card/input/modal background |
| `surface-muted` | `#F0F4FA` | Hover/subtle-fill background |
| `border` | `#E0E7F1` | Neutral dividers/outlines |
| `ink` | `#0F2242` | Primary text |
| `ink-muted` | `#475A78` | Secondary text |
| `ink-subtle` | `#60708A` | Tertiary text, placeholders, hint copy — **Gate 4c value, unchanged** |
| `primary` / `primary-hover` / `primary-soft` / `primary-contrast` | `#1E4FD6` / `#1942B8` / `#E8EEFD` / `#FFFFFF` | Primary actions, links |
| `positive` / `positive-soft` / `positive-contrast` | `#0B7970` / `#D5F5F1` / `#FFFFFF` | Income, progress, success — **darkened in Gate 5, see below** |
| `warning` / `warning-soft` / `warning-contrast` | `#996500` / `#FEF5D6` / `#2C2000` | Attention-only, never decorative — **darkened in Gate 5, see below** |
| `danger` / `danger-soft` / `danger-contrast` | `#C52A2F` / `#FDE7E7` / `#FFFFFF` | Real problems only |
| `focus` | `#1E4FD6` (= `primary`) | Focus ring — reuses `primary`, no separate token |

**No `border-strong`, no `primary-active`.** Audited and rejected as
speculative: no real usage needs a stronger neutral border (`hover:border-ink-subtle`
already covers the one "stronger than default" case), and `active:` states
already reuse `primary-hover`/`brightness-90` rather than a distinct value
— documented here, not invented as a new token.

## Contrast ratios (WCAG relative-luminance formula, real measured values)

Computed directly from the RGB triplets above — not asserted from a token
name. `text-subtle` figures reproduce Gate 4c's own numbers unchanged.

| Pair | Ratio | WCAG AA (normal text, 4.5:1) |
|---|---:|---|
| ink on canvas | 14.73:1 | ✓ |
| ink on surface | 15.82:1 | ✓ |
| ink-muted on canvas | 6.52:1 | ✓ |
| ink-muted on surface | 7.00:1 | ✓ |
| ink-subtle on canvas | 4.68:1 | ✓ |
| ink-subtle on surface | 5.02:1 | ✓ |
| ink-subtle on surface-muted | 4.55:1 | ✓ (tightest real case) |
| primary text on canvas | 6.22:1 | ✓ |
| primary text on surface | 6.68:1 | ✓ |
| primary text on primary-soft (Badge) | 5.75:1 | ✓ |
| primary-contrast on primary (Button) | 6.68:1 | ✓ |
| **positive text on surface** | **5.27:1** | ✓ (was 3.74:1 before Gate 5 — failing) |
| **positive text on positive-soft (Badge/Alert icon)** | **4.56:1** | ✓ (was 3.24:1 before Gate 5 — failing, tightest real case) |
| positive-contrast on positive (Button) | 5.27:1 | ✓ |
| **warning text on surface** | **4.98:1** | ✓ (was 3.80:1 before Gate 5 — failing) |
| **warning text on warning-soft (Badge/Alert)** | **4.57:1** | ✓ (was 3.48:1 before Gate 5 — failing, tightest real case) |
| danger text on surface | 5.61:1 | ✓ |
| danger text on danger-soft (Badge/Alert) | 4.74:1 | ✓ |
| danger-contrast on danger (Button) | 5.61:1 | ✓ |
| focus indicator vs. canvas (non-text, 3:1 required) | 6.22:1 | ✓ |
| focus indicator vs. surface (non-text, 3:1 required) | 6.68:1 | ✓ |

### Two real WCAG AA failures found and fixed in Gate 5

`--color-positive` (`#0D9488`) and `--color-warning` (`#B47600`) were
documented as "3.9:1 large" / "accessible amber", but 13 real files use
`text-positive` at `text-sm`/`text-base` with `font-medium`/`font-semibold`
(Badge, TransactionList, StatementLineItem, SavingsTab, TodayPage, …) — well
under the 18.66px-bold "large text" WCAG threshold, so the full 4.5:1
applies, and both failed it (3.74:1 / 3.80:1 on `surface`, worse on their
own `-soft` backgrounds). Both tokens were darkened (same
minimal-hue-preserving-darkening method as Gate 4c's `ink-subtle` fix) to
clear 4.5:1 on their tightest real background with margin — `#0B7970` and
`#996500`. `--color-warning-contrast` (a dark-ink-on-solid-warning pairing)
is unused by any real consumer today (no `bg-warning` solid fill exists,
only `bg-warning-soft`) and was left as-is — re-verify it first if a solid
warning fill is ever introduced.

### Non-text observation (not fixed, not blocking)

`border` (`#E0E7F1`) measures only ~1.25:1 against `surface` — below WCAG
1.4.11's 3:1 guidance for UI-component boundaries. This is a pre-existing,
long-shipping situation (Input/Select rely on shape, label, and focus-state
change rather than pure border-color contrast for identifiability — a
reading several real design systems share). No axe scan has ever flagged
it (axe's default rule set doesn't check non-text form-border contrast),
and `border` is used broadly (cards, dividers) — darkening it site-wide
without evidence of a real user-facing problem would risk the kind of
uncontrolled visual redesign this gate is explicitly scoped to avoid.
Documented here as a measured, honest observation for a future gate to
evaluate, not silently ignored.

## Typography scale

No new Tailwind `fontSize` tokens — the scale is the existing Tailwind
utility classes, used consistently:

| Concept | Classes | Used by |
|---|---|---|
| Page title | `text-2xl font-semibold tracking-tight text-ink` | `PageHeader`, MoneyPage/CategoriesPage/StatementsListPage's own `<h1>` |
| Section title | `text-lg font-semibold text-ink` | `RecurringTab`/`GoalsTab`/`SavingsTab`/`DebtsTab`'s own `<h2>` |
| Card title | `text-base font-semibold text-ink` | `CardHeader`, `EmptyState` |
| Body | `text-sm text-ink` / `text-ink-muted` | Paragraph copy |
| Body small / caption | `text-xs text-ink-muted` / `text-ink-subtle` | Hints, captions, timestamps |
| Label | `text-sm font-medium` | Form field labels, `Badge` |
| Numeric/stat emphasis | `text-2xl`–`text-3xl font-semibold tracking-tight tabular-nums` | `SafeToSpendCard`'s hero number, transaction amounts |

`fontSize.xs`/`sm`/`base` in `tailwind.config.ts` are already overridden
project-wide to a 14px floor (`xs` = 14px) — no visible text smaller than
that exists anywhere, unchanged by this gate. `lg`/`2xl`/`3xl` use
Tailwind's own defaults, also unchanged. The font family (`Inter` + system
fallbacks) is unchanged; no external font was added, no remote resource is
fetched for it. Financial figures use `tabular-nums` (already the existing
convention) so digits stay aligned; this gate did not change any number
formatting.

## Spacing, radii, shadows

Existing, real values — not new tokens:

| Concept | Value |
|---|---|
| Page inline padding | `px-4 sm:px-6 lg:px-8` (AppShell's `<main>`, unchanged) |
| Page block padding | `pt-6 lg:pt-10`, `pb-[…] lg:pb-12` (AppShell's `<main>`, unchanged) |
| Page container max-width | `max-w-6xl` (AppShell's `<main>`, unchanged) |
| Section gap | `gap-6` (the near-universal `flex flex-col gap-6` page wrapper) |
| Card padding | `p-6` (`Card`'s own `padded` default) |
| Control gap | `gap-2` / `gap-3` (button groups, icon+label pairs) |
| Control radius | `rounded-md` (14px, buttons/inputs) |
| Card radius | `rounded-xl` (18px, `Card`, `EmptyState`) |
| Modal radius | `rounded-xl` (center) / `rounded-t-2xl` (sheet) |
| Card shadow | `shadow-card` — resting surfaces |
| Elevated shadow | `shadow-pop` — dialogs, sheets, dropdowns, toasts |
| Touch target | `min-h-touch`/`min-w-touch` = 44px (unchanged, never reduced) |

## Focus contract

`:focus-visible` (global rule, `src/styles/global.css`): `outline: 2px solid
rgb(var(--color-focus))`, `outline-offset: 2px`, `4px` border-radius —
applies automatically to every focusable element site-wide. Every
interactive primitive additionally carries its own
`focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2
focus-visible:outline-focus` utility classes (belt-and-suspenders with the
global rule, matching the existing convention). Mouse/touch focus never
shows the ring (`:focus:not(:focus-visible)` suppresses it) — keyboard
focus always does. Unchanged by this gate; the new primitives
(`PageHeader`'s no interactive elements of its own; `BackLink`, `LinkButton`,
`ErrorState`'s retry/link) all use this exact same class set.

## Reduced-motion contract

One global rule (`src/styles/global.css`, unchanged) neutralizes every
`animation-duration`/`transition-duration`/`scroll-behavior` site-wide under
`prefers-reduced-motion: reduce` — `0.001ms` duration, `1` iteration. This
covers `Skeleton`'s `animate-pulse` and `LoadingState`'s `animate-spin`
automatically; neither needed its own per-component motion logic.
`e2e/accessibility.spec.ts`'s existing reduced-motion test (real Chromium,
`page.emulateMedia`) verifies this holds for a real transitioning element —
not re-verified per-component here, since jsdom cannot measure real CSS
timing (no new claim of "jsdom verifies motion" is made anywhere in this
gate's tests).

## New primitives (Gate 5)

All in `src/components/ui/`, all exported from the barrel
(`src/components/ui/index.ts`), all: small, composable, TypeScript-strict
props, no feature/domain import, no hardcoded product text (every string is
a caller-supplied prop), no nested interactive controls, RTL-safe by
structure (no left/right-specific logic beyond the existing `rtl-flip`
convention already used for `BackLink`'s arrow).

### PageHeader

Title + optional description + optional actions, in the existing
`<header><h1>…</h1>{actions}</header>` shape already hand-written across
MoneyPage/CategoriesPage/StatementsListPage/GoalDetailPage/DebtContractPage/
AccountDetailPage. `as="h1" | "h2"` picks the heading level explicitly. No
routing, no business logic, no page dependency.

```tsx
<PageHeader
  title={t('money:account.title')}
  actions={<Button onClick={openWizard}>{t('money:add.account')}</Button>}
/>
```

### BackLink

A real `<Link>` (never a `<button>`) — consolidates the three hand-written
`BackLink` functions already in `GoalDetailPage.tsx`, `DebtContractPage.tsx`,
`AccountDetailPage.tsx`. Requires a real label as `children`; the arrow icon
is `aria-hidden` and RTL-flipped.

```tsx
<BackLink to="/app/money">{t('money:detail.back')}</BackLink>
```

### LinkButton vs. ActionButton

- **`LinkButton`** — real navigation only. Renders a `<Link>` styled to
  match `Button`'s visual language (shared `buttonStyles.ts` module, so the
  two can never silently drift). `onClick` is never a substitute for a real
  `to` destination. Matches the pattern already proven at
  `src/features/public/CtaLink.tsx` (kept as-is; migrating it is Gate 6's
  job).
- **`ActionButton`** — not a new component. `Button` (`src/components/ui/Button.tsx`)
  already fully covers this contract: always renders `<button>`,
  `type="button"` by default, `disabled ?? loading` prevents a duplicate
  action mid-flight while keeping the accessible name, `aria-busy` while
  loading. Creating a second component would duplicate it — `Button` **is**
  the `ActionButton` primitive, documented here as its canonical alias.

```tsx
<LinkButton to="/auth/sign-up" variant="primary">{t('cta.signUp')}</LinkButton>
<Button variant="danger" loading={deleting} onClick={handleDelete}>{t('common:delete')}</Button>
```

### ErrorState

Consolidates the `Alert(tone="danger") + retry Button` pattern already
hand-written identically in `HouseholdGate.tsx` and `ProfileGate.tsx`.
`tone="danger"` (default, `role="alert"`) or `tone="warning"`
(`role="status"`) — reuses `Alert`'s own role logic, so this never assumes
every error is fatal. Retry (`Button`) and a link action (`LinkButton`) are
both optional and independent.

```tsx
<ErrorState
  title={t('common:household.errorTitle')}
  onRetry={handleRetry}
  retryLabel={t('common:household.retry')}
>
  {t('common:household.errorBody')}
</ErrorState>
```

### EmptyState (consolidated, not new)

Gained a `headingLevel?: 2 | 3` prop (default `3`, unchanged for every
existing consumer). See "EmptyState heading-order fix" below.

### LoadingState

Consolidates the `role="status"` + spinner + `sr-only` label pattern
already hand-written in `RouteFallback.tsx` and `HouseholdGate.tsx`'s
pending branch. `label` is a required prop — never hardcoded copy.

```tsx
<LoadingState label={t('common:loading')} />
```

### Skeleton — unchanged, already correct

Already `aria-hidden="true"` (fully decorative, zero announcements — no
"repeated announcement per child" risk since assistive tech never sees it
at all), already respects reduced-motion via the global rule. No change
needed; `src/components/ui/Skeleton.test.tsx` (new) makes this contract an
explicit, regression-tested guarantee rather than an implicit assumption.

### StatCard / SectionCard — deferred, not created

- **SectionCard**: already exists — `Card` + `CardHeader`
  (`src/components/ui/Card.tsx`) already provide title/description/action
  header + container exactly matching this concept. Documented here as
  fulfilling the role; no new component.
- **StatCard**: audited for a repeated 3+-consumer pattern (a bordered
  tile with a large number + label) and found only one clear real instance
  (`SafeToSpendCard`'s hero figure) — not the required evidence threshold.
  **Deferred, not built speculatively.** Gate 5 is complete without it; a
  future gate should build it only once a second/third real consumer
  exists to design against.

## EmptyState heading-order fix

`empty:Money`'s `heading-order` finding (Gate 4b's baseline) was real:
`EmptyState.tsx` hardcoded `<h3>`, and `MoneyPage.tsx`'s own `<h1>` has no
`<h2>` between it and the empty state. Fixed via the new `headingLevel`
prop — `MoneyPage.tsx`'s call site now passes `headingLevel={2}`; every
other consumer (RecurringTab, GoalsTab, SavingsTab, DebtsTab, CategoriesPage's
second empty state, PagePlaceholder, NotFoundPage) is unchanged, since
their existing `<h3>` default is correct where they already have their own
`<h2>` (or, for PagePlaceholder/NotFoundPage, weren't proven by any real
finding — not touched). Re-scanned after the fix: the finding no longer
reproduces. Removed from `src/test/a11yBaseline.json` — the baseline is now
7 entries, not 8. `docs/ui-quality-guardrails.md` records the same fix.

## What Gate 5 does NOT do

- **Does not migrate any page** to the new primitives. Every existing hand-written
  `BackLink`, page header, loading spinner, or error block stays exactly as
  it renders today — migrating them is Gate 6's explicit job.
- **Does not touch AppShell, navigation, or Simple/Advanced.**
- **Does not add dark mode or a theme switcher.**
- **Does not change any business logic, financial formula, or Supabase/migration/RLS config.**

## Handoff to Gate 6 — as originally written (Gate 5)

Gate 6 owns: migrating the three hand-written `BackLink`s; migrating
`RouteFallback.tsx` and `HouseholdGate.tsx`'s pending branch to
`LoadingState`; migrating `HouseholdGate.tsx`/`ProfileGate.tsx` to
`ErrorState`; migrating `CtaLink.tsx`'s call sites to `LinkButton` (or
formally retiring `CtaLink` in its favor); adopting `PageHeader` across real
pages; evaluating `StatementsListPage.tsx`/`PagePlaceholder.tsx` for the
same `EmptyState`-heading-order pattern noted but not fixed here; building
`StatCard` once a second/third real consumer exists.

**Correction**: this section originally also claimed
`GoalDetailPage.tsx` used a broken `to="\app\plans?tab=goals"` path with
backslashes. That claim was **wrong** — a re-verification during Gate 6
(direct `grep` of the real file) found `to="/app/plans?tab=goals"`, correct
forward slashes, no bug. Corrected here rather than silently left standing;
see Gate 6's own report for the full account of the error.

## Gate 6 — Lot 1 adoption (BackLink + PageHeader)

Executed a controlled first lot: 8 production files migrated, 1 commit,
0 business-logic changes. Full detail in this gate's final report; summary
below.

### BackLink — all known duplicates eliminated (8, not 3)

Gate 5's own audit only named three duplicates. Gate 6's audit found five
more with the byte-identical hand-written pattern (`<Link>` + rtl-flipped
`ArrowLeft` + the same className string) that Gate 5 missed. All eight are
now the shared primitive — `src/test/backLinkConsolidation.test.ts` proves
`BackLink` is defined exactly once in the whole `src/` tree:

- `src/features/money/AccountDetailPage.tsx` (originally known)
- `src/features/planning/components/DebtContractPage.tsx` (originally known)
- `src/features/planning/components/GoalDetailPage.tsx` (originally known)
- `src/features/fx/pages/FxConverterPage.tsx` (found in Gate 6)
- `src/features/money/CategoriesPage.tsx` (found in Gate 6)
- `src/features/reconciliation/pages/StatementImportDetailPage.tsx` (found in Gate 6)
- `src/features/reconciliation/pages/StatementImportPage.tsx` (found in Gate 6)
- `src/features/reconciliation/pages/ReconcilePage.tsx` (found in Gate 6)

### PageHeader — adopted where the shape matches exactly, deferred otherwise

Adopted in `AccountDetailPage.tsx` and `DebtContractPage.tsx` only — both
had the identical `<header><h1>…</h1><p>…</p>{actions}</header>` shape
`PageHeader` was designed against. **Primitive fixed for exact parity**:
Gate 5's `PageHeader` had spent a `gap-1` on the title/description wrapper
and no `shrink-0` on the actions wrapper — neither matched the two real
consumers' original markup exactly (0 gap between title/description;
`shrink-0` preventing two action buttons from compressing the title). Fixed
in `PageHeader.tsx` itself before migrating (zero adoption existed yet, so
zero regression risk) rather than accepting a small unintended spacing
diff.

**Real limitation discovered, not accommodated**: `FxConverterPage.tsx` and
`CategoriesPage.tsx` have a *different* real header shape —
`<header className="flex flex-col gap-1"><h1>…</h1><p>…</p></header>`, no
actions, `gap-1` applied directly (not via an inner wrapper div). Forcing
this through `PageHeader` would mean either accepting a visible spacing
diff or adding a second spacing variant to the primitive for a 4px
cosmetic difference. Left as hand-written headers, backlogged (see below)
— not migrated, not accommodated by widening `PageHeader`'s API.
`GoalDetailPage.tsx`'s header renders `Badge`s under the `h1`, not a
description paragraph or actions — genuinely different content, correctly
left un-migrated (only its `BackLink` was).

### Text-link reclassified as real navigation, left un-migrated

`ReconcilePage.tsx` has a second `<Link>` ("view import", no icon,
plain-text styled, not button-styled) alongside its migrated `BackLink`.
Real navigation (case 1 in the semantic matrix), but it fits neither
`BackLink` (no back/icon semantic) nor `LinkButton` (not styled as a
button — `LinkButton` always renders full button chrome, which would be a
real, unintended visual change here). Left as a plain `<Link>`, backlogged.

### Backlog for Gate 6b (not started, not authorized)

- **PageHeader**: `FxConverterPage.tsx`, `CategoriesPage.tsx` (needs a
  decision: accept the primitive's spacing, or give it a documented
  `tight`/no-description-gap variant), plus every other real page header
  not yet audited (MoneyPage, StatementsListPage, CategoriesPage's second
  header, etc.).
- **ErrorState**: `HouseholdGate.tsx`, `ProfileGate.tsx` (Gate 6 confirmed
  these are out of scope — bundled with AppShell per this gate's own
  instructions); `AccountDetailPage.tsx`/`DebtContractPage.tsx`'s "not
  found" `Alert` (no title, no retry — doesn't fit `ErrorState`'s contract
  without a structural change); `GoalDetailPage.tsx`'s `isError` branch
  (retry button rendered *inside* the Alert's own children, a different
  layout than `ErrorState`'s fixed alert-then-action-row structure).
- **LoadingState**: `RouteFallback.tsx`, `HouseholdGate.tsx`'s pending
  branch — both out of scope this gate (AppShell-adjacent).
- **Text navigation**: `ReconcilePage.tsx`'s "view import" link (see
  above). The remaining `ArrowLeft`-adjacent patterns were individually
  checked and are correctly **not** in this backlog: `CropOverlay.tsx`'s
  `ArrowLeft` is a keyboard-event key-name string (`e.key === 'ArrowLeft'`),
  not the icon, unrelated entirely; `ReceiptScanModal.tsx` and
  `ReceiptReviewModal.tsx` already use `<Button leadingIcon={<ArrowLeft
  .../>}>` correctly (a real wizard step-back action, no stable URL
  destination — case 4 in the semantic matrix, already done right);
  `AddFlow.tsx`'s local `BackButton` is a real `<button>` for the exact
  same reason (in-modal step-back, not a page navigation) — visually
  similar to `BackLink` by design, but migrating it to `BackLink` would be
  wrong (it would turn a stateful wizard step into a broken URL
  navigation). None of these three are duplicates of the `BackLink` bug;
  correctly left as-is.
- **Text action**: not audited this gate — deferred.
- ~~**CtaLink → LinkButton**: not started (public pages, separate scope).~~
  **Done in Gate 6b** — see "Gate 6b — CtaLink → LinkButton elimination" below.

## Relationship to Gate 4's guardrails

Every primitive above was scanned with the same axe policy Gate 4b/4c
established (`docs/ui-quality-guardrails.md`): critical/serious always
fail, moderate/minor compared against the shared baseline. Zero new
finding was introduced by any Gate 5 primitive or token change — verified
via both the jsdom suite (`src/test/a11yPrimitives.test.tsx`) and the real
Playwright scan (`e2e/accessibility.spec.ts`, unchanged surfaces, unchanged
baselined findings). The bundle-budget checker (`scripts/bundle/checkBundleBudget.mjs`)
ran against the unchanged Gate 4 baseline — see this gate's final report
for the exact before/after numbers.

## Gate 6b — CtaLink → LinkButton elimination

Gate 6-R's read-only audit found `CtaLink.tsx` (`src/features/public/`) was a
second, genuine `LinkButton` duplicate that Gate 6's own audit had not
covered (Gate 6 prioritized `BackLink`/`PageHeader` per its own scope).
Byte-identical rendered classes for both variants actually used
(`LinkButton`'s extra `disabled:*` classes are inert on an `<a>`), so the
migration was a pure, zero-behavior-change refactor.

Migrated in exactly 3 consumers, 8 call-sites:

- `src/features/public/HomePage.tsx` (4 call-sites: hero primary/secondary,
  plans section, final CTA)
- `src/features/public/PricingPage.tsx` (2 call-sites: Free/Pro plan CTAs;
  the separate `/refund` plain-text `<Link>` was left untouched — it was
  never `CtaLink`)
- `src/features/public/PublicLayout.tsx` (2 call-sites: desktop header CTA,
  mobile menu CTA — `fullWidth` and `onClick={closeMenu}` preserved exactly
  on the mobile one)

`src/features/public/CtaLink.tsx` deleted. `src/components/ui/LinkButton.tsx`
was **not** modified — its doc comment still says "migrating it to this
primitive is Gate 6's job, not this gate's," which is now stale (Gate 6b did
the migration Gate 6 deferred); left as-is per Gate 6b's explicit
do-not-modify list on that file, noted here rather than silently fixed.

Legitimate plain text-links in the same three files were confirmed
unchanged and remain unrestricted — this was never a blanket "no `<Link>`"
migration: `PricingPage.tsx`'s `/refund` link, and `PublicLayout.tsx`'s
logo link, desktop sign-in link, nav/`NavLink`s, and footer links all still
render as plain `<Link>`/`<NavLink>`, not `LinkButton`.

`src/test/backLinkConsolidation.test.ts` (Gate 6's structural test) was
extended, not duplicated, with a `CtaLink elimination (Gate 6b)` block:
proves `CtaLink.tsx` no longer exists, `CtaLink` is defined nowhere in
`src/`, `CtaLink` is referenced nowhere except `LinkButton.tsx`'s own stale
doc-comment mention, the three consumers import and render `LinkButton`,
and the surviving plain text-links in those files are untouched.

a11y baseline unchanged (7 moderate entries, 0 new). Bundle: all metrics
PASS; total app JS gzip 577.52 KiB vs. the unchanged 577.51 KiB baseline
(+0.0%, a rounding-level benign reduction from the deleted file, not a
baseline update).

## Gate 7a — Responsive App Shell (local implementation, preview only)

**Not committed, not pushed at the time this section was written** — later
committed together with 7a.1/7a.2/7a.3 in Gate 7b's single finalization
commit, after owner visual approval (2026-08-18). A local implementation
against Gate 3a §17's
seven OWNER APPROVED decisions, awaiting owner visual sign-off before Gate
7b (commit/push) is authorized. Evolves the existing `AppShell.tsx`/
`Sidebar.tsx`/`MobileNavigation.tsx` per decision 1 — no rebuild, no new
architecture.

### Desktop sidebar (decision 1)

Unchanged: `NAV_ITEMS`' fixed 7-item order (Today, Money, Plans, Documents,
Reports, Moneiro AI, Settings), active-state accent bar, no collapsed state
(none existed before Gate 7a; none was added — a collapse toggle is only
justified "if it remains accessible and predictable," and adding one
speculatively fails that bar).

**Real gap closed**: Help had no desktop entry point at all before Gate 7a
(`docs/premium-product-contract.md` §3/§17 handoff finding). Added as a
second, smaller footer link in `Sidebar.tsx` (above sign-out), using the
already-exported `HELP_ITEM` from `navigation.ts` — deliberately **not**
added to `NAV_ITEMS` itself (would have changed the fixed 7-item order/count
Gate 3a §8 locked), and deliberately not built by editing `SettingsPage.tsx`
(Gate 7a's scope forbids any Settings-internals redesign; the contract's own
"link from Settings" remedy proposal is Settings' own future gate, not this
one's — the Sidebar footer is squarely "AppShell and its subcomponents").

### Mobile bottom bar + More sheet (decision 2)

`MOBILE_SECONDARY` changed from `[plans, ai?]` to `[plans, settings]` —
Settings is never build-flag-gated, so the bar is now unconditionally
exactly Today, Money, Plans, Settings (plus the FAB), never a fifth slot.
`MOBILE_MENU` changed from `[documents?, reports?, settings, help]` to
`[documents?, reports?, ai?, help]` — Settings moved out (now in the primary
bar, not duplicated), Moneiro AI moved in (still flag-gated; the current flag
is `showAiPlaceholderPage`, off in real production since `AiPage.tsx` is still
a placeholder). Reports became unconditional in Gate 28. FAB, its
handler, and the underlying `AddFlow` are untouched — same modal, same
transaction-primary/transfer/account options it already had.

### Distinct desktop/mobile landmark names (§7)

`Sidebar.tsx`'s `<nav>` and `MobileNavigation.tsx`'s `<nav>` both carried the
identical `navigation:primary` accessible name before Gate 7a. Added a new
`navigation:primaryMobile` key (en: "Primary navigation (mobile)", ro:
"Navigare principală (mobil)") for `MobileNavigation` only — `Sidebar` keeps
`navigation:primary` unchanged. This was independently required by Gate 7a
§7 ("label-uri distincte pentru navigația desktop/mobile") and, as a side
effect, eliminated the `shell:AppShell`/`landmark-unique` jsdom-only
baseline entry for real (see `docs/ui-quality-guardrails.md`) — axe's
uniqueness check is role+name, and distinct names satisfy it even when
jsdom fails to hide one nav via CSS.

### Route-change focus (§8)

New, local `useRouteChangeFocus` hook in `AppShell.tsx` (not exported —
scoped to this file only): on every pathname change (search/hash excluded,
so a `?tab=` switch on e.g. PlansPage never steals focus), moves focus to
`<main>`, skipping the very first render. `<main>` gained `tabIndex={-1}`
(focusable programmatically, never a Tab stop) and
`focus:outline-none focus-visible:outline-*` (no visible ring for
programmatic/mouse-driven focus, a real ring for real keyboard users — same
`focus-visible` convention used everywhere else in the app). This also
makes the existing skip link's `href="#main-content"` jump reliably move
real DOM focus, not just scroll position, which `tabIndex`'s absence left
ambiguous before. Proven with a real click-driven navigation test (not a
mock) in `src/components/layout/AppShell.test.tsx` — `MemoryRouter`
(declarative), not `createMemoryRouter`/`RouterProvider` (Data Router),
since Data Router navigation throws in this jsdom/Node-undici environment
(the same documented limitation as
`src/components/routing/RouteErrorBoundary.test.tsx`).

### HouseholdGate heading semantics (§10)

See `docs/ui-quality-guardrails.md`'s Gate 7a section for the full a11y
before/after — summary: added a real sr-only `<h1>` to `HouseholdGate.tsx`'s
pending branch (fixes `page-has-heading-one` for real, verified in
Chromium); evaluated but did **not** migrate that branch to `LoadingState`
(a real, unaudited-away spinner-color mismatch, `text-primary` vs.
`LoadingState`'s fixed `text-ink-subtle`).

### What Gate 7a does NOT do

- Does not touch `RouteFallback.tsx` or `ProfileGate.tsx` — no
  LoadingState-migration opportunity for either survived the parity audit
  (`RouteFallback.tsx`: `min-h-[40vh]` container sizing has no `LoadingState`
  override; `ProfileGate.tsx`'s pending state is unreachable from
  `/dev/app-shell`'s own render tree, so it was outside this gate's provable
  scope).
- Does not activate Simple Mode, does not filter navigation by
  `simple_mode`, does not touch entitlements or Free/Pro route behavior.
- Does not redesign Today/Money/Plans/Settings' own internal content.
- Does not add a tablet-specific breakpoint — `tablet-shell-768.png`
  documents the real, unchanged current behavior (mobile pattern below
  `lg`), per Gate 3a §4's own confirmed-not-fixed note.
- Adds zero new dependency, zero new dev route, zero commit, zero push.

## Gate 7a.1 — Visual preview corrections (local, preview only)

**Not committed, not pushed at the time this section was written** — later
committed together with 7a/7a.2/7a.3 in Gate 7b's single finalization
commit. Corrects four real visual/methodology
problems the Gate 7a screenshots demonstrated, without touching any
approved Gate 3a decision.

### Finding A — mobile active state was invisible/undemonstrated

Root cause: `MobileNavigation`'s active indicator was color-only
(`text-primary` vs `text-ink-muted`) — real, but too subtle to read in a
screenshot, and Gate 7a's own screenshots simulated it via post-render DOM
mutation (explicitly disallowed going forward). Fixed two ways:

- **Real visual indicator**: a soft pill (`bg-primary-soft`, rounded)
  behind the active icon, in addition to the existing primary-color
  icon/label — a real shape/contrast cue, not color-only.
- **Real, deterministic active-state mechanism**: a nested `<MemoryRouter>`
  is not supported by react-router (confirmed from source — any
  `<Router>`-family component throws if mounted inside another Router
  context), so a second router couldn't isolate the preview harness's own
  location. Built `src/components/layout/NavItemLink.tsx` — a drop-in for
  `<NavLink>` that additionally honors an `ActivePathOverrideContext`
  (default `null`, meaning "use real matching, byte-identical to
  `<NavLink>`" — confirmed unused in every production call site).
  `Sidebar`/`MobileNavigation`'s primary destination lists now use
  `NavItemLink` instead of `NavLink`. The `/dev/app-shell` harness supplies
  the override from its own real `?context=` query param — a genuine
  router mechanism, not DOM manipulation.

### Finding B — persistent giant blue outline on `<main>`

Root cause: Chromium's `:focus-visible` heuristic treats a programmatic
`.focus()` call on a non-interactive element (main is `tabIndex={-1}`,
never a real Tab stop) as visible-worthy — the opposite of the assumption
Gate 7a made. Fixed: `<main>` now uses only `focus:outline-none` (no
`focus-visible:outline` at all) — it needs no visible ring of its own,
since it's never part of the tab order; the skip link keeps its own
independent, clear focus treatment (background + shadow, not
outline-based); every real interactive control keeps its own
`focus-visible:outline` unchanged. Route-change focus management itself
(§8 of Gate 7a) is unchanged — only the visual ring was removed.

### Finding C — preview had no representative content

`/dev/app-shell` previously showed only `HouseholdGate`'s pending spinner
forever (no real household in this unauthenticated, backend-free harness).
Built `src/features/dev/AppShellPreviewHarness.tsx` (dev-only, gated
identically to every other `src/features/dev/*Harness.tsx`):

- Seeds the household query's cache directly (`queryClient.setQueryData`)
  before `AppShell`'s `HouseholdGate` ever queries — zero Supabase/backend
  contact, resolves immediately.
- Renders static, synthetic fixture content (`PageHeader` + a real `<h2>`
  + three `Card`s, one with a long list) — explicitly labeled as fixture
  content, no financial figures, no username, no redesign of real
  Today/Money/Settings pages.
- `src/app/routes.tsx`'s existing `/dev/app-shell` registration now points
  at this harness plus its own index-child `AppShellPreviewOutlet` (reads
  the same `?context=` param to pick which fixture to show) — still
  exactly one route; no new dev route was added.
- **A real regression this fix introduced and then fixed**: the fixture's
  `CardHeader`s render `<h3>` directly after `PageHeader`'s `<h1>`,
  skipping `<h2>` — the exact `heading-order` pattern already flagged
  elsewhere in the app (Gate 5's `empty:Money` fix, Onboarding's own
  baselined finding). Caught by the real Playwright a11y run, not
  shipped — fixed by adding a real `<h2>Preview sections</h2>` before the
  cards. Zero new baseline entries; the a11y baseline stays at 4 moderate
  (Onboarding only), unchanged from Gate 7a's own end state.

### Finding — Documents feature-flag proof

No behavior change to `receiptScanEnabled` itself. Two screenshots prove
both real states (`mobile-more-disabled-390.png` /
`mobile-more-enabled-390.png`, captured from two separate local dev-server
processes — one with `VITE_RECEIPT_SCAN_ENABLED` unset, one with it set to
`true` — never toggled at runtime). Added
`src/features/documents/DocumentsPage.test.tsx` — direct-route behavior
(`PagePlaceholder` vs. the real receipts list) for both states, which had
no dedicated test file before.

### New screenshots (`%TEMP%\moneiro-gate7-preview-v2\`)

`desktop-today-1440.png`, `desktop-money-1440.png`, `mobile-today-390.png`,
`mobile-settings-390.png`, `mobile-more-disabled-390.png`,
`mobile-more-enabled-390.png`, `tablet-today-768.png`,
`mobile-scroll-bottom-390.png` — all captured via real navigation
(`?context=` query param, real clicks on the header menu button, real
scroll-into-view), zero post-render DOM manipulation.

### What Gate 7a.1 does NOT do

- Does not change any Gate 3a §17 decision, any nav order/composition, any
  feature-flag default.
- Does not touch `LinkButton.tsx`/`buttonStyles`/`tokens.css`/AppShell's
  own route-change-focus logic (only the visual ring).
- Adds zero new dependency, zero new dev route (the harness's own module
  split into two named exports of one file, both dynamically imported
  under the same existing `/dev/app-shell` path), zero commit, zero push.

## Gate 7a.2 — mobile header scroll fix + NavItemLink production-safety audit (local, preview only)

**Not committed, not pushed at the time this section was written** — later
committed together with 7a/7a.1/7a.3 in Gate 7b's single finalization
commit.

### Root cause (confirmed by direct reproduction in real Chromium, mobile viewport)

`AppShell`'s route-change focus called plain `main.focus()`. Reproduced
directly (`document.querySelector('main').focus()` from a clean
`scrollY=0` state): the browser's own default scroll-into-view behavior
scrolled the page down by **exactly the mobile header's height (56px)**,
pushing the non-sticky header — and the More sheet trigger inside it —
fully off-screen above the viewport. This is the browser's own focus-scroll
heuristic, not a route-change-specific bug: it fires from any `.focus()`
call on this element, confirmed independent of *when* it's called.

A second, compounding factor was found and documented (not separately
fixed — see below): React 18 StrictMode's dev-only double-invocation of
effects (mount → cleanup → mount again, synchronously) defeats the
`isFirstRender` ref guard, since the ref survives across that simulated
remount — the first pass flips it to `false` and skips; the second pass
sees `false` and calls focus() anyway. This is why `document.activeElement`
was already `<main>` at `scrollY=56` on a fresh dev-server load, before any
real navigation ever occurred. Confirmed dev-only (StrictMode's
double-invoke is stripped from production React builds) via direct
comparison, but `preventScroll` neutralizes its only user-visible symptom
regardless of which path triggers it.

### Fix

`ref.current?.focus({ preventScroll: true })`, not plain `focus()`.
Verified directly: from `scrollY=0`, `main.focus({preventScroll:true})`
leaves `scrollY` at `0` while `document.activeElement` still becomes
`<main>` — screen-reader/keyboard focus is fully preserved, the scroll
side-effect is gone. No `scrollTo` calls added, no arbitrary timeout, no
sticky-header workaround — the browser-native option solves the root cause
directly.

### Tests added

- **jsdom/unit** (`AppShell.test.tsx`): focus is called with exactly
  `{ preventScroll: true }` on a real route change (spy on `main.focus`,
  asserted call args); focus is *not* re-triggered by a re-render that
  doesn't change pathname (e.g. opening the header menu sheet); `main`
  carries no persistent `focus-visible:outline` class; real interactive
  controls (sidebar links) keep their own `focus-visible:outline`
  unaffected.
- **Real Chromium** (`e2e/accessibility.spec.ts`'s existing AppShell
  desktop/mobile/More specs, re-run on `desktop-1440`, `phone-390`, and
  `tablet-768` — zero new finding, baseline unchanged at 4).
- New v3 screenshots (below) directly demonstrate `window.scrollY === 0`,
  the header fully in-viewport, and the More trigger reachable immediately
  after a real route change starting from the top — no manual scroll
  repositioning before capture.

### Harness restructured for real E2E route-change testing

`/dev/app-shell`'s context source moved from a `?context=` query param to
a real, optional path segment: `/dev/app-shell/:context?`. Still exactly
one route prefix (no new dev route). This was necessary because a
`?context=` change never touches `location.pathname`, so it could never
exercise `useRouteChangeFocus` (which is keyed on `pathname` only) — the
scroll bug could not have been reproduced via real navigation without this
change. The fixture content gained a small, clearly dev-only "context
switcher" (`<Link>`s, `data-testid="preview-switch-{context}"`) so both
manual exploration and Playwright can trigger a genuine client-side
pathname change while `AppShell` stays mounted — the same shape as a real
in-app navigation.

### NavItemLink production-safety audit (§5 — all 7 points demonstrated automatically)

1. **Without `ActivePathOverrideProvider`, `NavItemLink` matches
   byte-identically to `<NavLink>`** — already covered by
   `NavItemLink.test.tsx`'s "real matching" suite (exact match, nested
   prefix match, non-match, false-prefix-share).
2. **`/app/today?context=/app/settings` keeps Today active, not
   Settings** — new explicit test, confirmed: `NavItemLink` never reads
   `location.search`, only `location.pathname` and the override context.
3. **`NavItemLink.tsx` itself never reads any query parameter** — static
   assertion (`useSearchParams|location\.search` absent from its source).
4. **`ActivePathOverrideProvider` is imported/rendered only by the
   dev-only harness** — static, whole-`src/` scan for real
   import/JSX-usage (not a comment mention — the first version of this
   check false-positived on `routes.tsx`'s own explanatory comment,
   tightened to a real-usage regex).
5. **The real production build contains zero harness code** — verified
   two ways: `devRoutesIsolation.test.ts` (module-load-time gating) and a
   direct `grep` over a real `npm run build` output (`dist/`) for
   harness-unique strings (`dev-preview-household-fixture`, `Fixture card
   A`, `AppShellPreviewHarness`) — zero matches.
6. **`devRoutesIsolation.test.ts` stays green** — updated for the new
   `/dev/app-shell/:context?` path string, still passing.
7. **No query-parameter active-state spoofing in the real app** — same
   test as point 2; `Sidebar.tsx`/`MobileNavigation.tsx` statically
   confirmed to never read `ActivePathOverride*`/`useSearchParams`
   themselves (only `NavItemLink` does, and only via context, never URL).

**Conclusion: `NavItemLink`/`ActivePathOverrideProvider` were kept** — all
seven safety conditions were demonstrable without additional complexity,
so removing them per this gate's own fallback instruction was not
warranted.

### New screenshots (`%TEMP%\moneiro-gate7-preview-v3\`)

`mobile-today-top-390.png`, `mobile-settings-top-390.png`,
`tablet-today-top-768.png` (each captured via a real click on the
harness's own context-switcher, immediately after — no manual scroll
repositioning), `mobile-more-enabled-390.png`,
`mobile-more-disabled-390.png` (opened directly, no manual scroll),
`mobile-scroll-bottom-390.png` (explicit scroll-to-end, the one capture
this gate's own instructions allow to scroll), `desktop-today-1440.png`
(regression control — sidebar/active state unchanged from Gate 7a.1).

Measured directly for the first three (via `page.evaluate`, not
inference):

| Capture | `window.scrollY` | header `top`/`bottom` | `document.activeElement` | pathname |
|---|---|---|---|---|
| `mobile-today-top-390` | `0` | `0` / `56` | `MAIN#main-content` | `/dev/app-shell/today` |
| `mobile-settings-top-390` | `0` | `0` / `56` | `MAIN#main-content` | `/dev/app-shell/settings` |
| `tablet-today-top-768` | `0` | `0` / `56` | `MAIN#main-content` | `/dev/app-shell/today` |

### What Gate 7a.2 does NOT do

- Does not remove or disable route-change focus — `main` still genuinely
  receives focus on every real navigation (confirmed by both the unit spy
  and the real-Chromium `activeElement` measurement above).
- Does not make the header `sticky`/`fixed` to mask the symptom — the
  header's own positioning is completely unchanged; the fix is entirely in
  how focus is requested.
- Does not fix React StrictMode's dev-only double-invoke defeating the
  `isFirstRender` ref guard directly — documented as a real, understood,
  dev-only mechanism whose only user-visible symptom (the scroll) is fully
  neutralized by `preventScroll`; fixing the guard itself would require a
  different one-shot-effect primitive, out of this fix's minimal scope.
- Does not change desktop behavior at all — desktop has no non-sticky
  header for this exact bug to affect, and `desktop-today-1440.png`
  confirms zero regression.
- Adds zero new dependency, zero new dev route (still `/dev/app-shell`
  prefix), zero commit, zero push.

## Gate 7a.3 — persistent desktop sidebar footer (local, preview only)

**Not committed, not pushed at the time this section was written** — later
committed together with 7a/7a.1/7a.2 in Gate 7b's single finalization
commit, after owner visual approval (2026-08-18).

### Root cause (confirmed by direct reproduction in real Chromium)

`AppShell`'s outer container is a plain `flex` row (`Sidebar` + the
content column) with no height constraint of its own. `<aside>` had no
height rule either, so it stretched to match `<main>`'s full content
height via `align-items: stretch` (the flex default). On a long fixture
page (1440px document height) at a 900px viewport, this measured exactly:
`<aside>` height `1440` (not `900`), Help at `top: 1340`/`bottom: 1384`,
Logout at `top: 1384`/`bottom: 1428` — both fully below the viewport, at
`scrollY: 0`. The sidebar height was following the document, not the
viewport, exactly as suspected.

### Fix

`<aside>` gained `lg:sticky lg:top-0 lg:h-screen lg:h-dvh` (only at the
`lg:` breakpoint, matching its existing `hidden ... lg:flex` pattern —
zero change below that breakpoint). `h-screen` first, `h-dvh` after it: an
unsupported-unit declaration is dropped by the CSS cascade, not applied,
so this is a real fallback, not a guess — `h-dvh` wins in any browser that
understands it, `h-screen`'s `100vh` remains the effective value
otherwise. The sidebar's own internal structure was already `flex
flex-col` with `nav` as `flex-1 overflow-y-auto` (from Gate 7a) — that
existing shape is exactly right for a sticky sidebar; only the footer
`<div>` gained an explicit `shrink-0` (belt-and-suspenders — it had no
`flex-grow`/`flex-shrink` before, so this doesn't change layout, only
documents the intent).

Verified directly (before/after, real Chromium, 1440×900): `<aside>`
height `1440 → 900`; Help `top: 1340 → 800`; Logout `top: 1384 → 844`
(both now within the 900px viewport). After scrolling `window` by 400px,
`<aside>`'s own bounding box is unchanged (still `top: 0`, still height
`900`) while `<main>`'s top moved to `-400` — confirming the sidebar is
genuinely pinned to the viewport, not merely re-measured coincidentally,
and main content still scrolls normally.

### Short-viewport behavior (1024×600)

Same fix, verified directly: Help/Logout both land within the 600px
viewport (`top: 500`/`544`, well under 600) with zero clipping — the
existing `nav`'s own `overflow-y-auto` means if `NAV_ITEMS` ever grew tall
enough to not fit, only the middle nav region would scroll internally
while the footer (`shrink-0`) stays pinned at the sidebar's own bottom —
Help/Logout never become unreachable. Confirmed via keyboard: Tab from the
first sidebar link reaches the Help link within the sidebar's own tab
order.

### Tests added

- **`Sidebar.test.tsx`**: structural proof the sticky/height classes
  (`lg:sticky`, `lg:top-0`, `lg:h-screen`, `lg:h-dvh`) are present; `nav`
  keeps `flex-1 overflow-y-auto`; the footer keeps `shrink-0`. (jsdom has
  no real layout engine, so real bounding-box/scroll behavior is proven in
  Playwright, not here.)
- **New `e2e/sidebar-persistence.spec.ts`** (real Chromium, using the
  existing `/dev/app-shell/:context` harness's genuinely-long fixture
  content):
  - `desktop-1440`: Help/Logout `toBeInViewport()` at `scrollY=0`;
    `<aside>`'s bounding box top/height match the viewport exactly.
  - `desktop-1440`, after `window.scrollTo`: sidebar's bounding box
    unchanged; Help/Logout still `toBeInViewport()`; `<main>`'s top moved
    (proof the fix doesn't lock body scroll); active route (`aria-current`)
    still correct.
  - `desktop-1440`, forced to `1024×600`: Help/Logout still in viewport;
    real keyboard Tab-traversal reaches the Help link; zero horizontal
    overflow.
  - `phone-390`/`tablet-768`: `<aside>` confirmed `toBeHidden()` (excluded
    from the accessibility tree, unchanged), the mobile header/bottom bar
    unaffected, zero horizontal overflow.

### New screenshots (`%TEMP%\moneiro-gate7-preview-v4\`)

`desktop-long-top-1440.png`, `desktop-long-scrolled-1440.png`,
`desktop-short-height-1024x600.png`, `mobile-today-control-390.png`
(regression control — pixel-identical in structure to Gate 7a.2's own
mobile capture).

Measured directly for the first three:

| Capture | viewport | `scrollY` | `<aside>` rect | Help rect | Logout rect |
|---|---|---|---|---|---|
| `desktop-long-top-1440` | 1440×900 | `0` | `top:0, h:900` | `top:800, bottom:844` | `top:844, bottom:888` |
| `desktop-long-scrolled-1440` | 1440×900 | `400` | `top:0, h:900` (unchanged) | `top:800, bottom:844` (unchanged) | `top:844, bottom:888` (unchanged) |
| `desktop-short-height-1024x600` | 1024×600 | `0` | `top:0, h:600` | `top:500, bottom:544` | `top:544, bottom:588` |

### What Gate 7a.3 does NOT do

- Does not change the sidebar's visual design, item order, or copy — only
  its own positioning/height rules.
- Does not touch `MobileNavigation.tsx` or any mobile/tablet behavior —
  the new classes are all `lg:`-prefixed, matching the sidebar's existing
  `hidden ... lg:flex` pattern exactly; confirmed via
  `toBeHidden()`/zero-overflow Playwright assertions on `phone-390`/
  `tablet-768`.
- Does not introduce a second, permanent scrollbar — the sidebar's own
  `nav` region only scrolls if its content genuinely exceeds the
  available space (unchanged `overflow-y-auto`, not newly added).
- Does not lock `body`/document scroll — `<main>` is confirmed to still
  scroll normally (its own bounding box moves with `window.scrollTo`).
- Adds zero new dependency, zero new dev route, zero commit, zero push.

## Gate 7b — Finalization — **OWNER VISUAL APPROVED — 2026-08-18**

The Gate 7 visual preview (v4 captures, plus v3's mobile active-state/More/
scroll/tablet captures) was reviewed and approved by the owner. Gate 7b
made no further visual or runtime design changes — its own diff is limited
to finalizing this documentation, running the full validation suite again,
and committing the accumulated Gate 7a → 7a.3 work as a single commit
(`feat(ui): rebuild responsive application shell`). See
[`docs/launch-roadmap.md`](./launch-roadmap.md) § "Gate 7b" for the full
consolidated contract (desktop/mobile shell, focus/scroll, feature flags,
NavItemLink isolation, a11y before/after) and this repository's own commit
history / CI run results for the authoritative record of what shipped —
not duplicated here to avoid this file drifting out of sync with `git log`.

## Gate 31 — exact Settings and Help experience (2026-08-25)

Settings now uses one shared `SettingsExperience` structure with exactly seven
ordered, labelled sections: Profile; Region & language; Simple/Advanced Mode;
Plan & billing; Privacy & security; Help & support; Legal & about. Each group
has one `h2`, an icon marked decorative, a concise description and its existing
cards. Nested cards use `h3`, so the page has one `h1`, exactly seven `h2`
headings and no skipped level. Existing controls were moved, not duplicated;
no setting or account permission was added.

Profile and region share one explicit Save profile and region action. Mode
retains the peer radio-group control and permanent no-data-loss reassurance.
Session, export and deletion sit under Privacy & security. Help & support links
the real in-app Help route and canonical verified email; Legal & about links
the existing Terms, Privacy and Refund pages and retains the existing Install
App option. There is no app/version placeholder or invented preference.

A failed profile read now keeps the Settings page header, renders a generic
danger alert and supplies a real Retry action. Raw failure text is absent.
Loading remains reserved for genuinely pending/no-data states. Help adds two
plain cards for support safety and factual accessibility guidance.

Deterministic captures reviewed outside the repository cover RO 320,
pseudo-RTL 390, EN 768, the 1024 profile-error state and Help at 1440. They show
no clipping or horizontal overflow, RTL alignment is preserved and controls
remain touch-safe. The initial targeted browser run identified the missing
`h1` in the error fixture; the shared header was restored and the affected
tests passed without retry/flaky classification. The temporary capture spec
was deleted before staging.
