import { describe, expect, it } from 'vitest'
import { HIDEABLE_PLANS_TABS, readHiddenTabs, visibleTabs, writeHiddenTabs } from './plansTabs'
import type { PlansTab } from './plansTabs'

/** Track C, CI-C8 — Plans tab visibility preference. */

const memory = () => {
  const data = new Map<string, string>()
  return { data, storage: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) } }
}

describe('Plans tab visibility', () => {
  it('never lets Overview or Calendar be hidden', () => {
    expect(HIDEABLE_PLANS_TABS).not.toContain('overview')
    expect(HIDEABLE_PLANS_TABS).not.toContain('calendar')
  })

  it('round-trips hidden tabs per household and drops unknown values', () => {
    const { data, storage } = memory()
    writeHiddenTabs('h1', new Set<PlansTab>(['debts', 'savings']), storage)
    expect([...readHiddenTabs('h1', storage)].sort()).toEqual(['debts', 'savings'])
    data.set('moneiro.plans-hidden-tabs.v1.h2', JSON.stringify(['overview', 'debts', 'nope']))
    expect([...readHiddenTabs('h2', storage)]).toEqual(['debts'])
    data.set('moneiro.plans-hidden-tabs.v1.h3', 'broken')
    expect(readHiddenTabs('h3', storage).size).toBe(0)
    expect(readHiddenTabs(null, storage).size).toBe(0)
  })

  it('hides chosen tabs but always keeps the one a link opened', () => {
    const hidden = new Set<PlansTab>(['debts', 'savings'])
    expect(visibleTabs(hidden, 'overview')).toEqual(['overview', 'calendar', 'recurring', 'budget', 'goals'])
    expect(visibleTabs(hidden, 'debts')).toEqual(['overview', 'calendar', 'recurring', 'budget', 'debts', 'goals'])
  })
})
