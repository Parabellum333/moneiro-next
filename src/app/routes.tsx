import { lazy, Suspense } from 'react'
import { createBrowserRouter, Navigate } from 'react-router-dom'
import type { RouteObject } from 'react-router-dom'
import { AppShell } from '@/components/layout/AppShell'
import {
  OnboardingGuard,
  ProtectedRoute,
  PublicOnlyRoute,
} from '@/components/routing/guards'
import { TodayPage } from '@/features/today/TodayPage'
import { MoneyPage } from '@/features/money/MoneyPage'
import { AccountDetailPage } from '@/features/money/AccountDetailPage'
import { StatementsListPage } from '@/features/reconciliation/pages/StatementsListPage'
import { StatementImportPage } from '@/features/reconciliation/pages/StatementImportPage'
import { StatementImportDetailPage } from '@/features/reconciliation/pages/StatementImportDetailPage'
import { ReconcilePage } from '@/features/reconciliation/pages/ReconcilePage'
import { PlansPage } from '@/features/plans/PlansPage'
import { DebtContractPage } from '@/features/planning/components/DebtContractPage'
import { GoalDetailPage } from '@/features/planning/components/GoalDetailPage'
import { DocumentsPage } from '@/features/documents/DocumentsPage'
import { ReportsPage } from '@/features/reports/ReportsPage'
import { AiPage } from '@/features/ai/AiPage'
import { SettingsPage } from '@/features/settings/SettingsPage'
import { HelpPage } from '@/features/help/HelpPage'
import { NotFoundPage } from '@/features/common/NotFoundPage'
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
  { path: 'money/statements', element: <StatementsListPage /> },
  { path: 'money/statements/import', element: <StatementImportPage /> },
  { path: 'money/statements/:importId', element: <StatementImportDetailPage /> },
  { path: 'money/:accountId', element: <AccountDetailPage /> },
  { path: 'money/:accountId/reconcile', element: <ReconcilePage /> },
  { path: 'plans', element: <PlansPage /> },
  { path: 'plans/debt/:accountId', element: <DebtContractPage /> },
  { path: 'plans/goals/:goalId', element: <GoalDetailPage /> },
  { path: 'documents', element: <DocumentsPage /> },
  { path: 'reports', element: <ReportsPage /> },
  { path: 'ai', element: <AiPage /> },
  { path: 'settings', element: <SettingsPage /> },
  { path: 'help', element: <HelpPage /> },
]

const routes: RouteObject[] = [
  { path: '/', element: <Navigate to="/app/today" replace /> },

  // Entry auth pages — hidden from already-authenticated users.
  {
    element: <PublicOnlyRoute />,
    children: [
      { path: '/auth/sign-in', element: <SignInPage /> },
      { path: '/auth/sign-up', element: <SignUpPage /> },
      { path: '/auth/forgot-password', element: <ForgotPasswordPage /> },
    ],
  },
  // Reachable regardless of auth state (email + recovery links).
  { path: '/auth/verify-email', element: <VerifyEmailPage /> },
  { path: '/auth/reset-password', element: <ResetPasswordPage /> },

  // Onboarding — authenticated users who have not finished it.
  {
    element: <OnboardingGuard />,
    children: [{ path: '/onboarding', element: <OnboardingPage /> }],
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
}

routes.push({ path: '*', element: <NotFoundPage /> })

export const router = createBrowserRouter(routes)
