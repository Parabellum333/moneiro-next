import { useState } from 'react'
import { formatIsoDate } from '@/i18n/format'
import { RateChangeModal } from '@/features/planning/components/RateChangeModal'
import type { RateChangeSubmit } from '@/features/planning/components/RateChangeModal'

/**
 * Dev/e2e-only harness for the variable-rate change flow. Not shipped in real
 * production builds — routed only under import.meta.env.DEV or VITE_E2E. It keeps
 * an in-memory rate history so the flow (open → fill → validate → submit → appear
 * in history) can be exercised without auth or a database. A duplicate
 * effective_from rejects like the real unique constraint.
 */
export function RateChangeHarness() {
  const [open, setOpen] = useState(false)
  const [periods, setPeriods] = useState([
    { effective_from: '2026-01-15', annual_rate: '9.500000', source: 'contract' },
  ])

  const onSubmit = async (input: RateChangeSubmit) => {
    if (periods.some((p) => p.effective_from === input.effectiveFrom)) {
      throw { code: '23505', message: 'duplicate key value violates unique constraint "debt_rate_periods_uk"' }
    }
    setPeriods((prev) =>
      [
        ...prev,
        { effective_from: input.effectiveFrom, annual_rate: input.annualRate, source: input.source },
      ].sort((a, b) => (a.effective_from < b.effective_from ? -1 : 1)),
    )
  }

  return (
    <div className="p-6">
      <h1 className="mb-4 text-xl font-semibold">Rate change harness</h1>
      <button
        type="button"
        data-testid="open-rate-change"
        onClick={() => setOpen(true)}
        className="min-h-touch rounded-md bg-primary px-4 py-2 text-primary-contrast"
      >
        Add interest change
      </button>

      <ul data-testid="rate-list" className="mt-4 flex flex-col gap-1">
        {periods.map((p, i) => (
          <li key={i} data-testid="rate-row" className="rounded-md border border-border p-2 text-sm">
            {/* Dev-only mirror of RateHistorySection: a stored day renders localized, never raw. Fixed 'ro' matches the e2e runtime locale. */}
            {formatIsoDate(p.effective_from, 'ro')} · {p.annual_rate}% · {p.source}
          </li>
        ))}
      </ul>

      <RateChangeModal
        open={open}
        onClose={() => setOpen(false)}
        contractStartDate="2026-01-15"
        existingEffectiveFroms={periods.map((p) => p.effective_from)}
        onSubmit={onSubmit}
      />
    </div>
  )
}
