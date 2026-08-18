import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button, Card, CardHeader, PageHeader } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { AppShell } from '@/components/layout/AppShell'
import { ActivePathOverrideProvider } from '@/components/layout/NavItemLink'
import { GoalsTodayView } from '@/features/planning/components/GoalsTodayCard'
import { TodayDashboard } from '@/features/today/TodayDashboard'
import { TodayFirstRun } from '@/features/today/TodayPage'
import {
  FIXTURE_DEPOSIT,
  FIXTURE_GOAL_PRIMARY,
  FIXTURE_GOAL_PROGRESS,
  isTodayScenario,
  TODAY_SCENARIOS,
  TODAY_SCENARIO_LABEL,
  todayFixtureFor,
} from './todayFixtures'
import type { TodayScenario } from './todayFixtures'
import { MoneyView } from '@/features/money/MoneyView'
import type { MoneyTab } from '@/features/money/moneyContract'
import { PlanLimitDialog } from '@/features/billing/components/PlanLimitDialog'
import { AccountDetailView } from '@/features/money/AccountDetailPage'
import { draftFromAccount } from '@/features/finance/components/accountDraft'
import { TransactionFormModal } from '@/features/finance/components/TransactionFormModal'
import {
  isMoneyScenario,
  MONEY_SCENARIOS,
  MONEY_SCENARIO_LABEL,
  moneyFixtureFor,
  RON_TRANSACTIONS,
} from './moneyFixtures'
import type { MoneyScenario } from './moneyFixtures'

/**
 * Gate 7a.1 — dev-only fixture content for the `/dev/app-shell` harness.
 * Not shipped in production (routed only under `import.meta.env.DEV ||
 * VITE_E2E`, same as every other `src/features/dev/*Harness.tsx`). Purely
 * static/synthetic: no financial figures, no username, no Supabase query or
 * mutation — exists only to prove AppShell's own spacing/overlap/scroll
 * behavior (max-width, page padding, distance from sidebar, room above the
 * bottom bar, whether the FAB covers content), never to preview real
 * Today/Money page content or design (redesigning those pages is explicitly
 * out of this gate's scope).
 */
const PREVIEW_ROWS = Array.from({ length: 14 }, (_, i) => `Fixture row ${i + 1} of 14`)

const CONTEXTS = ['today', 'money', 'settings'] as const
type PreviewContext = (typeof CONTEXTS)[number]

function isPreviewContext(value: string | undefined): value is PreviewContext {
  return (CONTEXTS as readonly string[]).includes(value ?? '')
}

const CONTEXT_LABEL: Record<PreviewContext, string> = {
  today: 'Today',
  money: 'Money',
  settings: 'Settings',
}

/**
 * Gate 7a.2 — plain <Link>s (not NavItemLink: these aren't real NAV_ITEMS
 * destinations, just this harness's own way to trigger a real client-side
 * pathname change between fixture contexts, so AppShell's route-change
 * focus/scroll behavior is exercised for real — both for manual exploration
 * and for Playwright).
 *
 * Gate 8a extends the same switcher with the Today dashboard scenarios, so
 * moving between them is a genuine URL change inside the real AppShell — no
 * new route, no query param, no DOM manipulation.
 */
function PreviewSwitcher({ current }: { current: string }) {
  const entries: { slug: string; label: string }[] = [
    ...CONTEXTS.map((c) => ({ slug: c, label: CONTEXT_LABEL[c] })),
    ...TODAY_SCENARIOS.map((s) => ({ slug: s, label: TODAY_SCENARIO_LABEL[s] })),
    ...MONEY_SCENARIOS.map((s) => ({ slug: s, label: MONEY_SCENARIO_LABEL[s] })),
  ]
  return (
    <nav aria-label="Dev preview context switcher" className="flex flex-wrap gap-2">
      {entries.map((entry) => (
        <Link
          key={entry.slug}
          to={`/dev/app-shell/${entry.slug}`}
          data-testid={`preview-switch-${entry.slug}`}
          className={
            entry.slug === current
              ? 'rounded-md bg-primary-soft px-3 py-1.5 text-sm font-medium text-primary'
              : 'rounded-md px-3 py-1.5 text-sm font-medium text-ink-muted hover:bg-surface-muted'
          }
        >
          {entry.label}
        </Link>
      ))}
    </nav>
  )
}

/**
 * Gate 8a — the real `TodayDashboard` (and the real first-run branch of
 * `TodayPage`), rendered from static fixtures with no backend at all. The
 * Safe-to-Spend figures come from the real `computeSafeToSpend()` applied to
 * those fixtures (see `todayFixtures.ts`), so this preview can never show a
 * number production would not produce.
 *
 * Gate 8a.1 — in CLEAN CAPTURE MODE (`?capture=clean`) the switcher is not
 * rendered at all, so the previewed page starts immediately under the real
 * header, exactly where it does in the product. Owner-review captures are
 * taken in this mode: the switcher is this harness's own control surface, and
 * on a 390px viewport it consumed enough height to move the real fold. The
 * scenario itself still comes from the real pathname — the flag only
 * suppresses harness chrome, it never selects or alters content, and nothing
 * outside this harness reads it.
 */
function TodayPreview({ scenario, clean }: { scenario: TodayScenario; clean: boolean }) {
  const { i18n } = useTranslation()
  const { goalsFixture, ...props } = todayFixtureFor(scenario, i18n.language)

  return (
    <div className="flex flex-col gap-6" data-preview-mode={clean ? 'clean' : 'default'}>
      {!clean && <PreviewSwitcher current={scenario} />}
      {scenario === 'today-first-run' ? (
        <TodayFirstRun greeting="" />
      ) : (
        <TodayDashboard
          {...props}
          goals={
            goalsFixture === 'hidden' ? null : (
              <GoalsTodayView
                primary={goalsFixture === 'populated' ? FIXTURE_GOAL_PRIMARY : null}
                progress={goalsFixture === 'populated' ? FIXTURE_GOAL_PROGRESS : null}
                deposit={goalsFixture === 'populated' ? FIXTURE_DEPOSIT : null}
                showEmpty
              />
            )
          }
        />
      )}
    </div>
  )
}

/**
 * Gate 9a — the real `MoneyView` (its real tabs, its real accounts list and
 * master-detail, the real `TransactionList`, the real search/filter bar and
 * the real `TransactionFormModal`), rendered from static fixtures with no
 * backend at all.
 *
 * Tab and account selection are held in local state here rather than the URL:
 * this preview is mounted under `/dev/app-shell/:context?`, whose own path
 * segment already carries the scenario. The production page keeps them in the
 * URL (`MoneyPage`), which is where deep-linking is tested for real.
 *
 * `capture=clean` suppresses only this harness's own switcher — never any
 * page content, and never by DOM manipulation.
 */
function MoneyPreview({ scenario, clean }: { scenario: MoneyScenario; clean: boolean }) {
  const { i18n } = useTranslation()
  const fixture = moneyFixtureFor(scenario)
  const [tab, setTab] = useState<MoneyTab>(fixture.tab)
  const [selected, setSelected] = useState<string | null>(fixture.selectedAccountId)

  const activeAccounts = fixture.accounts.data.filter((a) => !a.is_archived)

  // Gate 9a.1, Finding B — the account-detail scenario renders the REAL view
  // behind `/app/money/:accountId` (`AccountDetailView`, which
  // `AccountDetailPage` itself returns), never a lookalike rebuilt here. Only
  // the container's hooks are replaced by fixture values.
  if (scenario === 'money-account-detail') {
    const account = fixture.accounts.data.find((a) => a.id === fixture.selectedAccountId) ?? null
    return (
      <div
        className="flex flex-col gap-6"
        data-preview-mode={clean ? 'clean' : 'default'}
        data-route-under-test="/app/money/:accountId"
      >
        {!clean && <PreviewSwitcher current={scenario} />}
        <AccountDetailView
          account={account}
          debt={null}
          savings={null}
          draft={account ? draftFromAccount(account, null, null) : null}
          language={i18n.language}
          isLoading={false}
          editOpen={false}
          onEdit={() => undefined}
          onCloseEdit={() => undefined}
          onArchive={() => undefined}
          onNavigate={() => undefined}
        />
      </div>
    )
  }

  return (
    <div
      className="flex flex-col gap-6"
      data-preview-mode={clean ? 'clean' : 'default'}
      data-route-under-test="/app/money"
    >
      {!clean && <PreviewSwitcher current={scenario} />}
      <MoneyView
        activeTab={tab}
        onTabChange={setTab}
        selectedAccountId={selected}
        onSelectAccount={setSelected}
        accounts={fixture.accounts}
        transactions={fixture.transactions}
        categories={fixture.categories}
        language={i18n.language}
        defaultCurrency="RON"
        initialSearch={fixture.initialSearch}
      />

      {/* The create/edit scenarios open the SAME shared form the product uses
          — never a lookalike. Edit is seeded with a fixture transaction. */}
      {fixture.openForm !== 'none' && (
        <TransactionFormModal
          open
          onClose={() => undefined}
          accounts={activeAccounts}
          categories={fixture.categories}
          txn={fixture.openForm === 'edit' ? RON_TRANSACTIONS[0] : null}
        />
      )}

      {/* The real Free-plan limit dialog, with static props — the entitlement
          hook itself is never called here, so no query is issued. */}
      {fixture.showLimitDialog && (
        <PlanLimitDialog
          open
          onClose={() => undefined}
          feature="accounts"
          limitType="active_count"
          limit={3}
          current={3}
          role="owner"
          manageHref="/app/money"
        />
      )}
    </div>
  )
}

function PreviewContent({ context, clean }: { context: PreviewContext; clean: boolean }) {
  return (
    <div className="flex flex-col gap-6" data-preview-mode={clean ? 'clean' : 'default'}>
      <PageHeader
        title={`${CONTEXT_LABEL[context]} (dev preview)`}
        description="Static fixture content — proves shell spacing only, not real page design."
      />
      {!clean && <PreviewSwitcher current={context} />}
      {/* Real <h2>, not skipped: PageHeader's <h1> is directly followed by
          CardHeader's own <h3> below — without this, that would be the same
          heading-order gap already flagged and fixed elsewhere in the app
          (Gate 5's empty:Money fix, Onboarding's own baselined finding). */}
      <h2 className="text-lg font-semibold text-ink">Preview sections</h2>
      <Card>
        <CardHeader title="Fixture card A" description="A representative card-sized block." />
        <p className="text-sm text-ink-muted">Synthetic content, no real data.</p>
      </Card>
      <Card>
        <CardHeader title="Fixture card B" description="A second representative card-sized block." />
        <Button variant="secondary" disabled>
          Demo action (inert)
        </Button>
      </Card>
      <Card>
        <CardHeader title="Fixture list (scroll proof)" description="Enough rows to require scrolling." />
        <ul className="flex flex-col gap-2">
          {PREVIEW_ROWS.map((row) => (
            <li key={row} className="rounded-md border border-border px-3 py-2 text-sm text-ink-muted">
              {row}
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm font-medium text-ink" data-testid="preview-scroll-end">
          End of fixture content — if you can read this above the bottom bar/FAB, nothing is covering it.
        </p>
      </Card>
    </div>
  )
}

/**
 * Reads the real path param (`/dev/app-shell/:context?`) — a genuine route
 * segment, not a query string. Gate 8a widened the accepted set with the
 * Today dashboard scenarios; anything unrecognized still falls back to the
 * plain `today` shell fixture, exactly as before.
 */
type ResolvedPreview =
  | { kind: 'shell'; context: PreviewContext }
  | { kind: 'today'; scenario: TodayScenario }
  | { kind: 'money'; scenario: MoneyScenario }

function useResolvedPreview(): ResolvedPreview {
  const { context } = useParams<{ context?: string }>()
  if (isTodayScenario(context)) return { kind: 'today', scenario: context }
  if (isMoneyScenario(context)) return { kind: 'money', scenario: context }
  return { kind: 'shell', context: isPreviewContext(context) ? context : 'today' }
}

/** Which real nav destination this preview should mark active. Every Today
 *  scenario maps to the single real Today path — never to its own slug. */
function activePathFor(preview: ResolvedPreview): string {
  if (preview.kind === 'today') return '/app/today'
  if (preview.kind === 'money') return '/app/money'
  return `/app/${preview.context}`
}

/**
 * Gate 8a.1 — CLEAN CAPTURE MODE, opted into with `?capture=clean`.
 *
 * Read HERE and nowhere else: no production component, route, provider or
 * shell reads `capture`, and this whole module is stripped from a real build
 * (`import.meta.env.DEV || VITE_E2E`, see `src/app/routes.tsx` and
 * `devRoutesIsolation.test.ts`). It suppresses this harness's own scenario
 * switcher so an owner-review capture shows the product's real fold, and it
 * does nothing else — the scenario still comes from the real pathname, the
 * content is byte-identical in both modes, and nothing is hidden by DOM
 * manipulation or injected CSS after render.
 *
 * The default (no flag) mode keeps the switcher, so manual exploration and
 * the click-through Playwright checks are unaffected.
 */
function useCleanCaptureMode(): boolean {
  const [searchParams] = useSearchParams()
  return searchParams.get('capture') === 'clean'
}

/**
 * Seeds the household query's cache directly, synchronously, before
 * `<AppShell/>` (and its internal `HouseholdGate`) ever calls `useHousehold`
 * — this harness is unauthenticated (mounted outside `ProtectedRoute`), so
 * `useAuth().user` is `null` and the real query key is `['household',
 * undefined]`. Seeding it here means `HouseholdGate` resolves immediately
 * with fixture data instead of hanging on a real (placeholder-URL) network
 * round-trip — zero Supabase contact, zero backend contact.
 */
function useSeedHouseholdFixture(): void {
  const queryClient = useQueryClient()
  const { user } = useAuth()
  queryClient.setQueryData(['household', user?.id], 'dev-preview-household-fixture')
}

/**
 * `<Outlet/>` target for the `/dev/app-shell/:context?` route (registered
 * as this route's own index child in `routes.tsx`) — renders the fixture
 * content for whichever context the real path segment requests.
 */
export function AppShellPreviewOutlet() {
  const preview = useResolvedPreview()
  const clean = useCleanCaptureMode()
  if (preview.kind === 'today') return <TodayPreview scenario={preview.scenario} clean={clean} />
  if (preview.kind === 'money') return <MoneyPreview scenario={preview.scenario} clean={clean} />
  return <PreviewContent context={preview.context} clean={clean} />
}

/**
 * The `/dev/app-shell/:context?` route's own top-level element — wraps the
 * real `AppShell` in `ActivePathOverrideProvider` so `Sidebar`/
 * `MobileNavigation` mark the requested context's nav item genuinely
 * active (via `NavItemLink`, not DOM manipulation): a second, nested
 * Router isn't supported by react-router, so this context is the real,
 * deterministic mechanism available for driving active-state here,
 * sourced entirely from this route's own real path segment — clicking
 * the context-switcher links above performs a genuine client-side
 * pathname change while `AppShell` stays mounted, the same shape as a
 * real in-app navigation, exercising `useRouteChangeFocus` for real.
 */
export function AppShellPreviewHarness() {
  const preview = useResolvedPreview()
  useSeedHouseholdFixture()

  return (
    <ActivePathOverrideProvider value={activePathFor(preview)}>
      <AppShell />
    </ActivePathOverrideProvider>
  )
}
