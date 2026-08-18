# UI quality guardrails (accessibility + bundle size)

Premium 1.0 Gate 4b/4c. This document describes the automated accessibility
and bundle-size guardrails added to this repository — **guardrails, not a
launch or a redesign**. Nothing here changes AppShell, navigation,
Simple/Advanced, or any production UI; the app remains in maintenance mode
with invite-only signup, exactly as recorded elsewhere in
`docs/launch-roadmap.md`.

## Scope

Two independent guardrail systems, both local-first and CI-enforced:

1. **Accessibility (a11y)** — axe-core scans across two environments (jsdom
   via Vitest, real Chromium via Playwright), checked against a shared,
   versioned baseline.
2. **Bundle size** — a Vite-manifest-based checker that classifies the real
   import graph and enforces gzip-size thresholds, absolute and
   percent-vs-baseline.

## Running locally

| Command | What it does |
|---|---|
| `npm run test:a11y` | The 16 jsdom/Vitest a11y tests (`src/test/a11y*.test.tsx` + the baseline coverage check) |
| `npm run test:e2e:a11y` | The real-Chromium Playwright a11y scan (`e2e/accessibility.spec.ts`) — builds + previews automatically |
| `npm run bundle:check` | Checks an **already-built** `dist/` against the bundle budget |
| `npm run test:bundle-budget` | `npm run build` then `npm run bundle:check`, for local convenience |
| `npm run test:scripts` | Includes the bundle checker's own unit tests (`scripts/bundle/checkBundleBudget.test.ts`), synthetic fixtures only |
| `npm run verify:ui-guardrails` | All of the above, in sequence — the full local guardrail suite |

None of these need Supabase, real auth, or network access (the Playwright
scan's synthetic build uses the same placeholder Supabase env every other
e2e spec in this repo already uses).

## Environments: jsdom vs. real Chromium

jsdom (used by Vitest) has no real layout engine and no Canvas API. Two axe
rules are disabled **only** in the jsdom runner (`src/test/a11y.ts`,
`JSDOM_DISABLED_RULES`), verified empirically, not assumed from
documentation:

- **`color-contrast`** — throws inside axe-core itself
  (`TypeError: Cannot read properties of null (reading 'canvas')`) because
  jsdom does not implement `HTMLCanvasElement.prototype.getContext` (axe
  uses a canvas internally to detect icon-ligature fonts before measuring
  contrast).
- **`target-size`** — does not throw, but "passes" vacuously: jsdom's
  `getBoundingClientRect()` always returns a zero-size rect (no real layout
  engine), so the rule has no real geometry to check against WCAG 2.5.8's
  24×24 CSS px minimum. A jsdom "pass" here is a false negative, not a
  verified touch target.

Both are covered instead by `@axe-core/playwright` (`e2e/accessibility.spec.ts`),
which runs against real Chromium layout — **no rule is ever disabled there**.
axe does not prove full screen-reader usability, text quality, or real
reflow at 200% zoom either way; these scans are a floor, not a complete
accessibility audit.

## Policy: critical / serious / moderate / minor

Enforced identically by both runners (`src/test/a11y.ts` and
`e2e/accessibility.spec.ts`'s own `checkA11y`):

- **critical / serious** → the calling test always fails. No baseline entry
  can suppress these, ever — a NEW critical/serious finding always fails,
  and the two disabled jsdom rules above are the only rule-level exception
  that exists anywhere in either runner.
- **moderate / minor** → compared against the shared baseline
  (`src/test/a11yBaseline.json`). A finding not in the baseline, or
  exceeding the baseline's `maxCount`, or whose impact changed, **fails**.
  A finding at or under its baseline entry is reported as a visible
  `console.warn`, never silently swallowed.

## Baseline schema (`src/test/a11yBaseline.json`)

Every entry is a specific, targeted record — never a wildcard, never a
blanket rule-ID-only allowlist:

```json
{
  "environment": "jsdom | chromium",
  "surface": "the exact surface string passed to expectNoA11yViolations/checkA11y",
  "viewport": "a Playwright project name (e.g. desktop-1440), or null if viewport-independent",
  "rule": "the exact axe rule id",
  "target": "the axe-reported target selector this finding was observed on (documentation only)",
  "impact": "moderate | minor",
  "maxCount": "the largest node count this entry covers",
  "reason": "why this is real (or a test-environment artifact) — with evidence",
  "owner": "who/what owns the follow-up",
  "removeByGate": "the gate that must re-evaluate this entry"
}
```

`baselineFor()` in both runners matches on `environment` + `surface` +
`rule` (+ `viewport`, when the entry specifies one) — never on `rule` alone,
so one real bug can never accidentally suppress the same rule everywhere
else in the app.

`src/test/a11yBaselineCoverage.test.ts` is a **static**, no-browser check
that runs alongside the jsdom suite: it fails if any baseline entry's
`surface` string is no longer referenced by any real test (a "stale" entry
— the underlying finding was likely fixed or the surface renamed/removed),
and it prints a full totals-by-impact/by-environment summary. The baseline
never hides a finding from the log — a passing test still prints every
baselined warning it hit.

### Known moderate findings (current baseline, 4 entries)

| Surface | Rule | Real bug or test artifact | Owner |
|---|---|---|---|
| `pw:Onboarding-step1/2/3` (Chromium) | `region` | **Real** — `OnboardingPage.tsx`'s logo bar sits outside any landmark | `OnboardingPage.tsx` — Gate 5+ UI overhaul |
| `pw:Onboarding-step3-final` (Chromium) | `heading-order` | **Real** — the step's summary card title is a hardcoded `<h3>` after the step's own `<h1>` | `OnboardingPage.tsx` — Gate 5+ UI overhaul |

All four are `removeByGate: "Gate 26"` — Gate 26 re-evaluates this whole
policy and either fixes each finding in production UI or re-justifies
keeping it baselined. **None of these are fixed in Gate 4b/4c** — fixing a
moderate finding is production UI work, explicitly out of scope for a
guardrail-adding gate.

**Three entries fixed in Gate 7a (Responsive App Shell), removed from the
baseline — real semantic fixes, not disabled rules or raised thresholds:**

- **`shell:AppShell` (jsdom) / `landmark-unique` — fixed.** `Sidebar.tsx`'s
  `<nav>` and `MobileNavigation.tsx`'s `<nav>` used the identical
  `navigation:primary` accessible name; jsdom doesn't evaluate `@media`, so
  a full-`AppShell` jsdom scan saw both simultaneously with the same
  role+name, tripping `landmark-unique`. Gate 7a §7's own requirement
  ("label-uri distincte pentru navigația desktop/mobile") already called
  for distinct names regardless of this finding — `MobileNavigation.tsx`
  now uses its own `navigation:primaryMobile` key. Distinct accessible
  names make the two landmarks unique by axe's own rule even when jsdom
  fails to hide one of them via CSS, so the jsdom-only artifact is gone as
  a side effect of a real, independently-motivated fix — re-scanned after
  the change: the finding no longer reproduces.
- **`pw:AppShell-desktop` / `pw:AppShell-mobile-closed` (Chromium) /
  `page-has-heading-one` — fixed.** `HouseholdGate.tsx`'s pending branch
  (`isPending`/`isLoading`) previously rendered only a spinner with a
  sr-only label, no heading — while `<Outlet/>` (and any page `<h1>` it
  would render) hadn't mounted yet. Added a `<h1 className="sr-only">` to
  that branch, reusing the existing `common:loading` copy (no invented
  string, no document-title infrastructure needed since this generic label
  applies regardless of destination). Mutually exclusive with every real
  page heading (the branch returns before `children` ever renders), so
  there is never a heading-order collision. Verified with a real Playwright
  run against both `desktop-1440` and `phone-390`: zero baselined-warning
  output where the finding previously printed every run.

**Considered, not fixed — `HouseholdGate.tsx`'s pending state was NOT
migrated to the shared `LoadingState` primitive in Gate 7a**, despite the
apparent overlap: `LoadingState`'s spinner is a fixed `text-ink-subtle`,
while this gate's own spinner is `text-primary` — a real, unaudited-away
visual difference, and Gate 7a's scope doesn't permit modifying
`LoadingState.tsx` to add a color override just to make this one migration
exact (`RouteFallback.tsx`'s own spinner already matches `LoadingState`'s
color with no such gap and also wasn't migrated, since its `min-h-[40vh]`
container sizing has no equivalent override on the primitive either).

**`empty:Money`/`heading-order` — fixed in Gate 5, removed from the
baseline.** `EmptyState.tsx` gained a `headingLevel?: 2 | 3` prop (default
`3`, unchanged for every other consumer); `MoneyPage.tsx`'s call site
(the one with a proven finding) now passes `headingLevel={2}`, since its
`EmptyState` directly follows the page's own `<h1>` with no `<h2>` between
them. Re-scanned after the fix: the finding no longer reproduces — removed
from `src/test/a11yBaseline.json` as a genuinely-fixed entry, not silently
dropped. `StatementsListPage.tsx` and `PagePlaceholder.tsx` have the same
structural pattern (h1 directly followed by their own `EmptyState`) but
were **not** touched in Gate 5 — no baseline entry proved them, and fixing
un-proven surfaces is outside a guardrails gate's scope; noted here for a
future gate to verify and fix if real.

## Dev-only test routes and their isolation from production

`/dev/app-shell` and `/dev/onboarding` (plus `src/features/dev/OnboardingHarness.tsx`)
let the Playwright a11y scan reach the real `AppShell` and `OnboardingPage`
components in a real browser, without real Supabase auth. They reuse this
repository's own pre-existing convention — every route under `src/app/routes.tsx`'s
dev-only block (12+ harnesses, unchanged by this gate) is gated by:

```ts
if (import.meta.env.DEV || import.meta.env.VITE_E2E === 'true') { ... }
```

`VITE_E2E=true` is set only by `playwright.config.ts`'s own `webServer` env
— a real `vite build` (`import.meta.env.DEV === false`, no `VITE_E2E`)
strips this entire block via dead-code elimination. This is proven two ways:

1. **Automated**: `src/app/devRoutesIsolation.test.ts` re-imports
   `src/app/routes.tsx` fresh (`vi.resetModules()` + `vi.stubEnv`) under
   three conditions — `DEV=false`/no `VITE_E2E` (every `/dev/*` route,
   including the two new ones, is absent), `VITE_E2E=true`, and `DEV=true`
   (both present in the latter two).
2. **Direct build inspection**: a real, clean `npm run build` (no
   `VITE_E2E`) was grepped for `/dev/app-shell`, `/dev/onboarding`,
   `OnboardingHarness`, and any `'/dev/` string at all — zero matches in
   every emitted `dist/assets/*.js` file.

No new flag was introduced (`VITE_ENABLE_A11Y_HARNESS` or similar was
considered and rejected — the existing, already-audited convention already
does exactly this, more narrowly extending it would only add a second
mechanism to keep in sync). The harness never contacts a remote service and
never uses real credentials or real data.

## FAB exclusion zone (Premium 1.0 — Gate 9a.1)

The desktop Add FAB (`AppShell.tsx`) is `fixed bottom-8 end-8` and 56px wide,
so it occupies the viewport strip `[100vw - 88px, 100vw - 32px]` on every
`/app/*` page from `lg` up. Until Gate 9a.1 `main` padded only 32px on the
right there, which put real controls physically underneath it.

A geometric audit — four surfaces (Today, Today with long content, Money
accounts, Money transactions) x three viewports (1024x600, 1366x768,
1440x900) x two scroll positions — found **24 FAB/control intersections**,
including transaction Archive buttons and Today's own shortcut links.

**The fix is central and lives in the shell**, never per page or per row:
`--fab-gutter: 6.5rem` (32px offset + 56px width + 16px breathing room) is
declared in `src/styles/global.css` and reserved by `main` as
`lg:pe-[var(--fab-gutter)]`. The FAB did not move, is not scroll-reactive, and
nothing is hidden. Below `lg` the FAB does not render at all — the bottom bar's
centre button is the Add action there — so nothing is reserved on phones or
tablets.

**Guardrail**: `e2e/fab-collision.spec.ts` (helper: `e2e/fabCollision.ts`)
measures the FAB's real rect against every visible interactive element's real
rect, excluding the FAB itself and anything inside an open dialog, at each of
the three viewports and at both the top and the end of every surface. It fails
on any overlap, and separately asserts that it measured a non-zero number of
controls so it can never pass vacuously. A layout change that reintroduces the
collision fails there even if no other test covers that page.

Current status: **0 intersections**.

## Bundle-size methodology

### The manifest, not filename guessing

`vite.config.ts` sets `build.manifest: true`, emitting
`dist/.vite/manifest.json` — the real Rollup import graph (entry, every
static `imports` edge, every `dynamicImports` edge, associated CSS) for
every module. `scripts/bundle/bundleGraph.mjs` (pure, unit-tested) classifies
this graph:

- **Initial static closure** — entry + everything reachable via `imports`
  only (recursively). This app's entry has zero static imports of its own,
  so its static closure is just the one entry chunk.
- **Direct dynamic imports** — the entry's own `dynamicImports` (level 1).
  Reported individually (55 chunks today — mostly small per-page/per-locale
  chunks) and as a category total; the **largest single one** is checked
  against its own threshold, so an early-loading heavy chunk can't hide
  inside a generic "lazy" bucket.
- **Remaining/deeper dynamic** — everything reachable (via either `imports`
  or `dynamicImports`) from the direct-dynamic set, excluding anything
  already counted in the static closure or the direct-dynamic set itself. A
  chunk shared between two lazy pages is counted once.
- **OCR/Tesseract branch** — every manifest entry whose `src` is under
  `src/features/receipts/ocr/`, plus its own `dynamicImports` (not its
  static `imports`, which are shared UI chunks already counted in the app
  total) — isolates OCR's marginal weight, not the shared UI it also uses.
- **Total app JS** — the union of all three JS categories above, deduped by
  output file.
- **Total CSS** — the union of every `css` array reachable from the same
  key sets.

**Workers and the service worker are structurally excluded, not
filtered by name.** `receiptImage.worker.ts` and `statementParser.worker.ts`
are loaded via `new Worker(new URL(...))` — a runtime string, not a static
or dynamic `import()` — so Vite's manifest has no edge to them at all
(confirmed against a real build: they never appear as manifest keys, and no
other key ever references them). `sw.js`/`workbox-*.js` are generated by
`vite-plugin-pwa` as a **separate post-build step**, never part of Rollup's
own manifest. Both are therefore automatically absent from every
manifest-graph traversal — no exclusion list to maintain.

### Thresholds (owner-approved, "Faza H")

All gzip, computed via `node:zlib`'s `gzipSync(buf, { level: 9 })` —
deterministic, no external tool. Internal unit: bytes. Display unit: KiB
(1024), not decimal KB.

| Metric | Warning | Fail |
|---|---:|---:|
| Initial static closure JS gzip | 280 KiB | 320 KiB |
| Largest single app JS chunk gzip | 300 KiB | 350 KiB |
| Total app JS gzip (absolute) | 650 KiB | 750 KiB |
| Total app JS gzip (vs. baseline) | +15% | +30% |
| Total CSS gzip | 10 KiB | 14 KiB |
| OCR/Tesseract branch gzip | 75 KiB | 90 KiB |
| Largest direct dynamic import gzip | 180 KiB | 210 KiB |
| PWA precache | report-only, no threshold yet | — |

**Hybrid rule for total app JS**: FAIL if over the absolute fail ceiling OR
over +30% vs. baseline; WARNING if over the absolute warning ceiling OR over
+15%; PASS otherwise — either condition at a level is enough to trigger it.
A reduction is always informational, never a failure, on every metric.

### The baseline (`scripts/bundle/bundle-budget-baseline.json`)

Measured from a clean `npm run build` at this gate's own HEAD (Gate 4c's
token fix + Gate 4b's own changes) — **not** copied from Gate 4a's
pre-manifest estimates. Reconciled against Gate 4a's numbers explicitly:
the underlying raw byte counts are nearly identical (well under 1% apart —
ordinary code drift since Gate 4a, not a methodology gap). The apparent
numeric difference is a **unit artifact**: Gate 4a reported decimal KB
(÷1000); this baseline reports binary KiB (÷1024).

| Metric | Gate 4a (decimal KB) | Gate 4b (binary KiB) | Raw bytes |
|---|---:|---:|---:|
| Entry / initial static closure | ~252.04 KB | 246.14 KiB | 252,046 |
| Largest direct dynamic import | ~162.95 KB | 159.13 KiB | 162,945 |
| Total app JS | ~591.39 KB | 577.51 KiB | 591,366 |
| Total CSS | ~6.39 KB | 6.25 KiB | 6,396 |
| OCR/Tesseract branch | ~21.90 KB | 21.38 KiB | 21,898 |
| PWA precache (plugin's own count) | ~1,914.36 KiB (87 entries) | see below | — |

**PWA precache** is independently recomputed by `checkBundleBudget.mjs`
(mirroring `vite.config.ts`'s own `globPatterns` plus the icons/manifest the
plugin auto-adds, explicitly excluding `sw.js`/`workbox-*.js` — a service
worker never precaches itself). This independent count matches the
plugin's own file count exactly (87), and its byte total (≈1941 KiB) is
close (~1.4%) but not yet reconciled to the byte — reported informationally,
with no threshold, until it is (per the approved policy).

### Updating the baseline

Never automatic, never done by the checker itself (`checkBundleBudget.mjs`
only reads `bundle-budget-baseline.json`, it never writes to it). To update:
run `npm run test:bundle-budget` locally, take the printed real numbers,
edit `scripts/bundle/bundle-budget-baseline.json`'s `baseline` block by
hand, and commit that edit in its **own reviewed commit** with a subject
that says why (e.g. a genuine feature addition that legitimately grows the
bundle) — never silently folded into an unrelated change. Raising a
threshold (the `thresholds` block) needs the same: its own justified
commit, never a silent adjustment to make a failing build pass.

### Regression procedure

If `npm run bundle:check` (locally or in CI) reports FAIL:

1. Read which metric and which specific file(s) — the report always names
   the largest offending chunk, never just a bare pass/fail.
2. Diagnose via the real dependency graph (`dist/.vite/manifest.json`, or a
   bundle visualizer) — find what pulled the new weight in.
3. Fix the root cause (code-split further, remove a dependency, defer a
   dynamic import) rather than raising the threshold.
4. If the growth is genuinely justified, update the baseline in its own
   commit, per the section above.

## CI integration

Zero new workflow. `.github/workflows/ci.yml`'s existing job gained exactly
one step, "Bundle budget check", placed immediately after the existing
"Build" step — it checks that same build's `dist/`, never triggering a
second build. `npm run bundle:check`'s own unit tests
(`scripts/bundle/checkBundleBudget.test.ts`, synthetic fixtures only) are
already covered by the pre-existing "Structural CI/workflow tests" step
(`npm run test:scripts`, glob `scripts/**/*.test.ts`) — no new step needed
for those. The jsdom a11y tests (`src/test/a11y*.test.tsx`,
`src/test/a11yBaselineCoverage.test.ts`, `src/app/devRoutesIsolation.test.ts`)
all live under `src/`, so they're already part of the existing "Unit and
component tests" step (`npm test`) — no new step needed there either. The
Playwright a11y scan (`e2e/accessibility.spec.ts`) is a normal spec under
`e2e/`, already picked up by `.github/workflows/e2e.yml`'s existing "Main
e2e suite" step (`npx playwright test`) — its own project guard
(`skipUnlessProject`) keeps it to `desktop-1440`/`phone-390` without
widening any other spec's project matrix.

## Status

Production remains in maintenance mode with invite-only signup (see
`docs/launch-roadmap.md` § "Etapa 12C.2b") — unaffected by this gate. These
are guardrails against future regressions, not a launch readiness signal by
themselves, and not a redesign of any UI these findings point at.
