import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { SavingsGoalView } from '../model'
import type { EssentialSpendState } from '../useEssentialSpend'

/**
 * Premium 1.0 Gate 9b-e-d-b.1 — the PRESENTATION contract of the emergency
 * fund panel, asserted with the REAL formatters.
 *
 * `EmergencyFundPanel.test.tsx` stubs `formatMoney` so it can assert which
 * currency each figure was labelled with. That stub is exactly what let two
 * presentation defects through, so this file does the opposite: nothing that
 * formats is mocked, and the assertions are about what a reader actually sees.
 *
 *   F-9b-e-d-1 — a raw `YYYY-MM-DD` was printed for the window. That is a
 *                storage format, not a date.
 *   F-9b-e-d-3 — "Luni acoperite 2.1429": four decimals, and a `.` separator
 *                in a Romanian UI.
 *   F-9b-e-d-4 — the manual field never said which currency it wanted.
 *
 * The translation stub returns the key followed by the interpolated VALUES, so
 * an assertion about a rendered date or amount is an assertion about the value
 * the component computed and handed to i18next — which is precisely where each
 * of these defects lived.
 */
const language = { current: 'ro' }

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => {
      if (!options) return key
      const values = Object.entries(options)
        .filter(([k]) => k !== 'count')
        .map(([, v]) => String(v))
      return values.length > 0 ? `${key} ${values.join(' ')}` : key
    },
    i18n: { get language() { return language.current } },
  }),
}))

import { EmergencyFundView } from './EmergencyFundView'

const CATEGORIES = [
  { id: 'c1', key: null, name: 'Alimente', kind: 'expense', is_default: false, is_essential: true, is_archived: false },
] as const

const goal = (over: Partial<SavingsGoalView> = {}): SavingsGoalView => ({
  id: 'g1', household_id: 'hh', title: 'Fond', goal_type: 'emergency_fund',
  currency: 'RON', target_amount: '30000', target_date: null, priority: 'high',
  funding_mode: 'virtual_reserve', linked_account_id: null, status: 'active',
  include_in_safe_to_spend: false, emergency_months: 6, note: null,
  ...over,
})

const WINDOW = { since: '2026-05-20', until: '2026-08-19', months: 3 }

function state(over: Partial<EssentialSpendState> = {}): EssentialSpendState {
  return {
    data: {
      baseCurrency: 'RON',
      clearedTotal: '12600.0000',
      pendingTotal: '0.0000',
      clearedCount: 187,
      pendingCount: 0,
      unconvertedCount: 0,
      since: WINDOW.since,
      until: WINDOW.until,
    },
    window: WINDOW,
    isLoading: false,
    isError: false,
    isStaleError: false,
    error: null,
    refetch: () => undefined,
    ...over,
  }
}

function renderView(over: { goal?: SavingsGoalView; current?: string; canWrite?: boolean; spend?: EssentialSpendState } = {}) {
  return render(
    <EmergencyFundView
      goal={over.goal ?? goal()}
      current={over.current ?? '9000'}
      canWrite={over.canWrite ?? true}
      spend={over.spend ?? state()}
      categories={[...CATEGORIES]}
      onToggleEssential={() => undefined}
    />,
  )
}

/** Every piece of text a reader can actually see in the panel. */
function visibleText(): string {
  return document.body.textContent ?? ''
}

function fieldText(field: string): string {
  return document.querySelector(`[data-emergency-field="${field}"]`)?.textContent ?? ''
}

const ISO_DATE = /\d{4}-\d{2}-\d{2}/

describe('EmergencyFundView — presentation', () => {
  beforeEach(() => {
    language.current = 'ro'
  })

  describe('F-9b-e-d-1 — no raw ISO date reaches the screen', () => {
    it('renders no YYYY-MM-DD anywhere in the visible text (ro)', () => {
      renderView()
      expect(visibleText()).not.toMatch(ISO_DATE)
    })

    it('renders no YYYY-MM-DD anywhere in the visible text (en)', () => {
      language.current = 'en'
      renderView()
      expect(visibleText()).not.toMatch(ISO_DATE)
    })

    it.each([
      ['loading', { data: null, isLoading: true }],
      ['first-load error', { data: null, isError: true }],
      ['stale error', { isStaleError: true }],
      ['insufficient history', { data: { ...state().data!, clearedTotal: '0.0000', clearedCount: 0 } }],
    ])('renders no YYYY-MM-DD in the %s state either', (_name, over) => {
      renderView({ spend: state(over as Partial<EssentialSpendState>) })
      expect(visibleText()).not.toMatch(ISO_DATE)
    })

    it('renders no YYYY-MM-DD when the goal currency is incompatible', () => {
      renderView({ goal: goal({ currency: 'EUR' }), current: '4000' })
      expect(visibleText()).not.toMatch(ISO_DATE)
    })

    it('shows the window as real Romanian dates', () => {
      renderView()
      const window = fieldText('window')
      expect(window).toContain('20 mai 2026')
      expect(window).toContain('19 august 2026')
    })

    it('shows the window as real English dates', () => {
      language.current = 'en'
      renderView()
      const window = fieldText('window')
      expect(window).toContain('May 20, 2026')
      expect(window).toContain('August 19, 2026')
    })

    it('renders the stored day, never the day before it', () => {
      // A `new Date('2026-05-20')` parse west of Greenwich lands on the 19th.
      // `formatIsoDate` pins to UTC, so this cannot drift.
      renderView({ spend: state({ data: { ...state().data!, since: '2026-01-01', until: '2026-12-31' } }) })
      const window = fieldText('window')
      expect(window).toContain('1 ianuarie 2026')
      expect(window).toContain('31 decembrie 2026')
    })

    it('leaves the ISO values themselves untouched in the data layer', () => {
      const spend = state()
      renderView({ spend })
      // The contract with SQL is unchanged: display is a transform, not a
      // rewrite of what was queried.
      expect(spend.data!.since).toBe('2026-05-20')
      expect(spend.window.until).toBe('2026-08-19')
    })
  })

  describe('F-9b-e-d-3 — months covered is a readable number', () => {
    it('shows at most two decimals with a Romanian separator', () => {
      // 12600 / 3 = 4200 monthly; 9000 / 4200 = 2.1429 exactly at scale 4.
      renderView()
      expect(fieldText('monthsCovered')).toBe('2,14')
    })

    it('shows at most two decimals with an English separator', () => {
      language.current = 'en'
      renderView()
      expect(fieldText('monthsCovered')).toBe('2.14')
    })

    it('drops the fraction for a whole number of months', () => {
      // 8400 / 4200 = exactly 2.
      renderView({ current: '8400' })
      expect(fieldText('monthsCovered')).toBe('2')
    })

    it('shows zero as zero, not 0.0000', () => {
      renderView({ current: '0' })
      expect(fieldText('monthsCovered')).toBe('0')
    })

    it('keeps a single decimal single', () => {
      // 4620 / 4200 = 1.1
      renderView({ current: '4620' })
      expect(fieldText('monthsCovered')).toBe('1,1')
    })

    it('never prints the scale-4 form', () => {
      renderView()
      expect(visibleText()).not.toContain('2.1429')
      expect(visibleText()).not.toContain('2,1429')
    })
  })

  describe('F-9b-e-d-4 — the manual field names its currency', () => {
    it('puts the base currency in the accessible name', () => {
      renderView()
      const input = screen.getByLabelText(/manualLabelCurrency RON/)
      expect(input).toBeTruthy()
      expect(input.getAttribute('data-emergency-manual-currency')).toBe('RON')
    })

    it('names the HOUSEHOLD base currency for a legacy goal in another currency', () => {
      // The goal is EUR, the household is RON. The manual figure feeds the
      // essential-spend maths, which is RON — so the field must say RON.
      renderView({ goal: goal({ currency: 'EUR' }), current: '4000' })
      const input = screen.getByLabelText(/manualLabelCurrency RON/)
      expect(input.getAttribute('data-emergency-manual-currency')).toBe('RON')
      expect(screen.queryByLabelText(/manualLabelCurrency EUR/)).toBeNull()
    })

    it('still computes no cross-currency figure while naming the currency', () => {
      renderView({ goal: goal({ currency: 'EUR' }), current: '4000' })
      expect(document.querySelector('[data-emergency-field="deficit"]')).toBeNull()
      expect(document.querySelector('[data-emergency-field="monthsCovered"]')).toBeNull()
    })

    it('falls back to the plain label when no base currency is known yet', () => {
      renderView({ spend: state({ data: null, isLoading: true }) })
      expect(screen.getByLabelText('savings:emergency.manualLabel')).toBeTruthy()
    })

    it('offers no manual field at all to a read-only member', () => {
      renderView({ canWrite: false })
      expect(document.querySelector('[data-emergency-manual-currency]')).toBeNull()
    })
  })
})
