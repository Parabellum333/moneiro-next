/**
 * Gate 53 — AI consent, field allowlist, and redaction.
 *
 * Pure by construction: no network, no telemetry, no storage of content.
 * Consent is an explicit per-surface decision (unasked/granted/declined)
 * under versioned keys. Only allowlisted fields may enter an adapter
 * context; free text is redacted for emails and long digit runs before it
 * crosses. Local deletion removes every AI consent key.
 */

export const AI_CONSENT_KEY_PREFIX = 'moneiro.ai-consent.v1.'

export type AiSurface = 'insights' | 'explanations'

export type AiConsent = 'unasked' | 'granted' | 'declined'

export interface MinimalStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

const SURFACES: readonly AiSurface[] = ['insights', 'explanations']

function keyFor(surface: AiSurface): string {
  return `${AI_CONSENT_KEY_PREFIX}${surface}`
}

export function readAiConsent(storage: MinimalStorage, surface: AiSurface): AiConsent {
  const raw = storage.getItem(keyFor(surface))
  if (raw === 'granted' || raw === 'declined') return raw
  return 'unasked'
}

export function grantAiConsent(storage: MinimalStorage, surface: AiSurface): void {
  storage.setItem(keyFor(surface), 'granted')
}

export function declineAiConsent(storage: MinimalStorage, surface: AiSurface): void {
  storage.setItem(keyFor(surface), 'declined')
}

/** Local deletion: every AI consent key is removed, nothing is retained. */
export function clearAiConsent(storage: MinimalStorage): void {
  for (const surface of SURFACES) storage.removeItem(keyFor(surface))
}

export function aiAllowed(storage: MinimalStorage, surface: AiSurface): boolean {
  return readAiConsent(storage, surface) === 'granted'
}

/**
 * Exact field allowlist for adapter context payloads. Anything not named
 * here never crosses, even if a caller supplies it.
 */
export const AI_CONTEXT_ALLOWLIST = [
  'sourceId',
  'kind',
  'text',
  'question',
  'explanationCode',
  'facts',
  'uncertainties',
] as const

export type AiAllowedField = (typeof AI_CONTEXT_ALLOWLIST)[number]

export function pickAllowedFields(
  record: Record<string, unknown>,
): Partial<Record<AiAllowedField, unknown>> {
  const out: Partial<Record<AiAllowedField, unknown>> = {}
  for (const field of AI_CONTEXT_ALLOWLIST) {
    if (field in record) out[field] = record[field]
  }
  return out
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
const LONG_DIGITS = /\d(?:[\d .-]{10,}\d)/g

/** Redacts emails and long digit runs (card/account/phone-like sequences). */
export function redactForAi(text: string): { text: string; redactions: number } {
  let redactions = 0
  const out = text
    .replace(EMAIL, () => {
      redactions += 1
      return '[redacted-email]'
    })
    .replace(LONG_DIGITS, () => {
      redactions += 1
      return '[redacted-digits]'
    })
  return { text: out, redactions }
}
