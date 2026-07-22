import { lazy, Suspense } from 'react'
import { createBrowserRouter, Navigate } from 'react-router-dom'
import type { RouteObject } from 'react-router-dom'
import { AppShell } from '@/components/layout/AppShell'
import { TodayPage } from '@/features/today/TodayPage'
import { MoneyPage } from '@/features/money/MoneyPage'
import { PlansPage } from '@/features/plans/PlansPage'
import { DocumentsPage } from '@/features/documents/DocumentsPage'
import { ReportsPage } from '@/features/reports/ReportsPage'
import { AiPage } from '@/features/ai/AiPage'
import { SettingsPage } from '@/features/settings/SettingsPage'
import { HelpPage } from '@/features/help/HelpPage'
import { NotFoundPage } from '@/features/common/NotFoundPage'

const appChildren: RouteObject[] = [
  { index: true, element: <Navigate to="today" replace /> },
  { path: 'today', element: <TodayPage /> },
  { path: 'money', element: <MoneyPage /> },
  { path: 'plans', element: <PlansPage /> },
  { path: 'documents', element: <DocumentsPage /> },
  { path: 'reports', element: <ReportsPage /> },
  { path: 'ai', element: <AiPage /> },
  { path: 'settings', element: <SettingsPage /> },
  { path: 'help', element: <HelpPage /> },
]

const routes: RouteObject[] = [
  { path: '/', element: <Navigate to="/app/today" replace /> },
  { path: '/app', element: <AppShell />, children: appChildren },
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

routes.push({ path: '*', element: <NotFoundPage /> })

export const router = createBrowserRouter(routes)
