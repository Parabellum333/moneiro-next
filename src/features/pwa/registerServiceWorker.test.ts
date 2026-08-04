import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'

/**
 * Etapa 9B — FAZA 9 points 21/24: registration must be a safe no-op in
 * every environment except a real production build with SW support, and
 * must never throw when `navigator.serviceWorker` doesn't exist (Vitest's
 * jsdom environment, matching this test file itself). Mocks
 * `virtual:pwa-register` (a Vite-resolved virtual module, confirmed
 * resolvable under Vitest — see the sibling smoke-test history in this
 * file's own git blame) so these tests never touch a real service worker.
 */

const registerSWMock = vi.hoisted(() => vi.fn())

vi.mock('virtual:pwa-register', () => ({
  registerSW: registerSWMock,
}))

beforeEach(() => {
  registerSWMock.mockReset()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('registerServiceWorker — environment guards', () => {
  it('does nothing outside a production build (point 21 — never registers under `vite dev`/Vitest)', async () => {
    vi.stubEnv('PROD', false)
    const { registerServiceWorker } = await import('./registerServiceWorker')
    registerServiceWorker()
    expect(registerSWMock).not.toHaveBeenCalled()
  })

  it('does nothing when the browser has no navigator.serviceWorker, and never throws (point 24)', async () => {
    vi.stubEnv('PROD', true)
    const { registerServiceWorker } = await import('./registerServiceWorker')
    // jsdom (this test's own environment) has no navigator.serviceWorker by
    // default — confirmed, not assumed:
    expect('serviceWorker' in navigator).toBe(false)
    expect(() => registerServiceWorker()).not.toThrow()
    expect(registerSWMock).not.toHaveBeenCalled()
  })

  it('registers only when PROD is true AND navigator.serviceWorker exists', async () => {
    vi.stubEnv('PROD', true)
    vi.stubGlobal('navigator', { ...navigator, serviceWorker: {} })
    const { registerServiceWorker } = await import('./registerServiceWorker')
    registerServiceWorker()
    expect(registerSWMock).toHaveBeenCalledTimes(1)
    expect(registerSWMock).toHaveBeenCalledWith(
      expect.objectContaining({
        immediate: true,
        onNeedRefresh: expect.any(Function),
        onOfflineReady: expect.any(Function),
        onRegisterError: expect.any(Function),
      }),
    )
  })
})

describe('registerServiceWorker — state contract for Etapa 9C', () => {
  async function setUpRegistered() {
    vi.stubEnv('PROD', true)
    vi.stubGlobal('navigator', { ...navigator, serviceWorker: {} })
    const mod = await import('./registerServiceWorker')
    mod.registerServiceWorker()
    const opts = registerSWMock.mock.calls[0]?.[0] as {
      onNeedRefresh: () => void
      onOfflineReady: () => void
      onRegisterError: (e: unknown) => void
    }
    return { mod, opts }
  }

  it('starts with a clean state, and notifies a subscriber immediately on subscribe', async () => {
    const { mod } = await setUpRegistered()
    const listener = vi.fn()
    mod.subscribePwaRegistration(listener)
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({ needRefresh: false, offlineReady: false, registerError: null }),
    )
  })

  it('onNeedRefresh flips needRefresh and notifies subscribers', async () => {
    const { mod, opts } = await setUpRegistered()
    const listener = vi.fn()
    mod.subscribePwaRegistration(listener)
    listener.mockClear()

    opts.onNeedRefresh()

    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ needRefresh: true }))
  })

  it('onOfflineReady flips offlineReady and notifies subscribers', async () => {
    const { mod, opts } = await setUpRegistered()
    const listener = vi.fn()
    mod.subscribePwaRegistration(listener)
    listener.mockClear()

    opts.onOfflineReady()

    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ offlineReady: true }))
  })

  it('onRegisterError records a real Error, never throwing, and never a raw non-Error value', async () => {
    const { mod, opts } = await setUpRegistered()
    const listener = vi.fn()
    mod.subscribePwaRegistration(listener)
    listener.mockClear()

    opts.onRegisterError('a string rejection, not an Error instance')

    const state = listener.mock.calls[0]?.[0] as { registerError: Error | null }
    expect(state.registerError).toBeInstanceOf(Error)
    expect(state.registerError?.message).toContain('a string rejection')
  })

  it('unsubscribing stops further notifications', async () => {
    const { mod, opts } = await setUpRegistered()
    const listener = vi.fn()
    const unsubscribe = mod.subscribePwaRegistration(listener)
    listener.mockClear()
    unsubscribe()

    opts.onNeedRefresh()

    expect(listener).not.toHaveBeenCalled()
  })

  it('applyPwaUpdate calls the plugin-provided updateSW(true), and is a safe no-op before registration', async () => {
    const updateSwMock = vi.fn().mockResolvedValue(undefined)
    registerSWMock.mockReturnValue(updateSwMock)
    const { mod } = await setUpRegistered()

    await mod.applyPwaUpdate()

    expect(updateSwMock).toHaveBeenCalledWith(true)
  })

  it('applyPwaUpdate before any registration resolves without throwing', async () => {
    vi.stubEnv('PROD', false)
    const mod = await import('./registerServiceWorker')
    await expect(mod.applyPwaUpdate()).resolves.toBeUndefined()
  })
})
