import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computeIsIOS, computeIsStandalone } from './installController'

/**
 * Etapa 9C — mirrors registerServiceWorker.test.ts's own pattern: pure
 * detection logic is tested directly (no globals/module-reset needed);
 * the module-singleton event/state behavior (canInstall/appinstalled/
 * promptInstall) is tested via `vi.resetModules()` + a dynamic import per
 * test, so each test starts from a genuinely fresh module (no captured
 * event or state leaking from a previous test — the same reason
 * registerServiceWorker.test.ts resets between tests instead of reusing
 * one shared module instance).
 */

describe('computeIsIOS — pure, explicit inputs', () => {
  it('true for iPhone', () => {
    expect(computeIsIOS({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)', maxTouchPoints: 5 })).toBe(true)
  })
  it('true for iPad', () => {
    expect(computeIsIOS({ userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0)', maxTouchPoints: 5 })).toBe(true)
  })
  it('true for iPadOS reporting as Macintosh with touch points', () => {
    expect(
      computeIsIOS({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 }),
    ).toBe(true)
  })
  it('false for a real Mac (Macintosh UA, no touch points)', () => {
    expect(
      computeIsIOS({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 }),
    ).toBe(false)
  })
  it('false for Android', () => {
    expect(computeIsIOS({ userAgent: 'Mozilla/5.0 (Linux; Android 14)', maxTouchPoints: 5 })).toBe(false)
  })
  it('false for desktop Chrome/Windows', () => {
    expect(computeIsIOS({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', maxTouchPoints: 0 })).toBe(false)
  })
})

describe('computeIsStandalone — pure, explicit inputs', () => {
  it('true when matchMedia display-mode:standalone matches', () => {
    expect(
      computeIsStandalone({ matchMedia: () => ({ matches: true }) as MediaQueryList }, {}),
    ).toBe(true)
  })
  it('true when navigator.standalone is true (iOS Safari)', () => {
    expect(computeIsStandalone({ matchMedia: () => ({ matches: false }) as MediaQueryList }, { standalone: true })).toBe(
      true,
    )
  })
  it('false in a normal browser tab', () => {
    expect(computeIsStandalone({ matchMedia: () => ({ matches: false }) as MediaQueryList }, {})).toBe(false)
  })
})

class FakeBeforeInstallPromptEvent extends Event {
  outcome: 'accepted' | 'dismissed'
  prompt = vi.fn(() => Promise.resolve())
  constructor(outcome: 'accepted' | 'dismissed' = 'accepted') {
    super('beforeinstallprompt', { cancelable: true })
    this.outcome = outcome
  }
  get userChoice() {
    return Promise.resolve({ outcome: this.outcome, platform: 'web' })
  }
}

async function freshModule() {
  vi.resetModules()
  return import('./installController')
}

describe('initInstallTracking — beforeinstallprompt/appinstalled (points 1/2/6/18)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('point 1 — no beforeinstallprompt fired: canInstall stays false', async () => {
    const mod = await freshModule()
    mod.initInstallTracking()
    expect(mod.getInstallSnapshot().canInstall).toBe(false)
  })

  it('point 2 — a captured beforeinstallprompt flips canInstall to true and notifies subscribers', async () => {
    const mod = await freshModule()
    mod.initInstallTracking()
    const listener = vi.fn()
    mod.subscribeInstallState(listener)
    listener.mockClear()

    const event = new FakeBeforeInstallPromptEvent()
    const preventDefault = vi.spyOn(event, 'preventDefault')
    window.dispatchEvent(event)

    expect(preventDefault).toHaveBeenCalled()
    expect(mod.getInstallSnapshot().canInstall).toBe(true)
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ canInstall: true }))
  })

  it('the captured event is never written to localStorage/sessionStorage', async () => {
    const mod = await freshModule()
    mod.initInstallTracking()
    const before = JSON.stringify(localStorage)
    window.dispatchEvent(new FakeBeforeInstallPromptEvent())
    expect(JSON.stringify(localStorage)).toBe(before)
    expect(JSON.stringify(sessionStorage)).toBe('{}')
  })

  it('point 6 — appinstalled flips installed to true and canInstall back to false', async () => {
    const mod = await freshModule()
    mod.initInstallTracking()
    window.dispatchEvent(new FakeBeforeInstallPromptEvent())
    expect(mod.getInstallSnapshot().canInstall).toBe(true)

    window.dispatchEvent(new Event('appinstalled'))

    const snapshot = mod.getInstallSnapshot()
    expect(snapshot.installed).toBe(true)
    expect(snapshot.canInstall).toBe(false)
  })

  it('is idempotent — calling initInstallTracking twice registers the listener once', async () => {
    const mod = await freshModule()
    const addSpy = vi.spyOn(window, 'addEventListener')
    mod.initInstallTracking()
    mod.initInstallTracking()
    const bipCalls = addSpy.mock.calls.filter((c) => (c[0] as string) === 'beforeinstallprompt')
    expect(bipCalls.length).toBe(1)
    addSpy.mockRestore()
  })

  it('point 18 — unsubscribe stops further notifications', async () => {
    const mod = await freshModule()
    mod.initInstallTracking()
    const listener = vi.fn()
    const unsubscribe = mod.subscribeInstallState(listener)
    listener.mockClear()
    unsubscribe()

    window.dispatchEvent(new FakeBeforeInstallPromptEvent())

    expect(listener).not.toHaveBeenCalled()
  })
})

describe('promptInstall — accepted/dismissed/double-click guard (points 4/5/7)', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('point 4 — accepted: resolves "accepted", records lastOutcome, clears canInstall', async () => {
    const mod = await freshModule()
    mod.initInstallTracking()
    window.dispatchEvent(new FakeBeforeInstallPromptEvent('accepted'))

    const outcome = await mod.promptInstall()

    expect(outcome).toBe('accepted')
    expect(mod.getInstallSnapshot().lastOutcome).toBe('accepted')
    expect(mod.getInstallSnapshot().canInstall).toBe(false)
  })

  it('point 5 — dismissed: resolves "dismissed", records lastOutcome', async () => {
    const mod = await freshModule()
    mod.initInstallTracking()
    window.dispatchEvent(new FakeBeforeInstallPromptEvent('dismissed'))

    const outcome = await mod.promptInstall()

    expect(outcome).toBe('dismissed')
    expect(mod.getInstallSnapshot().lastOutcome).toBe('dismissed')
  })

  it('resolves "unavailable" and never throws when there is nothing to prompt', async () => {
    const mod = await freshModule()
    mod.initInstallTracking()
    await expect(mod.promptInstall()).resolves.toBe('unavailable')
  })

  it('point 7 — a second concurrent call while one is pending is a no-op ("unavailable"), preventing a duplicate prompt', async () => {
    const mod = await freshModule()
    mod.initInstallTracking()
    const event = new FakeBeforeInstallPromptEvent('accepted')
    window.dispatchEvent(event)

    const first = mod.promptInstall()
    const second = mod.promptInstall()

    const [firstOutcome, secondOutcome] = await Promise.all([first, second])
    expect(secondOutcome).toBe('unavailable')
    expect(firstOutcome).toBe('accepted')
    expect(event.prompt).toHaveBeenCalledTimes(1)
  })

  it('promptPending is true only while the real prompt() is in flight', async () => {
    const mod = await freshModule()
    mod.initInstallTracking()
    window.dispatchEvent(new FakeBeforeInstallPromptEvent('accepted'))
    expect(mod.getInstallSnapshot().promptPending).toBe(false)

    const p = mod.promptInstall()
    // synchronously, before the microtask queue drains, the flag is already set
    expect(mod.getInstallSnapshot().promptPending).toBe(true)
    await p
    expect(mod.getInstallSnapshot().promptPending).toBe(false)
  })
})
