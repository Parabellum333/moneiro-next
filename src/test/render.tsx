import type { ReactElement, ReactNode } from 'react'
import { render } from '@testing-library/react'
import type { RenderOptions } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClientProvider, QueryClient } from '@tanstack/react-query'
import { ToastProvider } from '@/components/ui'

function makeWrapper(initialPath: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[initialPath]}>
          <ToastProvider dismissLabel="close">{children}</ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>
    )
  }
}

/** Renders a component inside the app's provider stack for tests. */
export function renderWithProviders(
  ui: ReactElement,
  { initialPath = '/', ...options }: { initialPath?: string } & RenderOptions = {},
) {
  return render(ui, { wrapper: makeWrapper(initialPath), ...options })
}
