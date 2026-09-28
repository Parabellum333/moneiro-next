const APP_ORIGIN = 'https://moneiro.invalid'

function hasControlCharacter(value: string): boolean {
  return [...value].some((character) => {
    const code = character.charCodeAt(0)
    return code <= 0x1f || code === 0x7f
  })
}

/**
 * Accept only an internal application destination.
 *
 * Auth and onboarding redirects carry this value through browser history, so
 * it must never become an open-redirect primitive. Public routes, protocol
 * URLs, protocol-relative URLs, backslashes and control characters are all
 * rejected. URL parsing also normalizes dot segments before the `/app`
 * boundary is checked.
 */
export function safeAppReturnTo(value: unknown): string | null {
  if (
    typeof value !== 'string' ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    value.includes('\\') ||
    hasControlCharacter(value)
  ) {
    return null
  }

  try {
    const parsed = new URL(value, APP_ORIGIN)
    if (parsed.origin !== APP_ORIGIN) return null
    if (parsed.pathname !== '/app' && !parsed.pathname.startsWith('/app/')) {
      return null
    }

    return `${parsed.pathname}${parsed.search}${parsed.hash}`
  } catch {
    return null
  }
}

export function appReturnToFromState(state: unknown): string | null {
  if (!state || typeof state !== 'object') return null
  return safeAppReturnTo((state as Record<string, unknown>).returnTo)
}
