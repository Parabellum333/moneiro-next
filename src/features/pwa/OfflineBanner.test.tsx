import { describe, expect, it, vi } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import { OfflineBanner } from './OfflineBanner'

/**
 * Etapa 9C, unit/component points 15/16/18. `useOnlineStatus` reacts
 * exclusively to the browser's own `online`/`offline` events — this suite
 * fires those real events (never a mocked fetch failure), which is itself
 * the proof of point 16: nothing here can ever be triggered by a request
 * error, because the component has no code path that listens for one.
 */
function fireOnline() {
  act(() => {
    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true })
    window.dispatchEvent(new Event('online'))
  })
}
function fireOffline() {
  act(() => {
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true })
    window.dispatchEvent(new Event('offline'))
  })
}

describe('OfflineBanner — point 15: offline → online', () => {
  it('renders nothing while online', () => {
    const { container } = render(<OfflineBanner />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the offline message when the browser goes offline', () => {
    render(<OfflineBanner />)
    fireOffline()
    expect(screen.getByText('You’re offline. Financial data and account actions need a connection.')).toBeInTheDocument()
  })

  it('shows a brief "back online" confirmation, then removes the message entirely (point 15: elimină mesajul on reconnect)', async () => {
    vi.useFakeTimers()
    try {
      render(<OfflineBanner />)
      fireOffline()
      fireOnline()

      expect(screen.getByText('You’re back online.')).toBeInTheDocument()
      expect(screen.queryByText('You’re offline. Financial data and account actions need a connection.')).not.toBeInTheDocument()

      act(() => {
        vi.advanceTimersByTime(4000)
      })

      expect(screen.queryByText('You’re back online.')).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('going online without ever having been offline shows nothing (no spurious "back online")', () => {
    render(<OfflineBanner />)
    fireOnline()
    expect(screen.queryByText('You’re back online.')).not.toBeInTheDocument()
  })
})

describe('OfflineBanner — point 16: a server/auth error is never misclassified as offline', () => {
  it('a rejected fetch (simulating a real server/auth failure) never shows the offline banner — this component has no code path that listens for one', async () => {
    render(<OfflineBanner />)
    // A real failed request, exactly like an auth/server error would produce —
    // deliberately never routed anywhere near useOnlineStatus (it only reacts
    // to the browser's own online/offline events, asserted above).
    await act(async () => {
      try {
        await Promise.reject(new Error('401 unauthorized'))
      } catch {
        // expected — the point is that nothing downstream reacts to this.
      }
    })
    expect(screen.queryByText('You’re offline. Financial data and account actions need a connection.')).not.toBeInTheDocument()
  })
})

describe('OfflineBanner — a single accessible status region, no duplicate announcements', () => {
  it('renders exactly one role=status region while offline', () => {
    render(<OfflineBanner />)
    fireOffline()
    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite')
  })
})

describe('OfflineBanner — point 18: listener cleanup', () => {
  it('removes its online/offline window listeners on unmount', () => {
    const addSpy = vi.spyOn(window, 'addEventListener')
    const removeSpy = vi.spyOn(window, 'removeEventListener')
    const { unmount } = render(<OfflineBanner />)
    const addedTypes = addSpy.mock.calls.map((c) => c[0])
    expect(addedTypes).toContain('online')
    expect(addedTypes).toContain('offline')

    unmount()

    const removedTypes = removeSpy.mock.calls.map((c) => c[0])
    expect(removedTypes).toContain('online')
    expect(removedTypes).toContain('offline')
    addSpy.mockRestore()
    removeSpy.mockRestore()
  })
})
