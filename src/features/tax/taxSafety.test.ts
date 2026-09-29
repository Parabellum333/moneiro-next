import { describe, expect, it } from 'vitest'
import en from '../../i18n/locales/en/tax'
import ro from '../../i18n/locales/ro/tax'
import {
  TAX_CONSENT_KEY,
  consentDialogProps,
  declineConsent,
  draftBannerProps,
  explainReviewState,
  grantConsent,
  readConsent,
  requiresConsent,
  resetConsent,
  type MinimalStorage,
} from './taxSafety'

/** Gate 51 — consent, labels, explanations, i18n-safe copy. */
function memoryStorage(): MinimalStorage & { dump(): Record<string, string> } {
  const data: Record<string, string> = {}
  return {
    getItem: (k) => data[k] ?? null,
    setItem: (k, v) => {
      data[k] = v
    },
    removeItem: (k) => {
      delete data[k]
    },
    dump: () => ({ ...data }),
  }
}

describe('tax consent', () => {
  it('starts unasked and blocks the organizer', () => {
    const s = memoryStorage()
    expect(readConsent(s)).toBe('unasked')
    expect(requiresConsent(s)).toBe(true)
  })

  it('grant opens, decline keeps blocking, reset returns to unasked', () => {
    const s = memoryStorage()
    grantConsent(s)
    expect(readConsent(s)).toBe('granted')
    expect(requiresConsent(s)).toBe(false)
    declineConsent(s)
    expect(readConsent(s)).toBe('declined')
    expect(requiresConsent(s)).toBe(true)
    resetConsent(s)
    expect(readConsent(s)).toBe('unasked')
  })

  it('stores exactly one versioned key', () => {
    const s = memoryStorage()
    grantConsent(s)
    expect(s.dump()).toEqual({ [TAX_CONSENT_KEY]: 'granted' })
    expect(TAX_CONSENT_KEY).toContain('.v1')
  })

  it('treats unknown stored values as unasked', () => {
    const s = memoryStorage()
    s.setItem(TAX_CONSENT_KEY, 'yes-please')
    expect(readConsent(s)).toBe('unasked')
  })
})

describe('tax labels and announcements', () => {
  it('the draft banner is a polite live region, not a blocker', () => {
    expect(draftBannerProps()).toEqual({
      role: 'status',
      titleKey: 'tax:banner.title',
      bodyKey: 'tax:banner.body',
    })
  })

  it('the consent step is an explicit dialog with both choices', () => {
    const props = consentDialogProps()
    expect(props.role).toBe('alertdialog')
    expect(props.grantKey).toBe('tax:consent.grant')
    expect(props.declineKey).toBe('tax:consent.decline')
  })
})

describe('tax explanations', () => {
  it('unknown and unopened share the not-reviewed-yet copy', () => {
    for (const state of ['unknown', 'unopened'] as const) {
      const e = explainReviewState(state, null, null)
      expect(e.titleKey).toBe('tax:explanation.unknownTitle')
      expect(e.live).toEqual({ role: 'status' })
    }
  })

  it('reviewed and overridden name notes, never legal classes', () => {
    const r = explainReviewState('reviewed', 'note', null)
    expect(r.titleKey).toBe('tax:explanation.reviewedTitle')
    const o = explainReviewState('overridden', 'note', 'because')
    expect(o.titleKey).toBe('tax:explanation.overriddenTitle')
    expect(o.params.reason).toBe('because')
  })
})

describe('tax copy is draft-safe in both locales', () => {
  const banned = ['filing instruction', 'legal conclusion', 'computed result', 'you owe', 'must pay']

  it('EN and RO carry the same keys with real translations', () => {
    const flat = (o: unknown, p = ''): string[] =>
      o !== null && typeof o === 'object'
        ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => flat(v, p ? `${p}.${k}` : k))
        : [p]
    expect(flat(ro).sort()).toEqual(flat(en).sort())
    expect(en.banner.title).not.toBe(ro.banner.title)
    expect(en.consent.body).not.toBe(ro.consent.body)
  })

  it('every string is non-empty and states the draft boundary', () => {
    const strings = (o: unknown): string[] =>
      o !== null && typeof o === 'object'
        ? Object.values(o as Record<string, unknown>).flatMap(strings)
        : [String(o)]
    for (const s of [...strings(en), ...strings(ro)]) expect(s.length).toBeGreaterThan(0)
    expect(en.banner.body.toLowerCase()).toContain('nothing')
    expect(ro.banner.body.toLowerCase()).toContain('nimic')
  })

  it('no string promises what the organizer must not do', () => {
    const strings = (o: unknown): string[] =>
      o !== null && typeof o === 'object'
        ? Object.values(o as Record<string, unknown>).flatMap(strings)
        : [String(o)]
    for (const s of strings(en)) {
      const lower = s.toLowerCase()
      for (const b of banned) {
        // The banner names the forbidden things only to deny them.
        if (s === en.banner.body) continue
        expect(lower, `"${s}" contains "${b}"`).not.toContain(b)
      }
    }
  })
})
