import { RouterProvider } from 'react-router-dom'
import { AppProviders } from './AppProviders'
import { ConfigGate } from '@/components/config/ConfigGate'
import { AuthProvider } from '@/features/auth/AuthProvider'
import { ProfileLanguageSync } from '@/i18n/ProfileLanguageSync'
import { PwaUxRoot } from '@/features/pwa/PwaUxRoot'
import { router } from './routes'

export function App() {
  return (
    <AppProviders>
      <ConfigGate>
        <AuthProvider>
          {/* Applies the signed-in user's profile.locale to the UI (Etapa 5A.1). */}
          <ProfileLanguageSync />
          <RouterProvider router={router} />
          {/* Etapa 9C — offline/update chrome, present regardless of route or
              auth state (a sibling of the router, not nested inside it). */}
          <PwaUxRoot />
        </AuthProvider>
      </ConfigGate>
    </AppProviders>
  )
}
