import { lazy, Suspense, type ComponentType, type ReactElement } from 'react'
import { createBrowserRouter, Navigate, Outlet } from 'react-router-dom'
import type { RouteObject } from 'react-router-dom'
import { AppShell } from '@/components/layout/AppShell'
import { FullScreenLoader } from '@/components/routing/FullScreenLoader'
import { RouteErrorBoundary } from '@/components/routing/RouteErrorBoundary'
import { showPlaceholderPages } from '@/lib/env'

/**
 * Etapa 7B.1 — Reports and AI are still `PagePlaceholder` stubs. Direct
 * navigation to their route must not render that placeholder in a real
 * production build (only their nav entries were hidden, but a route left
 * reachable would still show a "feature" that isn't real). Exported and
 * pure so the branch is directly unit-testable without env mocking; no
 * flash, since this is a synchronous element choice, not a post-render
 * effect, and no loop, since the target ('/app/today') never redirects
 * further.
 */
export function placeholderRouteElement(
  real: ReactElement,
  isPlaceholderVisible: boolean,
): ReactElement {
  return isPlaceholderVisible ? real : <Navigate to="/app/today" replace />
}

// Etapa 5A.1b — auth + onboarding routes lack AppShell's Suspense boundary, so
// wrap them: a lazy i18n namespace (auth/onboarding) suspends until it loads,
// showing the loader instead of a flash of raw keys.
const nsGate = (el: ReactElement): ReactElement => (
  <Suspense fallback={<FullScreenLoader />}>{el}</Suspense>
)
import {
  OnboardingGuard,
  ProtectedRoute,
  PublicOnlyRoute,
} from '@/components/routing/guards'
import { TodayPage } from '@/features/today/TodayPage'
import { NotFoundPage } from '@/features/common/NotFoundPage'
import { HomeRoute } from '@/features/public/HomePage'

// Heavy feature routes are split into their own chunks and loaded on demand,
// keeping the initial bundle small. A named export is adapted to lazy()'s
// default-export contract. The shared <Suspense> boundary lives in AppShell.
// `TodayPage` stays a static import: it is the redirect target of the index
// route, so it loads on essentially every session regardless — lazy-loading
// it would only add a round-trip, never reduce real time-to-interactive.
const named = <T extends Record<string, unknown>, K extends keyof T>(
  loader: () => Promise<T>,
  name: K,
) => lazy(() => loader().then((m) => ({ default: m[name] as ComponentType })))

const MoneyPage = named(() => import('@/features/money/MoneyPage'), 'MoneyPage')
const AccountDetailPage = named(
  () => import('@/features/money/AccountDetailPage'),
  'AccountDetailPage',
)
const SettingsPage = named(
  () => import('@/features/settings/SettingsPage'),
  'SettingsPage',
)
const HelpPage = named(() => import('@/features/help/HelpPage'), 'HelpPage')
const FxConverterPage = named(
  () => import('@/features/fx/pages/FxConverterPage'),
  'FxConverterPage',
)
const CategoriesPage = named(
  () => import('@/features/money/CategoriesPage'),
  'CategoriesPage',
)
const StatementsListPage = named(
  () => import('@/features/reconciliation/pages/StatementsListPage'),
  'StatementsListPage',
)
const StatementImportPage = named(
  () => import('@/features/reconciliation/pages/StatementImportPage'),
  'StatementImportPage',
)
const StatementImportDetailPage = named(
  () => import('@/features/reconciliation/pages/StatementImportDetailPage'),
  'StatementImportDetailPage',
)
const ReconcilePage = named(
  () => import('@/features/reconciliation/pages/ReconcilePage'),
  'ReconcilePage',
)
const PlansPage = named(() => import('@/features/plans/PlansPage'), 'PlansPage')
const DebtContractPage = named(
  () => import('@/features/planning/components/DebtContractPage'),
  'DebtContractPage',
)
const GoalDetailPage = named(
  () => import('@/features/planning/components/GoalDetailPage'),
  'GoalDetailPage',
)
const DocumentsPage = named(
  () => import('@/features/documents/DocumentsPage'),
  'DocumentsPage',
)
const ReportsPage = named(
  () => import('@/features/reports/ReportsPage'),
  'ReportsPage',
)
const AiPage = named(() => import('@/features/ai/AiPage'), 'AiPage')

// Etapa 8B — public (unauthenticated) marketing/legal pages. Lazy, same as
// every other feature route above — never bundled into the app's initial
// chunk just because they happen to be reachable pre-auth.
const PricingPage = named(() => import('@/features/public/PricingPage'), 'PricingPage')
const SecurityPage = named(() => import('@/features/public/SecurityPage'), 'SecurityPage')
const ContactPage = named(() => import('@/features/public/ContactPage'), 'ContactPage')
const PrivacyPage = named(() => import('@/features/public/PrivacyPage'), 'PrivacyPage')
const TermsPage = named(() => import('@/features/public/TermsPage'), 'TermsPage')
const RefundPage = named(() => import('@/features/public/RefundPage'), 'RefundPage')
import { SignInPage } from '@/features/auth/pages/SignInPage'
import { SignUpPage } from '@/features/auth/pages/SignUpPage'
import { VerifyEmailPage } from '@/features/auth/pages/VerifyEmailPage'
import { ForgotPasswordPage } from '@/features/auth/pages/ForgotPasswordPage'
import { ResetPasswordPage } from '@/features/auth/pages/ResetPasswordPage'
import { OnboardingPage } from '@/features/onboarding/OnboardingPage'

const appChildren: RouteObject[] = [
  { index: true, element: <Navigate to="today" replace /> },
  { path: 'today', element: <TodayPage /> },
  { path: 'money', element: <MoneyPage /> },
  { path: 'money/converter', element: <FxConverterPage /> },
  { path: 'money/categories', element: <CategoriesPage /> },
  { path: 'money/statements', element: <StatementsListPage /> },
  { path: 'money/statements/import', element: <StatementImportPage /> },
  { path: 'money/statements/:importId', element: <StatementImportDetailPage /> },
  { path: 'money/:accountId', element: <AccountDetailPage /> },
  { path: 'money/:accountId/reconcile', element: <ReconcilePage /> },
  { path: 'plans', element: <PlansPage /> },
  { path: 'plans/debt/:accountId', element: <DebtContractPage /> },
  { path: 'plans/goals/:goalId', element: <GoalDetailPage /> },
  { path: 'documents', element: <DocumentsPage /> },
  { path: 'reports', element: placeholderRouteElement(<ReportsPage />, showPlaceholderPages) },
  { path: 'ai', element: placeholderRouteElement(<AiPage />, showPlaceholderPages) },
  { path: 'settings', element: <SettingsPage /> },
  { path: 'help', element: <HelpPage /> },
]

const routes: RouteObject[] = [
  // Etapa 8B — `/` is now the real, public landing page (never an
  // unconditional bounce into the app) — `HomeRoute` itself sends an
  // already-authenticated visitor on to `/app/today`, mirroring
  // `PublicOnlyRoute`'s own status-branch pattern exactly (no flash, no
  // loop: `/app/today` never redirects back here).
  { path: '/', element: nsGate(<HomeRoute />) },
  { path: '/pricing', element: nsGate(<PricingPage />) },
  { path: '/security', element: nsGate(<SecurityPage />) },
  { path: '/contact', element: nsGate(<ContactPage />) },
  { path: '/privacy', element: nsGate(<PrivacyPage />) },
  { path: '/terms', element: nsGate(<TermsPage />) },
  { path: '/refund', element: nsGate(<RefundPage />) },

  // Entry auth pages — hidden from already-authenticated users.
  {
    element: <PublicOnlyRoute />,
    children: [
      { path: '/auth/sign-in', element: nsGate(<SignInPage />) },
      { path: '/auth/sign-up', element: nsGate(<SignUpPage />) },
      { path: '/auth/forgot-password', element: nsGate(<ForgotPasswordPage />) },
    ],
  },
  // Reachable regardless of auth state (email + recovery links).
  { path: '/auth/verify-email', element: nsGate(<VerifyEmailPage />) },
  { path: '/auth/reset-password', element: nsGate(<ResetPasswordPage />) },

  // Onboarding — authenticated users who have not finished it.
  {
    element: <OnboardingGuard />,
    children: [{ path: '/onboarding', element: nsGate(<OnboardingPage />) }],
  },

  // Protected application — authenticated and onboarded.
  {
    element: <ProtectedRoute />,
    children: [{ path: '/app', element: <AppShell />, children: appChildren }],
  },
]

// Development-only component gallery — never shipped in production builds.
if (import.meta.env.DEV) {
  const UiGalleryPage = lazy(() =>
    import('@/features/dev/UiGalleryPage').then((m) => ({
      default: m.UiGalleryPage,
    })),
  )
  routes.push({
    path: '/dev/ui',
    element: (
      <Suspense fallback={null}>
        <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
          <UiGalleryPage />
        </div>
      </Suspense>
    ),
  })
}

// Modal-scroll e2e harness. Available in dev, and in the Playwright build (which
// sets VITE_E2E), but excluded from real production builds.
if (import.meta.env.DEV || import.meta.env.VITE_E2E === 'true') {
  const ModalScrollHarness = lazy(() =>
    import('@/features/dev/ModalScrollHarness').then((m) => ({
      default: m.ModalScrollHarness,
    })),
  )
  routes.push({
    path: '/dev/modal-scroll',
    element: (
      <Suspense fallback={null}>
        <ModalScrollHarness />
      </Suspense>
    ),
  })

  // Security Gate 5S.6a — real-browser proof for RouteErrorBoundary.
  const RouteErrorHarness = lazy(() =>
    import('@/features/dev/RouteErrorHarness').then((m) => ({
      default: m.RouteErrorHarness,
    })),
  )
  routes.push({
    path: '/dev/route-error',
    element: (
      <Suspense fallback={null}>
        <RouteErrorHarness />
      </Suspense>
    ),
  })

  const RateChangeHarness = lazy(() =>
    import('@/features/dev/RateChangeHarness').then((m) => ({
      default: m.RateChangeHarness,
    })),
  )
  routes.push({
    path: '/dev/rate-change',
    element: (
      <Suspense fallback={null}>
        <RateChangeHarness />
      </Suspense>
    ),
  })

  const SavingsSimHarness = lazy(() =>
    import('@/features/dev/SavingsSimHarness').then((m) => ({
      default: m.SavingsSimHarness,
    })),
  )
  routes.push({
    path: '/dev/savings-sim',
    element: (
      <Suspense fallback={null}>
        <SavingsSimHarness />
      </Suspense>
    ),
  })

  const StatementImportHarness = lazy(() =>
    import('@/features/dev/StatementImportHarness').then((m) => ({
      default: m.StatementImportHarness,
    })),
  )
  routes.push({
    path: '/dev/statement-import',
    element: (
      <Suspense fallback={null}>
        <StatementImportHarness />
      </Suspense>
    ),
  })

  const AllocationEditorHarness = lazy(() =>
    import('@/features/dev/AllocationEditorHarness').then((m) => ({
      default: m.AllocationEditorHarness,
    })),
  )
  routes.push({
    path: '/dev/allocation-editor',
    element: (
      <Suspense fallback={null}>
        <AllocationEditorHarness />
      </Suspense>
    ),
  })

  const ReceiptCaptureHarness = lazy(() =>
    import('@/features/dev/ReceiptCaptureHarness').then((m) => ({
      default: m.ReceiptCaptureHarness,
    })),
  )
  routes.push({
    path: '/dev/receipt-capture',
    element: (
      <Suspense fallback={null}>
        <ReceiptCaptureHarness />
      </Suspense>
    ),
  })

  const ReceiptScanHarness = lazy(() =>
    import('@/features/dev/ReceiptScanHarness').then((m) => ({
      default: m.ReceiptScanHarness,
    })),
  )
  routes.push({
    path: '/dev/receipt-scan',
    element: (
      <Suspense fallback={null}>
        <ReceiptScanHarness />
      </Suspense>
    ),
  })

  const FxConverterHarness = lazy(() =>
    import('@/features/dev/FxConverterHarness').then((m) => ({
      default: m.FxConverterHarness,
    })),
  )
  routes.push({
    path: '/dev/fx-converter',
    element: (
      <Suspense fallback={null}>
        <FxConverterHarness />
      </Suspense>
    ),
  })

  const ReceiptFlowHarness = lazy(() =>
    import('@/features/dev/ReceiptFlowHarness').then((m) => ({
      default: m.ReceiptFlowHarness,
    })),
  )
  routes.push({
    path: '/dev/receipt-flow',
    element: (
      <Suspense fallback={null}>
        <ReceiptFlowHarness />
      </Suspense>
    ),
  })

  // Money / Plans page shells — exercise the lazy `money` / `planning` namespaces
  // in a real browser without auth (Etapa 5A.1c e2e).
  const MoneyPageHarness = lazy(() =>
    import('@/features/dev/MoneyPageHarness').then((m) => ({
      default: m.MoneyPageHarness,
    })),
  )
  routes.push({
    path: '/dev/money',
    element: (
      <Suspense fallback={<FullScreenLoader />}>
        <MoneyPageHarness />
      </Suspense>
    ),
  })

  const PlansPageHarness = lazy(() =>
    import('@/features/dev/PlansPageHarness').then((m) => ({
      default: m.PlansPageHarness,
    })),
  )
  routes.push({
    path: '/dev/plans',
    element: (
      <Suspense fallback={<FullScreenLoader />}>
        <PlansPageHarness />
      </Suspense>
    ),
  })

  // Etapa 5A.1d — the last feature-namespace surfaces (receipts, reconciliation,
  // documents, reports, ai, help), each rendered without auth to exercise its lazy
  // namespace chunk in a real browser.
  const gate = (el: ReactElement) => (
    <Suspense fallback={<FullScreenLoader />}>{el}</Suspense>
  )
  const DocumentsPageHarness = named(
    () => import('@/features/dev/DocumentsPageHarness'),
    'DocumentsPageHarness',
  )
  const ReceiptsListHarness = named(
    () => import('@/features/dev/ReceiptsListHarness'),
    'ReceiptsListHarness',
  )
  const ReconciliationHarness = named(
    () => import('@/features/dev/ReconciliationHarness'),
    'ReconciliationHarness',
  )
  const ReportsPageHarness = named(
    () => import('@/features/dev/ReportsPageHarness'),
    'ReportsPageHarness',
  )
  const AiPageHarness = named(
    () => import('@/features/dev/AiPageHarness'),
    'AiPageHarness',
  )
  const HelpPageHarness = named(
    () => import('@/features/dev/HelpPageHarness'),
    'HelpPageHarness',
  )
  routes.push({ path: '/dev/documents', element: gate(<DocumentsPageHarness />) })
  routes.push({ path: '/dev/receipts', element: gate(<ReceiptsListHarness />) })
  routes.push({
    path: '/dev/reconciliation',
    element: gate(<ReconciliationHarness />),
  })
  routes.push({ path: '/dev/reports', element: gate(<ReportsPageHarness />) })
  routes.push({ path: '/dev/ai', element: gate(<AiPageHarness />) })
  routes.push({ path: '/dev/help', element: gate(<HelpPageHarness />) })

  // Micro-etapa 5B.1 — the transaction edit/archive controls, driven without auth.
  const TransactionEditHarness = named(
    () => import('@/features/dev/TransactionEditHarness'),
    'TransactionEditHarness',
  )
  routes.push({
    path: '/dev/transaction-edit',
    element: gate(<TransactionEditHarness />),
  })

  // Premium 1.0 Gate 4b — the real AppShell chrome (Sidebar, MobileNavigation,
  // skip link, header menu sheet), exercised without real auth for
  // e2e/accessibility.spec.ts. `/app` itself sits behind `ProtectedRoute`
  // (real session required); this route renders the identical `AppShell`
  // unguarded — Sidebar/MobileNavigation don't depend on auth/household
  // state at all (only the nested Outlet content, gated separately by
  // AppShell's own HouseholdGate, does).
  //
  // Gate 7a.1/7a.2 — `AppShellPreviewHarness` wraps the real `AppShell` in
  // `ActivePathOverrideProvider`, seeded from this route's own real,
  // optional `:context` path segment (default `today` — no `?context=`
  // query param; Gate 7a.2 moved off query params specifically so a real
  // client-side navigation between contexts, via the harness's own
  // in-content context-switcher links, genuinely changes the URL pathname
  // and exercises AppShell's real route-change focus behavior, the same
  // shape as a real in-app navigation), so Sidebar/MobileNavigation's
  // `NavItemLink`s (a `NavLink` drop-in, src/components/layout/NavItemLink.tsx)
  // resolve a genuine, real active-state match — no DOM manipulation —
  // without needing a second, nested Router (unsupported by react-router)
  // or colliding with the real, `ProtectedRoute`-guarded `/app/*` paths.
  // `AppShellPreviewOutlet` (this route's own index child, so it renders
  // into AppShell's real `<Outlet/>`) reads the same path segment to pick
  // which static fixture content to show. The harness also seeds the
  // household query's cache directly so `HouseholdGate` resolves
  // immediately with fixture data instead of hanging on a placeholder-URL
  // network round-trip. Still exactly one route prefix (`/dev/app-shell`)
  // — no new dev route was added.
  const AppShellPreviewHarness = named(
    () => import('@/features/dev/AppShellPreviewHarness'),
    'AppShellPreviewHarness',
  )
  const AppShellPreviewOutlet = named(
    () => import('@/features/dev/AppShellPreviewHarness'),
    'AppShellPreviewOutlet',
  )
  routes.push({
    path: '/dev/app-shell/:context?',
    element: (
      <Suspense fallback={<FullScreenLoader />}>
        <AppShellPreviewHarness />
      </Suspense>
    ),
    children: [{ index: true, element: <AppShellPreviewOutlet /> }],
  })

  const OnboardingHarness = named(
    () => import('@/features/dev/OnboardingHarness'),
    'OnboardingHarness',
  )
  routes.push({ path: '/dev/onboarding', element: gate(<OnboardingHarness />) })
}

routes.push({ path: '*', element: <NotFoundPage /> })

// Security Gate 5S.6a — a single top-level errorElement wraps every route
// (public, Auth, onboarding, /app, dev-only, not-found). React Router
// bubbles an uncaught render/loader error up to the nearest ancestor
// errorElement; since none of the routes above define their own, this is
// the one that always catches. Without it, a thrown error reaches React
// Router's own default screen instead (raw error message + stack, see
// RouteErrorBoundary's own comment).
export const router = createBrowserRouter([
  {
    element: <Outlet />,
    errorElement: <RouteErrorBoundary />,
    children: routes,
  },
])
