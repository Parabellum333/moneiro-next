import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'

/** Etapa 9C, unit/component points 11/12/13/14/16/18. Mirrors
 *  registerServiceWorker.test.ts's own mocking of the `virtual:pwa-register`
 *  module so no real service worker is ever touched, and resets modules per
 *  test so each starts from a clean registration state. */

const registerSWMock = vi.hoisted(() => vi.fn())

vi.mock('virtual:pwa-register', () => ({
  registerSW: registerSWMock,
}))

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
  registerSWMock.mockReset()
})

async function setUpNeedRefresh() {
  vi.stubEnv('PROD', true)
  vi.stubGlobal('navigator', { ...navigator, serviceWorker: {} })
  const updateSw = vi.fn().mockResolvedValue(undefined)
  registerSWMock.mockReturnValue(updateSw)
  const reg = await import('./registerServiceWorker')
  reg.registerServiceWorker()
  const opts = registerSWMock.mock.calls[0]![0] as { onNeedRefresh: () => void }

  const { UpdateBanner } = await import('./UpdateBanner')
  render(<UpdateBanner />)
  act(() => opts.onNeedRefresh())
  await screen.findByText('A new version of Moneiro is available.')
  return { updateSw }
}

describe('UpdateBanner — point 11: nothing shown before an update is available', () => {
  it('renders nothing while needRefresh is false', async () => {
    vi.stubEnv('PROD', true)
    vi.stubGlobal('navigator', { ...navigator, serviceWorker: {} })
    registerSWMock.mockReturnValue(vi.fn())
    const reg = await import('./registerServiceWorker')
    reg.registerServiceWorker()
    const { UpdateBanner } = await import('./UpdateBanner')
    const { container } = render(<UpdateBanner />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('UpdateBanner — point 12: "Update now" calls the real updateSW(true), never automatically', () => {
  it('does not call updateSw until the button is clicked, then calls it exactly once with reloadPage=true', async () => {
    const { updateSw } = await setUpNeedRefresh()
    expect(updateSw).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Update now' }))

    await waitFor(() => expect(updateSw).toHaveBeenCalledTimes(1))
    expect(updateSw).toHaveBeenCalledWith(true)
  })
})

describe('UpdateBanner — point 13: "Later" dismisses without ever calling updateSw', () => {
  it('hides the banner and never applies the update', async () => {
    const { updateSw } = await setUpNeedRefresh()

    fireEvent.click(screen.getByRole('button', { name: 'Later' }))

    expect(screen.queryByText('A new version of Moneiro is available.')).not.toBeInTheDocument()
    expect(updateSw).not.toHaveBeenCalled()
  })
})

describe('UpdateBanner — point 14: reload-loop prevention', () => {
  it('a second click while the first update is still in flight never calls updateSw twice', async () => {
    const { updateSw } = await setUpNeedRefresh()
    const button = screen.getByRole('button', { name: 'Update now' })

    fireEvent.click(button)
    fireEvent.click(button)
    fireEvent.click(button)

    await waitFor(() => expect(updateSw).toHaveBeenCalledTimes(1))
  })
})

describe('UpdateBanner — point 16: a genuine updateSw failure shows a real error, never a false success', () => {
  it('shows the error message and does not silently dismiss the banner', async () => {
    vi.stubEnv('PROD', true)
    vi.stubGlobal('navigator', { ...navigator, serviceWorker: {} })
    const updateSw = vi.fn().mockRejectedValue(new Error('network unavailable'))
    registerSWMock.mockReturnValue(updateSw)
    const reg = await import('./registerServiceWorker')
    reg.registerServiceWorker()
    const opts = registerSWMock.mock.calls[0]![0] as { onNeedRefresh: () => void }
    const { UpdateBanner } = await import('./UpdateBanner')
    render(<UpdateBanner />)
    act(() => opts.onNeedRefresh())
    await screen.findByText('A new version of Moneiro is available.')

    fireEvent.click(screen.getByRole('button', { name: 'Update now' }))

    await screen.findByText('Couldn’t update right now. Please try again.')
    // The banner itself is still present — no false "it worked" state.
    expect(screen.getByText('A new version of Moneiro is available.')).toBeInTheDocument()
  })

  it('after a failure, the button is retryable (not permanently stuck in the loop-guard)', async () => {
    vi.stubEnv('PROD', true)
    vi.stubGlobal('navigator', { ...navigator, serviceWorker: {} })
    const updateSw = vi.fn().mockRejectedValueOnce(new Error('network unavailable')).mockResolvedValueOnce(undefined)
    registerSWMock.mockReturnValue(updateSw)
    const reg = await import('./registerServiceWorker')
    reg.registerServiceWorker()
    const opts = registerSWMock.mock.calls[0]![0] as { onNeedRefresh: () => void }
    const { UpdateBanner } = await import('./UpdateBanner')
    render(<UpdateBanner />)
    act(() => opts.onNeedRefresh())
    await screen.findByText('A new version of Moneiro is available.')

    fireEvent.click(screen.getByRole('button', { name: 'Update now' }))
    await screen.findByText('Couldn’t update right now. Please try again.')

    fireEvent.click(screen.getByRole('button', { name: 'Update now' }))
    await waitFor(() => expect(updateSw).toHaveBeenCalledTimes(2))
  })
})

describe('UpdateBanner — point 18: listener cleanup', () => {
  it('an unmounted banner no longer reacts to onNeedRefresh (its subscription was torn down)', async () => {
    vi.stubEnv('PROD', true)
    vi.stubGlobal('navigator', { ...navigator, serviceWorker: {} })
    registerSWMock.mockReturnValue(vi.fn())
    const reg = await import('./registerServiceWorker')
    reg.registerServiceWorker()
    const opts = registerSWMock.mock.calls[0]![0] as { onNeedRefresh: () => void }
    const { UpdateBanner } = await import('./UpdateBanner')

    const { unmount } = render(<UpdateBanner />)
    unmount()

    act(() => opts.onNeedRefresh())
    expect(screen.queryByText('A new version of Moneiro is available.')).not.toBeInTheDocument()
  })
})

describe('UpdateBanner — accessible status region', () => {
  it('is a single role=status, aria-live=polite region', async () => {
    await setUpNeedRefresh()
    const status = screen.getByRole('status')
    expect(status).toHaveAttribute('aria-live', 'polite')
  })
})
