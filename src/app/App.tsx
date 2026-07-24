import { RouterProvider } from 'react-router-dom'
import { AppProviders } from './AppProviders'
import { ConfigGate } from '@/components/config/ConfigGate'
import { AuthProvider } from '@/features/auth/AuthProvider'
import { ProfileLanguageSync } from '@/i18n/ProfileLanguageSync'
import { router } from './routes'

export function App() {
  return (
    <AppProviders>
      <ConfigGate>
        <AuthProvider>
          {/* Applies the signed-in user's profile.locale to the UI (Etapa 5A.1). */}
          <ProfileLanguageSync />
          <RouterProvider router={router} />
        </AuthProvider>
      </ConfigGate>
    </AppProviders>
  )
}
