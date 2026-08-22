import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { ModeSection } from './ModeSection'
import type { DisplayMode } from '@/features/displayMode/displayMode'

/**
 * Premium 1.0 Gate 12-b — Settings group #3.
 *
 * `useDisplayMode` is mocked so this file tests the SECTION (what a person
 * sees and does), not the hook's persistence contract — that is covered
 * exhaustively in `useDisplayMode.test.tsx`. What matters here is that the
 * reassurance is always present, both modes are named, and a failed save is
 * shown rather than swallowed.
 */
const state = vi.hoisted(() => ({
  mode: 'advanced' as DisplayMode,
  error: null as unknown,
  setMode: vi.fn(),
}))

vi.mock('@/features/displayMode/useDisplayMode', () => ({
  useDisplayMode: () => ({
    mode: state.mode,
    isSimple: state.mode === 'simple',
    isAdvanced: state.mode === 'advanced',
    setMode: state.setMode,
    isVisible: () => state.mode === 'advanced',
    isPending: false,
    error: state.error,
  }),
}))

beforeEach(async () => {
  state.mode = 'advanced'
  state.error = null
  state.setMode.mockReset()
  await i18n.changeLanguage('en')
})

describe('the control', () => {
  it('is a radio group naming the group, with both modes as peers', () => {
    render(<ModeSection />)
    expect(screen.getByRole('radiogroup', { name: 'Display mode' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Simple/ })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Advanced/ })).toBeInTheDocument()
  })

  it('is NOT a switch — the previous control could not name Advanced', () => {
    render(<ModeSection />)
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('shows the stored mode as the checked option', () => {
    state.mode = 'simple'
    render(<ModeSection />)
    expect(screen.getByRole('radio', { name: /Simple/ })).toHaveAttribute('aria-checked', 'true')
  })

  it('reports a change immediately — there is no Save button of its own', async () => {
    render(<ModeSection />)
    await userEvent.click(screen.getByRole('radio', { name: /Simple/ }))
    expect(state.setMode).toHaveBeenCalledWith('simple')
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull()
  })

  it('asks for no confirmation — the change is instant and reversible', async () => {
    render(<ModeSection />)
    await userEvent.click(screen.getByRole('radio', { name: /Simple/ }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('the reassurance is permanent, not a dialog', () => {
  it('is visible in both modes', () => {
    const { unmount } = render(<ModeSection />)
    expect(
      screen.getByText(/never deletes or stops anything/i),
    ).toBeInTheDocument()
    unmount()
    state.mode = 'simple'
    render(<ModeSection />)
    expect(screen.getByText(/never deletes or stops anything/i)).toBeInTheDocument()
  })

  it('is associated with the group, not just floating near it', () => {
    render(<ModeSection />)
    const id = screen.getByRole('radiogroup').getAttribute('aria-describedby')
    expect(document.getElementById(id!)?.textContent).toMatch(/never deletes or stops anything/i)
  })

  it('renders in Romanian too', async () => {
    await i18n.changeLanguage('ro')
    render(<ModeSection />)
    expect(screen.getByRole('radio', { name: /Simplu/ })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Avansat/ })).toBeInTheDocument()
    expect(screen.getByText(/nu șterge și nu oprește nimic/i)).toBeInTheDocument()
  })
})

describe('the change is announced without moving focus', () => {
  it('has a polite live region naming the current mode', () => {
    render(<ModeSection />)
    const status = document.querySelector('[role="status"][aria-live="polite"]')
    expect(status?.textContent).toMatch(/Advanced/)
  })

  it('the announcement follows the mode', () => {
    state.mode = 'simple'
    render(<ModeSection />)
    expect(
      document.querySelector('[role="status"][aria-live="polite"]')?.textContent,
    ).toMatch(/Simple/)
  })
})

describe('a failed save', () => {
  it('is shown, not swallowed', async () => {
    state.error = new Error('network')
    render(<ModeSection />)
    await waitFor(() =>
      expect(document.querySelector('[data-display-mode-error]')).not.toBeNull(),
    )
    expect(screen.getByText(/could not change the display mode/i)).toBeInTheDocument()
  })

  it('shows nothing when there is no error', () => {
    render(<ModeSection />)
    expect(document.querySelector('[data-display-mode-error]')).toBeNull()
  })
})
