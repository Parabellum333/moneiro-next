import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mode = vi.hoisted(() => ({ isSimple: true, setMode: vi.fn() }))

vi.mock('./useDisplayMode', () => ({
  useDisplayMode: () => mode,
}))

import { AdvancedRouteGuard } from './AdvancedRouteGuard'

function ParentProbe() {
  const location = useLocation()
  return (
    <>
      <div>PARENT</div>
      <output data-testid="route-state">{JSON.stringify(location.state)}</output>
    </>
  )
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/app/money/statements"
          element={
            <AdvancedRouteGuard>
              <div>TOOL</div>
            </AdvancedRouteGuard>
          }
        />
        <Route
          path="/app/money"
          element={
            <AdvancedRouteGuard>
              <ParentProbe />
            </AdvancedRouteGuard>
          }
        />
        <Route
          path="/app/today"
          element={
            <AdvancedRouteGuard>
              <div>TODAY</div>
            </AdvancedRouteGuard>
          }
        />
      </Routes>
    </MemoryRouter>,
  )
}

describe('AdvancedRouteGuard', () => {
  beforeEach(() => {
    mode.isSimple = true
    mode.setMode.mockReset()
  })

  it('redirects an Advanced tool to its reachable parent with an explanation', () => {
    renderAt('/app/money/statements')

    expect(screen.getByText('PARENT')).toBeInTheDocument()
    expect(screen.getByTestId('route-state')).toHaveTextContent(
      '"advancedRouteReason":"statements.nav"',
    )
  })

  it('renders the same tool directly in Advanced mode', () => {
    mode.isSimple = false
    renderAt('/app/money/statements')
    expect(screen.getByText('TOOL')).toBeInTheDocument()
  })

  it('does not redirect a route available in both modes', () => {
    renderAt('/app/today')
    expect(screen.getByText('TODAY')).toBeInTheDocument()
  })
})
