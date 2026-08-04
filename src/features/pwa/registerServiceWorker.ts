import { registerSW } from 'virtual:pwa-register'

/**
 * Etapa 9B — the ONLY place this app ever registers a service worker
 * (`vite.config.ts`'s own `injectRegister: null` disables the plugin's
 * competing auto-injected `<script>` registration — exactly one
 * mechanism, never two). This module owns registration and exposes a
 * small, framework-agnostic state contract; it deliberately builds no UI
 * — the update-prompt/offline-ready/install-instruction components are
 * Etapa 9C's own scope (docs/pwa-architecture.md § 5.6/§ 5.7). A 9C
 * component subscribes via `subscribePwaRegistration` and, once the user
 * agrees to update, calls `applyPwaUpdate()` — never anything automatic.
 */
export interface PwaRegistrationState {
  /** A new service worker is installed and waiting — Etapa 9C prompts the user. */
  needRefresh: boolean
  /** Precaching finished; the app can run fully offline from this point on. */
  offlineReady: boolean
  /** Registration itself failed — never thrown, always surfaced here instead. */
  registerError: Error | null
}

type Listener = (state: Readonly<PwaRegistrationState>) => void

const state: PwaRegistrationState = {
  needRefresh: false,
  offlineReady: false,
  registerError: null,
}

const listeners = new Set<Listener>()

function notify(): void {
  // A fresh object each time — `state` itself is mutated in place, so
  // passing that same reference would make a React `useState(setState)`
  // consumer bail out via `Object.is` and never actually re-render
  // (discovered integrating this with Etapa 9C's UpdateBanner, which is
  // exactly such a consumer).
  const snapshot = { ...state }
  for (const listener of listeners) listener(snapshot)
}

/** Subscribes to registration-state changes; returns an unsubscribe function. Calls back immediately with the current state. */
export function subscribePwaRegistration(listener: Listener): () => void {
  listeners.add(listener)
  listener(state)
  return () => {
    listeners.delete(listener)
  }
}

let updateSw: ((reloadPage?: boolean) => Promise<void>) | null = null

/**
 * Reloads the page under the new, already-installed service worker.
 * Etapa 9C's own update UI calls this only after the user explicitly
 * agrees — never automatically, and never mid-flight of a pending
 * request (docs/pwa-architecture.md § 5.6/§ 3 threat #6).
 */
export function applyPwaUpdate(): Promise<void> {
  return updateSw ? updateSw(true) : Promise.resolve()
}

/**
 * Registers the service worker. Safe to call unconditionally at module
 * load — it is a no-op outside a production build (Vitest's jsdom has no
 * `navigator.serviceWorker`; `vite dev` never emits a service worker at
 * all, `devOptions.enabled: false` in `vite.config.ts`) and a no-op in
 * any browser without SW support.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD) return
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return

  updateSw = registerSW({
    immediate: true,
    onNeedRefresh() {
      state.needRefresh = true
      notify()
    },
    onOfflineReady() {
      state.offlineReady = true
      notify()
    },
    onRegisterError(error: unknown) {
      state.registerError = error instanceof Error ? error : new Error(String(error))
      notify()
    },
  })
}
