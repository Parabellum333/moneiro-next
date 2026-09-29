import type { TaxReviewState } from './taxFramework'

/**
 * Gate 51 — organizer safety surface: consent, draft labels, explanations.
 *
 * Pure by construction: no network, no database, no advice. Copy lives in
 * the `tax:` i18n namespace (EN/RO); this module only names keys, tracks the
 * consent decision, and shapes screen-reader props. Jurisdictional content
 * stays AWAITING_OWNER_LEGAL.
 */

export const TAX_CONSENT_KEY = 'moneiro.tax-organizer-consent.v1'

export type TaxConsent = 'unasked' | 'granted' | 'declined'

export interface MinimalStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export function readConsent(storage: MinimalStorage): TaxConsent {
  const raw = storage.getItem(TAX_CONSENT_KEY)
  if (raw === 'granted' || raw === 'declined') return raw
  return 'unasked'
}

export function grantConsent(storage: MinimalStorage): void {
  storage.setItem(TAX_CONSENT_KEY, 'granted')
}

export function declineConsent(storage: MinimalStorage): void {
  storage.setItem(TAX_CONSENT_KEY, 'declined')
}

export function resetConsent(storage: MinimalStorage): void {
  storage.removeItem(TAX_CONSENT_KEY)
}

export function requiresConsent(storage: MinimalStorage): boolean {
  return readConsent(storage) !== 'granted'
}

/** Draft banner contract: polite live region, never a blocking dialog. */
export function draftBannerProps(): { role: 'status'; titleKey: string; bodyKey: string } {
  return { role: 'status', titleKey: 'tax:banner.title', bodyKey: 'tax:banner.body' }
}

/** Consent dialog contract: explicit choice before the organizer opens. */
export function consentDialogProps(): {
  role: 'alertdialog'
  titleKey: string
  bodyKey: string
  grantKey: string
  declineKey: string
} {
  return {
    role: 'alertdialog',
    titleKey: 'tax:consent.title',
    bodyKey: 'tax:consent.body',
    grantKey: 'tax:consent.grant',
    declineKey: 'tax:consent.decline',
  }
}

export interface ReviewExplanation {
  titleKey: string
  bodyKey: string
  params: Record<string, string>
  live: { role: 'status' }
}

/** Explains a stored review state. Unknown (or never opened) is the default. */
export function explainReviewState(
  state: TaxReviewState | 'unopened',
  label: string | null,
  reason: string | null,
): ReviewExplanation {
  const live = { role: 'status' } as const
  if (state === 'reviewed') {
    return {
      titleKey: 'tax:explanation.reviewedTitle',
      bodyKey: 'tax:explanation.reviewedBody',
      params: { label: label ?? '' },
      live,
    }
  }
  if (state === 'overridden') {
    return {
      titleKey: 'tax:explanation.overriddenTitle',
      bodyKey: 'tax:explanation.overriddenBody',
      params: { label: label ?? '', reason: reason ?? '' },
      live,
    }
  }
  return {
    titleKey: 'tax:explanation.unknownTitle',
    bodyKey: 'tax:explanation.unknownBody',
    params: {},
    live,
  }
}
