import { describe, expect, it } from 'vitest'
import { activeTravel, readTravel, validateTravel, writeTravel } from './travelMode'

/** Track C, CI-C7 — travel mode state. */

const memory = () => {
  const data = new Map<string, string>()
  return {
    data,
    storage: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    },
  }
}

describe('travel mode', () => {
  it('validates a trip: normalized tag, ISO currency, return date not in the past', () => {
    expect(validateTravel({ tag: ' #Roma 2026 ', currency: 'EUR', accountId: 'eur', until: '2026-10-20' }, '2026-10-10')).toEqual({
      tag: 'roma-2026',
      currency: 'EUR',
      accountId: 'eur',
      until: '2026-10-20',
    })
    expect(validateTravel({ tag: '  ', currency: 'EUR', accountId: null, until: '2026-10-20' }, '2026-10-10')).toBeNull()
    expect(validateTravel({ tag: 'x', currency: 'eur', accountId: null, until: '2026-10-20' }, '2026-10-10')).toBeNull()
    expect(validateTravel({ tag: 'x', currency: 'EUR', accountId: null, until: '2026-10-09' }, '2026-10-10')).toBeNull()
  })

  it('is active through the return day and ends by itself after it', () => {
    const trip = { tag: 'roma', currency: 'EUR', accountId: null, until: '2026-10-20' }
    expect(activeTravel(trip, '2026-10-20')).toBe(trip)
    expect(activeTravel(trip, '2026-10-21')).toBeNull()
    expect(activeTravel(null, '2026-10-10')).toBeNull()
  })

  it('round-trips through storage, clears, and survives bad data', () => {
    const { data, storage } = memory()
    const trip = { tag: 'roma', currency: 'EUR', accountId: 'eur', until: '2026-10-20' }
    writeTravel(trip, storage)
    expect(readTravel(storage)).toEqual(trip)
    writeTravel(null, storage)
    expect(readTravel(storage)).toBeNull()
    data.set('moneiro.travel-mode.v1', '{"tag":1}')
    expect(readTravel(storage)).toBeNull()
    expect(readTravel(null)).toBeNull()
  })
})
