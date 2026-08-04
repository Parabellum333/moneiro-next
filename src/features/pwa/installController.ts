/**
 * Etapa 9C — Android/Chromium/desktop install-prompt controller and iOS
 * detection. Mirrors registerServiceWorker.ts's own module-singleton
 * pub/sub shape (one source of truth, subscribe/notify, no second state
 * container elsewhere). The captured `beforeinstallprompt` event lives ONLY
 * in this module's memory — never written to localStorage/sessionStorage —
 * so it cannot survive a reload (matching the browser's own rule: a captured
 * prompt event is usable exactly once, then it's gone regardless).
 */

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[]
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
  prompt(): Promise<void>
}

export interface InstallState {
  /** A captured, not-yet-used `beforeinstallprompt` event is available. */
  canInstall: boolean
  /** The app is already installed (browser `appinstalled` fired, or the
   *  session started already running standalone). */
  installed: boolean
  /** iOS/iPadOS, where `beforeinstallprompt` structurally does not exist —
   *  manual "Add to Home Screen" instructions are the only path. */
  isIOS: boolean
  /** True only while `prompt()` is awaiting the user's real choice — guards
   *  against a double-click firing a second, invalid `prompt()` call. */
  promptPending: boolean
  lastOutcome: 'accepted' | 'dismissed' | null
}

type Listener = (state: Readonly<InstallState>) => void

/** Pure — takes explicit inputs so this is directly unit-testable without
 *  stubbing globals or resetting modules. iPadOS 13+ reports itself as
 *  "Macintosh" with touch support — the standard way to distinguish it
 *  from a real Mac (no other legitimate Mac has touch points). */
export function computeIsIOS(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'>): boolean {
  const ua = nav.userAgent
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && nav.maxTouchPoints > 1)
}

/** Pure — same reasoning as computeIsIOS above. */
export function computeIsStandalone(
  win: Pick<Window, 'matchMedia'> | undefined,
  nav: { standalone?: boolean },
): boolean {
  return win?.matchMedia?.('(display-mode: standalone)').matches === true || nav.standalone === true
}

const state: InstallState = {
  canInstall: false,
  installed:
    typeof window !== 'undefined' && typeof navigator !== 'undefined'
      ? computeIsStandalone(window, navigator as Navigator & { standalone?: boolean })
      : false,
  isIOS: typeof navigator !== 'undefined' ? computeIsIOS(navigator) : false,
  promptPending: false,
  lastOutcome: null,
}

const listeners = new Set<Listener>()

function notify(): void {
  // A fresh object each time — see registerServiceWorker.ts's own notify()
  // for why (a React useState consumer would otherwise bail out via
  // `Object.is` against the same mutated reference and never re-render).
  const snapshot = { ...state }
  for (const listener of listeners) listener(snapshot)
}

/** Subscribes to install-state changes; returns an unsubscribe function.
 *  Calls back immediately with the current state (same shape as
 *  subscribePwaRegistration in registerServiceWorker.ts). */
export function subscribeInstallState(listener: Listener): () => void {
  listeners.add(listener)
  listener(state)
  return () => {
    listeners.delete(listener)
  }
}

/** A synchronous snapshot of the current state — for a hook's initial
 *  render, before its subscription effect has run. */
export function getInstallSnapshot(): Readonly<InstallState> {
  return state
}

let deferredEvent: BeforeInstallPromptEvent | null = null

/**
 * Shows the real, native install prompt — must be called from within a
 * user gesture (a click handler), never on a timer or on mount. No-ops
 * (never throws) if no prompt is currently available, or if one is already
 * in flight (the double-click/duplicate-prompt guard). Resolves with the
 * real outcome, or `'unavailable'` when there was nothing to prompt.
 */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (state.promptPending) return 'unavailable'
  const event = deferredEvent
  if (!event) return 'unavailable'

  state.promptPending = true
  notify()
  try {
    await event.prompt()
    const { outcome } = await event.userChoice
    state.lastOutcome = outcome
    // A captured prompt event is single-use by platform contract — discard
    // it either way so a second click can only ever no-op via the `!event`
    // branch above, never replay a stale prompt.
    deferredEvent = null
    state.canInstall = false
    return outcome
  } finally {
    state.promptPending = false
    notify()
  }
}

let initialized = false

/**
 * Wires the two real browser events this controller reacts to. Safe to
 * call unconditionally (matches registerServiceWorker's own "safe no-op"
 * contract) and safe to call more than once (idempotent) — main.tsx calls
 * it once at module load, tests call it explicitly after resetting modules.
 */
export function initInstallTracking(): void {
  if (initialized) return
  if (typeof window === 'undefined') return
  initialized = true

  window.addEventListener('beforeinstallprompt', (event) => {
    // Suppresses the browser's own mini-infobar — this app shows its own,
    // deliberately-placed CTA instead (docs/pwa-architecture.md § 5.7).
    event.preventDefault()
    deferredEvent = event as BeforeInstallPromptEvent
    state.canInstall = true
    state.installed = false
    notify()
  })

  window.addEventListener('appinstalled', () => {
    state.installed = true
    state.canInstall = false
    deferredEvent = null
    notify()
  })
}
