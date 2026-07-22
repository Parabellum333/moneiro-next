import { RouterProvider } from 'react-router-dom'
import { AppProviders } from './AppProviders'
import { ConfigGate } from '@/components/config/ConfigGate'
import { AuthProvider } from '@/features/auth/AuthProvider'
import { router } from './routes'

export function App() {
  return (
    <AppProviders>
      <ConfigGate>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </ConfigGate>
    </AppProviders>
  )
}
