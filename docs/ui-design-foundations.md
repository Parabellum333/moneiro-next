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
