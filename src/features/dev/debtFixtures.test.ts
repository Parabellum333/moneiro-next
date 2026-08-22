import { describe, expect, it } from 'vitest'
import {
  DEBT_SCENARIOS,
  DEBT_SCENARIO_LABEL,
  debtFixtureFor,
  isDebtScenario,
  isDebtsTabScenario,
} from './debtFixtures'
import { DEBT_PAYMENTS_PAGE_LIMIT } from '@/features/planning/debtPagination'

/**
 * Premium 1.0 Gate 10-b — the preview fixtures are checked, not trusted.
 *
 * A fixture that quietly drifts out of shape produces a preview that looks
 * fine and proves nothing. These assert the properties an owner-review capture
 * depends on: every scenario resolves, no page exceeds the real page size, no
 * total is derived from a loaded page, and the states that must be mutually
 * exclusive really are.
 */
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/
const DECIMAL = /^-?\d+(\.\d+)?$/

describe('the scenario registry', () => {
  it('has a label for every scenario and no orphan labels', () => {
    expect(Object.keys(DEBT_SCENARIO_LABEL).sort()).toEqual([...DEBT_SCENARIOS].sort())
  })

  it('has no duplicate slugs', () => {
    expect(new Set(DEBT_SCENARIOS).size).toBe(DEBT_SCENARIOS.length)
  })

  it('covers both surfaces this gate overhauls', () => {
    const tabs = DEBT_SCENARIOS.filter(isDebtsTabScenario)
    const contracts = DEBT_SCENARIOS.filter((s) => !isDebtsTabScenario(s))
    expect(tabs.length).toBeGreaterThanOrEqual(10)
    expect(contracts.length).toBeGreaterThanOrEqual(10)
  })

  it('recognises its own slugs and nothing else', () => {
    for (const s of DEBT_SCENARIOS) expect(isDebtScenario(s)).toBe(true)
    expect(isDebtScenario('debts')).toBe(false)
    expect(isDebtScenario(undefined)).toBe(false)
    expect(isDebtScenario('transactions-page-1')).toBe(false)
  })
})

describe('every scenario resolves to a coherent fixture', () => {
  it.each([...DEBT_SCENARIOS])('%s', (scenario) => {
    const f = debtFixtureFor(scenario)
    expect(f.note.length).toBeGreaterThan(10)

    // Loading and error are mutually exclusive: a surface is never both.
    expect(f.isLoading && f.isError).toBe(false)

    if (f.kind === 'debts') {
      // A loading or failed list has nothing to show — showing rows anyway
      // would make the state unreachable in the capture.
      if (f.isLoading || f.isError) expect(f.debts).toEqual([])
      for (const card of f.debts) {
        expect(card.owed).toMatch(DECIMAL)
        expect(card.account.is_liability).toBe(true)
        // The payoff estimate exists exactly when it can be computed.
        expect(card.payoff !== null).toBe(Boolean(card.debt?.min_payment))
      }
    } else {
      if (f.isLoading || f.isError) expect(f.account).toBeNull()
      // Pending totals are never accompanied by a value.
      if (f.totalsLoading) expect(f.totals).toBeNull()
      if (f.totals) {
        for (const v of [
          f.totals.principalPaid,
          f.totals.interestPaid,
          f.totals.feePaid,
          f.totals.totalPaid,
          f.totals.principalPaidDebt,
        ]) {
          expect(v).toMatch(DECIMAL)
        }
        // A named source currency and a count of one go together, always.
        expect(f.totals.sourceCurrency !== null).toBe(f.totals.sourceCurrencyCount === 1)
      }
    }
  })
})

describe('no fixture page exceeds the real page size', () => {
  it.each([...DEBT_SCENARIOS])('%s', (scenario) => {
    const f = debtFixtureFor(scenario)
    const histories =
      f.kind === 'debts' ? Object.values(f.historyByAccount) : [f.history]
    for (const h of histories) {
      expect(h.payments.length).toBeLessThanOrEqual(DEBT_PAYMENTS_PAGE_LIMIT)
      // A loading or failed history has no rows to show.
      if (h.isLoading || h.isError) expect(h.payments).toEqual([])
      // Reversed payments appear only when the fixture asked for them —
      // `includeArchived` is the query's own flag, not a rendering choice.
      if (!h.includeArchived) {
        expect(h.payments.some((p) => p.is_archived)).toBe(false)
      }
      for (const p of h.payments) {
        expect(p.payment_date).toMatch(ISO_DAY)
        expect(p.total_source_amount).toMatch(DECIMAL)
        expect(typeof p.created_at).toBe('string')
      }
      const ids = h.payments.map((p) => p.id)
      expect(new Set(ids).size).toBe(ids.length)
    }
  })

  it.each([...DEBT_SCENARIOS])('%s: two debts never share a payment id', (scenario) => {
    // Found by the first capture run: five debt cards shared one counter, so
    // the page could not be checked for duplicates at all. Ids are namespaced
    // by debt account now, and this is what keeps them that way.
    const f = debtFixtureFor(scenario)
    if (f.kind !== 'debts') return
    const all = Object.values(f.historyByAccount).flatMap((h) => h.payments.map((p) => p.id))
    expect(new Set(all).size).toBe(all.length)
  })

  it.each([...DEBT_SCENARIOS])('%s: no two rows on screen look identical', (scenario) => {
    // A twenty-row page of identical rows is correct and useless. The owner
    // review has to be able to tell one payment from the next.
    const f = debtFixtureFor(scenario)
    const histories = f.kind === 'debts' ? Object.values(f.historyByAccount) : [f.history]
    const rendered = histories.flatMap((h) =>
      h.payments.map((p) =>
        [
          p.payment_date, p.total_source_amount, p.principal_source_amount,
          p.payment_kind,
          // A reversed row is struck through and badged, so it reads
          // differently even with the same figures.
          p.is_archived ? 'reversed' : 'active',
        ].join('|'),
      ),
    )
    expect(new Set(rendered).size).toBe(rendered.length)
  })
})

describe('the states an owner review has to see', () => {
  it('has a history page with a sentinel behind it, and one without', () => {
    const more = debtFixtureFor('debts-history-more')
    const end = debtFixtureFor('debts-history-end')
    if (more.kind !== 'debts' || end.kind !== 'debts') throw new Error('wrong kind')
    expect(more.historyByAccount['acc-loan']?.hasNextPage).toBe(true)
    expect(more.historyByAccount['acc-loan']?.payments).toHaveLength(DEBT_PAYMENTS_PAGE_LIMIT)
    expect(end.historyByAccount['acc-loan']?.hasNextPage).toBe(false)
  })

  it('separates a failed FIRST page from a failed NEXT page', () => {
    const first = debtFixtureFor('debts-history-error')
    const next = debtFixtureFor('debts-history-next-error')
    if (first.kind !== 'debts' || next.kind !== 'debts') throw new Error('wrong kind')
    expect(first.historyByAccount['acc-loan']?.isError).toBe(true)
    expect(first.historyByAccount['acc-loan']?.payments).toEqual([])
    expect(next.historyByAccount['acc-loan']?.isNextPageError).toBe(true)
    // The rows already loaded stay on screen — that is the whole distinction.
    expect(next.historyByAccount['acc-loan']?.payments.length).toBeGreaterThan(0)
  })

  it('has a debt whose payment does not cover its interest', () => {
    const f = debtFixtureFor('debts-below-interest')
    if (f.kind !== 'debts') throw new Error('wrong kind')
    expect(f.debts[0]?.payoff?.reason).toBe('payment_below_interest')
    expect(f.debts[0]?.payoff?.paysOff).toBe(false)
  })

  it('has a schedule long enough to need more than one increment', () => {
    const f = debtFixtureFor('debt-contract-long-schedule')
    if (f.kind !== 'contract') throw new Error('wrong kind')
    expect(f.contractual?.ok).toBe(true)
    if (f.contractual?.ok) expect(f.contractual.result.rows.length).toBe(360)
  })

  it('has a mixed-currency history that names no single currency', () => {
    const f = debtFixtureFor('debt-contract-mixed-currency')
    if (f.kind !== 'contract') throw new Error('wrong kind')
    expect(f.totals?.sourceCurrency).toBeNull()
    expect(f.totals?.sourceCurrencyCount).toBe(2)
    // And the rows really do span two currencies, or the scenario is a lie.
    expect(new Set(f.history.payments.map((p) => p.source_currency)).size).toBe(2)
  })

  it('separates a failed contract load from a missing account', () => {
    const failed = debtFixtureFor('debt-contract-error')
    const missing = debtFixtureFor('debt-contract-not-found')
    if (failed.kind !== 'contract' || missing.kind !== 'contract') throw new Error('wrong kind')
    expect(failed.isError).toBe(true)
    expect(missing.isError).toBe(false)
    expect(missing.account).toBeNull()
  })

  it('has reversed payments that are counted but never listed', () => {
    const f = debtFixtureFor('debts-history-reversed')
    if (f.kind !== 'debts') throw new Error('wrong kind')
    const h = f.historyByAccount['acc-loan']
    expect(h?.reversedCount).toBe(2)
    expect(h?.payments.some((p) => p.is_archived)).toBe(false)
  })
})
