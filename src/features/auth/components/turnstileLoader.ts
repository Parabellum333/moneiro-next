/**
 * Loads the official Cloudflare Turnstile script at most once per page load.
 * Split out of TurnstileWidget.tsx so the component file only exports the
 * component (keeps Fast Refresh happy) and so the module-level singleton
 * state has one clear owner.
 */

export const TURNSTILE_SCRIPT_ORIGIN = 'https://challenges.cloudflare.com/turnstile/v0/api.js'
const SCRIPT_SRC = `${TURNSTILE_SCRIPT_ORIGIN}?render=explicit`

export interface TurnstileRenderOptions {
  sitekey: string
  callback: (token: string) => void
  'error-callback': () => void
  'expired-callback': () => void
  theme?: 'auto' | 'light' | 'dark'
}

export interface TurnstileGlobal {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string
  reset: (widgetId: string) => void
  remove: (widgetId: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileGlobal
  }
}

let scriptLoadPromise: Promise<void> | null = null

export function loadTurnstileScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve()
  if (!scriptLoadPromise) {
    scriptLoadPromise = new Promise<void>((resolve, reject) => {
      const existing = document.head.querySelector<HTMLScriptElement>(
        `script[src^="${TURNSTILE_SCRIPT_ORIGIN}"]`,
      )
      const script = existing ?? document.createElement('script')
      script.addEventListener('load', () => resolve(), { once: true })
      script.addEventListener(
        'error',
        () => reject(new Error('Turnstile script failed to load')),
        { once: true },
      )
      if (!existing) {
        script.src = SCRIPT_SRC
        script.async = true
        script.defer = true
        document.head.appendChild(script)
      }
    })
  }
  return scriptLoadPromise
}

/** Test-only seam: clears the module-level script cache between test cases. */
export function resetTurnstileLoaderForTests(): void {
  scriptLoadPromise = null
  delete window.turnstile
}
