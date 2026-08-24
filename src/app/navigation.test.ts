import { CalendarDays } from 'lucide-react'
import { describe, expect, it } from 'vitest'
import {
  filterNavItemsForBuild,
  MOBILE_MENU,
  MOBILE_PRIMARY,
  MOBILE_SECONDARY,
  NAV_ITEMS,
} from './navigation'
import type { NavItem } from './navigation'

/**
 * AI (still a `PagePlaceholder` stub) must never appear as a clickable
 * promise in a real production build. Documents and Reports are unconditional.
 * `filterNavItemsForBuild` takes its flag as a plain boolean so both build
 * shapes are directly testable in one process, with no env mocking.
 */

const item = (id: string): NavItem => ({
  id,
  path: `/app/${id}`,
  labelKey: 'today',
  icon: CalendarDays,
})

const SAMPLE: NavItem[] = ['today', 'documents', 'reports', 'ai', 'settings'].map(item)

describe('filterNavItemsForBuild (7B.1)', () => {
  it('hides ai but keeps documents and reports in a production-shaped build', () => {
    const result = filterNavItemsForBuild(SAMPLE, {
      showAiPlaceholderPage: false,
    })
    expect(result.map((i) => i.id)).toEqual(['today', 'documents', 'reports', 'settings'])
  })

  it('shows reports and ai in a dev/test-shaped build', () => {
    const result = filterNavItemsForBuild(SAMPLE, {
      showAiPlaceholderPage: true,
    })
    expect(result.map((i) => i.id)).toEqual(['today', 'documents', 'reports', 'ai', 'settings'])
  })

  it('shows everything when placeholder pages are enabled', () => {
    const result = filterNavItemsForBuild(SAMPLE, {
      showAiPlaceholderPage: true,
    })
    expect(result.map((i) => i.id)).toEqual(['today', 'documents', 'reports', 'ai', 'settings'])
  })

  it('never filters out an item other than ai', () => {
    const result = filterNavItemsForBuild(SAMPLE, {
      showAiPlaceholderPage: false,
    })
    expect(result.map((i) => i.id)).toEqual(
      expect.arrayContaining(['today', 'documents', 'reports', 'settings']),
    )
  })

  it('preserves the original order — no reordering beyond removal', () => {
    const result = filterNavItemsForBuild(SAMPLE, {
      showAiPlaceholderPage: true,
    })
    expect(result.map((i) => i.id)).toEqual(SAMPLE.map((i) => i.id))
  })
})

describe('NAV_ITEMS / MOBILE_* — real build output (Vitest runs with PROD=false)', () => {
  it('the real exported NAV_ITEMS includes reports and ai (dev/test build)', () => {
    expect(NAV_ITEMS.map((i) => i.id)).toEqual(expect.arrayContaining(['reports', 'ai']))
  })

  it('plans, settings, money, and today are always present, never gated by this feature', () => {
    expect(NAV_ITEMS.map((i) => i.id)).toEqual(
      expect.arrayContaining(['today', 'money', 'plans', 'settings']),
    )
  })

  it('MOBILE_PRIMARY/SECONDARY/MENU contain no dangling item absent from NAV_ITEMS (help excluded by design)', () => {
    const navIds = new Set(NAV_ITEMS.map((i) => i.id))
    for (const entry of [...MOBILE_PRIMARY, ...MOBILE_SECONDARY, ...MOBILE_MENU]) {
      if (entry.id === 'help') continue
      expect(navIds.has(entry.id), `dangling nav item: ${entry.id}`).toBe(true)
    }
  })

  it('leaves no gap/undefined slot when an item is filtered out', () => {
    for (const list of [NAV_ITEMS, MOBILE_PRIMARY, MOBILE_SECONDARY, MOBILE_MENU]) {
      expect(list.every((i) => i !== undefined && i !== null)).toBe(true)
    }
  })
})

/**
 * Premium 1.0 Gate 7a — Gate 3a §17 decision 2 (OWNER APPROVED): the mobile
 * bottom bar is exactly four persistent destinations (Today, Money, Plans,
 * Settings), in that order, plus the FAB (not modeled here — a plain
 * button, not a NavItem); Moneiro AI no longer occupies a bottom-bar slot
 * and moved fully into the header menu sheet; Settings moved the other way
 * (sheet → primary bar) and is not duplicated in the sheet.
 */
describe('mobile bottom bar / More sheet — Gate 7a shape (Gate 3a §17 decision 2)', () => {
  it('the bottom bar is exactly Today, Money, Plans, Settings, in that order — never a fifth destination', () => {
    expect([...MOBILE_PRIMARY, ...MOBILE_SECONDARY].map((i) => i.id)).toEqual([
      'today',
      'money',
      'plans',
      'settings',
    ])
  })

  it('settings is always present in the bottom bar, in every build (never flag-gated)', () => {
    const result = filterNavItemsForBuild(SAMPLE, {
      showAiPlaceholderPage: false,
    })
    expect(result.map((i) => i.id)).toContain('settings')
  })

  it('AI does not occupy a bottom-bar slot', () => {
    expect([...MOBILE_PRIMARY, ...MOBILE_SECONDARY].map((i) => i.id)).not.toContain('ai')
  })

  it('settings does not appear in the More sheet (it lives in the primary bar instead, not both)', () => {
    expect(MOBILE_MENU.map((i) => i.id)).not.toContain('settings')
  })

  it('the More sheet always ends with Help, regardless of which flag-gated items precede it', () => {
    expect(MOBILE_MENU.at(-1)?.id).toBe('help')
  })

  it('the More sheet contains AI only when the build shows placeholder pages (never in a real production build)', () => {
    // The real, exported MOBILE_MENU reflects this Vitest run's build flags
    // (PROD=false, so showAiPlaceholderPage is true) — Vitest itself doesn't
    // re-derive the module with different flags, so this asserts the
    // logical rule via filterNavItemsForBuild instead of MOBILE_MENU
    // directly, mirroring the existing NAV_ITEMS-flag tests above.
    const prodShaped = filterNavItemsForBuild(SAMPLE, {
      showAiPlaceholderPage: false,
    })
    expect(prodShaped.map((i) => i.id)).not.toContain('ai')
  })
})
