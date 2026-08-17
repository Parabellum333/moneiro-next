import { useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { Button, Card, CardHeader, PageHeader } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { AppShell } from '@/components/layout/AppShell'
import { ActivePathOverrideProvider } from '@/components/layout/NavItemLink'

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

function PreviewContent({ context }: { context: PreviewContext }) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`${CONTEXT_LABEL[context]} (dev preview)`}
        description="Static fixture content — proves shell spacing only, not real page design."
      />
      {/* Gate 7a.2 — plain <Link>s (not NavItemLink: these aren't real
          NAV_ITEMS destinations, just this harness's own way to trigger a
          real client-side pathname change between fixture contexts, so
          AppShell's route-change focus/scroll behavior is exercised for
          real — both for manual exploration and for Playwright). */}
      <nav aria-label="Dev preview context switcher" className="flex gap-2">
        {CONTEXTS.map((c) => (
          <Link
            key={c}
            to={`/dev/app-shell/${c}`}
            data-testid={`preview-switch-${c}`}
            className={
              c === context
                ? 'rounded-md bg-primary-soft px-3 py-1.5 text-sm font-medium text-primary'
                : 'rounded-md px-3 py-1.5 text-sm font-medium text-ink-muted hover:bg-surface-muted'
            }
          >
            {CONTEXT_LABEL[c]}
          </Link>
        ))}
      </nav>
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

/** Reads the real path param (`/dev/app-shell/:context?`) — a genuine route segment, not a query string. */
function useResolvedContext(): PreviewContext {
  const { context } = useParams<{ context?: string }>()
  return isPreviewContext(context) ? context : 'today'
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
  const context = useResolvedContext()
  return <PreviewContent context={context} />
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
  const context = useResolvedContext()
  useSeedHouseholdFixture()

  return (
    <ActivePathOverrideProvider value={`/app/${context}`}>
      <AppShell />
    </ActivePathOverrideProvider>
  )
}
