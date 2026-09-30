import { describe, expect, it } from 'vitest'
import {
  AI_CONSENT_KEY_PREFIX,
  AI_CONTEXT_ALLOWLIST,
  aiAllowed,
  clearAiConsent,
  declineAiConsent,
  grantAiConsent,
  pickAllowedFields,
  readAiConsent,
  redactForAi,
  type MinimalStorage,
} from './aiConsent'

/** Gate 53 — opt-in boundaries, allowlists, redaction, local deletion. */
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

describe('ai consent boundaries', () => {
  it('each surface starts unasked and stays blocked', () => {
    const s = memoryStorage()
    expect(readAiConsent(s, 'insights')).toBe('unasked')
    expect(readAiConsent(s, 'explanations')).toBe('unasked')
    expect(aiAllowed(s, 'insights')).toBe(false)
  })

  it('grant and decline are per-surface and independent', () => {
    const s = memoryStorage()
    grantAiConsent(s, 'insights')
    expect(aiAllowed(s, 'insights')).toBe(true)
    expect(aiAllowed(s, 'explanations')).toBe(false)
    declineAiConsent(s, 'explanations')
    expect(readAiConsent(s, 'explanations')).toBe('declined')
  })

  it('unknown stored values fail closed to unasked', () => {
    const s = memoryStorage()
    s.setItem(`${AI_CONSENT_KEY_PREFIX}insights`, 'yes')
    expect(readAiConsent(s, 'insights')).toBe('unasked')
  })

  it('local deletion removes every AI consent key', () => {
    const s = memoryStorage()
    grantAiConsent(s, 'insights')
    grantAiConsent(s, 'explanations')
    expect(s.dump()).toEqual({
      [`${AI_CONSENT_KEY_PREFIX}insights`]: 'granted',
      [`${AI_CONSENT_KEY_PREFIX}explanations`]: 'granted',
    })
    clearAiConsent(s)
    expect(s.dump()).toEqual({})
    expect(aiAllowed(s, 'insights')).toBe(false)
  })
})

describe('ai field allowlist', () => {
  it('keeps exactly the allowlisted fields', () => {
    expect([...AI_CONTEXT_ALLOWLIST].sort()).toEqual(
      ['explanationCode', 'facts', 'kind', 'question', 'sourceId', 'text', 'uncertainties'].sort(),
    )
    const picked = pickAllowedFields({
      sourceId: 'a',
      text: 't',
      merchant: 'Shop',
      email: 'a@b.test',
      amount: '10.0000',
    })
    expect(picked).toEqual({ sourceId: 'a', text: 't' })
  })
})

describe('ai redaction', () => {
  it('redacts emails and counts them', () => {
    const r = redactForAi('wrote to maria@example.test about this')
    expect(r.text).toBe('wrote to [redacted-email] about this')
    expect(r.redactions).toBe(1)
  })

  it('redacts long digit runs but keeps short amounts', () => {
    const card = redactForAi('card 4111 1111 1111 1111 charged')
    expect(card.text).toBe('card [redacted-digits] charged')
    expect(card.redactions).toBe(1)
    const amount = redactForAi('total 1,234.56 MDL')
    expect(amount.text).toBe('total 1,234.56 MDL')
    expect(amount.redactions).toBe(0)
  })

  it('leaves plain text untouched', () => {
    const r = redactForAi('Safe to spend is computed by the planner')
    expect(r).toEqual({ text: 'Safe to spend is computed by the planner', redactions: 0 })
  })
})
