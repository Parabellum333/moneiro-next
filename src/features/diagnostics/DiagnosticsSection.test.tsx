import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test/render'

// t returns its key so assertions are language-independent.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

import type { DiagnosticsBackend } from './diagnosticsStore'
import { recordSurfaceVisit, setEnabled } from './diagnosticsStore'
import { DiagnosticsSection } from './DiagnosticsSection'

function fakeBackend(): DiagnosticsBackend & { store: Map<string, string> } {
  const store = new Map<string, string>()
  return {
    store,
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  }
}

let backend: ReturnType<typeof fakeBackend>

beforeEach(() => {
  backend = fakeBackend()
})

describe('DiagnosticsSection — opt-in visibility and deletion', () => {
  it('renders the switch with counts hidden while disabled', () => {
    renderWithProviders(<DiagnosticsSection backend={backend} />)
    expect(screen.getByText('settings:diagnostics.title')).toBeInTheDocument()
    expect(screen.queryByText('settings:diagnostics.visitsTitle')).toBeNull()
  })

  it('enabling shows live counts and reset deletes everything', async () => {
    const user = userEvent.setup()
    renderWithProviders(<DiagnosticsSection backend={backend} />)

    await user.click(screen.getByRole('switch'))
    recordSurfaceVisit(backend, 'today')
    recordSurfaceVisit(backend, 'today')
    recordSurfaceVisit(backend, 'money')

    // Counts refresh on the next render triggered by any store action.
    await user.click(screen.getByRole('switch'))
    await user.click(screen.getByRole('switch'))
    expect(screen.getByText('settings:diagnostics.visitsTitle')).toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()
    expect(screen.getByText('1')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'settings:diagnostics.reset' }))
    expect(screen.queryByText('settings:diagnostics.visitsTitle')).toBeNull()
    expect(backend.store.size).toBe(0)
  })

  it('starts enabled when the backend already opted in', () => {
    setEnabled(backend, true)
    renderWithProviders(<DiagnosticsSection backend={backend} />)
    expect(screen.getByText('settings:diagnostics.visitsTitle')).toBeInTheDocument()
  })
})
