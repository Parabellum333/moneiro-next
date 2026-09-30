import { describe, expect, it } from 'vitest'
import {
  MOBILE_MENU,
  MOBILE_PRIMARY,
  MOBILE_SECONDARY,
  NAV_ITEMS,
} from './navigation'

describe('application navigation — completed product surfaces', () => {
  it('keeps the locked seven-item desktop order with Moneiro AI always present', () => {
    expect(NAV_ITEMS.map((item) => item.id)).toEqual([
      'today',
      'money',
      'plans',
      'documents',
      'reports',
      'ai',
      'settings',
    ])
  })

  it('keeps exactly Today, Money, Plans and Settings in the mobile bottom bar', () => {
    expect([...MOBILE_PRIMARY, ...MOBILE_SECONDARY].map((item) => item.id)).toEqual(
      ['today', 'money', 'plans', 'settings'],
    )
  })

  it('keeps Documents, Reports, Moneiro AI and Help in the mobile More sheet', () => {
    expect(MOBILE_MENU.map((item) => item.id)).toEqual([
      'documents',
      'reports',
      'ai',
      'help',
    ])
  })

  it('contains no dangling mobile destination outside the desktop set except Help', () => {
    const navIds = new Set(NAV_ITEMS.map((item) => item.id))
    for (const entry of [...MOBILE_PRIMARY, ...MOBILE_SECONDARY, ...MOBILE_MENU]) {
      if (entry.id !== 'help') expect(navIds.has(entry.id)).toBe(true)
    }
  })

  it('never places Moneiro AI in the persistent mobile bottom bar', () => {
    expect(
      [...MOBILE_PRIMARY, ...MOBILE_SECONDARY].map((item) => item.id),
    ).not.toContain('ai')
    expect(MOBILE_MENU.map((item) => item.id)).toContain('ai')
  })
})
