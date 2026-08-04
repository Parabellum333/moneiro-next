import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'

/**
 * Etapa 9C, unit/component points 3/8/9/10. installController computes
 * `isIOS`/`installed` once at module import time from real
 * `navigator`/`window` — so, like registerServiceWorker.test.ts, each
 * platform scenario needs `vi.resetModules()` plus a stubbed navigator
 * BEFORE a fresh dynamic import of both the controller and the component
 * under test (a static top-level import would freeze platform detection to
 * whatever ran first). Only individual `navigator` PROPERTIES are
 * overridden via `Object.defineProperty` — never the whole `window`/
 * `navigator` object (replacing those wholesale breaks React's own
 * internals, which hold live references into the real jsdom globals).
 * `window.matchMedia` is left untouched: src/test/setup.ts already stubs
 * it to always report `matches: false`, so "standalone" here is signaled
 * via `navigator.standalone` instead — computeIsStandalone checks both.
 */

function stubNavigator(ua: string, maxTouchPoints: number, standalone?: boolean) {
  Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true })
  Object.defineProperty(window.navigator, 'maxTouchPoints', { value: maxTouchPoints, configurable: true })
  Object.defineProperty(window.navigator, 'standalone', { value: standalone, configurable: true })
}

const ANDROID_CHROME = 'Mozilla/5.0 (Linux; Android 14) Chrome/120'
const IOS_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)'
const DESKTOP_FIREFOX = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/121'

async function freshInstallAppButton() {
  vi.resetModules()
  const mod = await import('./InstallAppButton')
  return mod.InstallAppButton
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('InstallAppButton — point 10: non-iOS platform, no beforeinstallprompt captured', () => {
  it('renders nothing', async () => {
    stubNavigator(DESKTOP_FIREFOX, 0, undefined)
    const InstallAppButton = await freshInstallAppButton()
    const { container } = render(<InstallAppButton />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('InstallAppButton — point 8: iOS but already standalone (installed)', () => {
  it('renders nothing', async () => {
    stubNavigator(IOS_SAFARI, 5, true)
    const InstallAppButton = await freshInstallAppButton()
    const { container } = render(<InstallAppButton />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('InstallAppButton — point 9: iOS, not installed', () => {
  it('renders the install CTA, and opens accessible manual instructions on click (no fake native dialog)', async () => {
    stubNavigator(IOS_SAFARI, 5, undefined)
    const InstallAppButton = await freshInstallAppButton()
    render(<InstallAppButton />)

    const cta = screen.getByRole('button', { name: 'Install app' })
    expect(cta).toBeInTheDocument()

    fireEvent.click(cta)

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Tap the Share icon')
    expect(dialog).toHaveTextContent('Add to Home Screen')
  })
})

describe('InstallAppButton — point 3: Android/Chromium, prompt only after an explicit click', () => {
  it('renders nothing until beforeinstallprompt is captured, then the CTA appears; clicking calls the real prompt(), never automatically', async () => {
    stubNavigator(ANDROID_CHROME, 5, undefined)
    vi.resetModules()
    const installMod = await import('./installController')
    const { InstallAppButton } = await import('./InstallAppButton')

    installMod.initInstallTracking()
    const { container } = render(<InstallAppButton />)
    expect(container).toBeEmptyDOMElement()

    class FakeBIP extends Event {
      prompt = vi.fn(() => Promise.resolve())
      userChoice = Promise.resolve({ outcome: 'accepted' as const, platform: 'web' })
      constructor() {
        super('beforeinstallprompt', { cancelable: true })
      }
    }
    const event = new FakeBIP()
    // No render/effect should have called prompt() merely from the event arriving.
    fireEvent(window, event)
    expect(event.prompt).not.toHaveBeenCalled()

    await waitFor(() => expect(screen.getByRole('button', { name: 'Install app' })).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'Install app' }))
    await waitFor(() => expect(event.prompt).toHaveBeenCalledTimes(1))
  })
})

describe('InstallAppButton — point 18: listener cleanup', () => {
  it('an unmounted button no longer reacts to a captured beforeinstallprompt (its subscription was torn down)', async () => {
    stubNavigator(ANDROID_CHROME, 5, undefined)
    vi.resetModules()
    const installMod = await import('./installController')
    const { InstallAppButton } = await import('./InstallAppButton')
    installMod.initInstallTracking()

    const { unmount, container } = render(<InstallAppButton />)
    unmount()

    class FakeBIP extends Event {
      prompt = vi.fn(() => Promise.resolve())
      userChoice = Promise.resolve({ outcome: 'accepted' as const, platform: 'web' })
      constructor() {
        super('beforeinstallprompt', { cancelable: true })
      }
    }
    act(() => window.dispatchEvent(new FakeBIP()))

    expect(container).toBeEmptyDOMElement()
  })
})
