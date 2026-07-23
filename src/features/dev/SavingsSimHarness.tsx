import { useState } from 'react'
import { SavingsSimulatorModal } from '@/features/planning/components/SavingsSimulatorModal'
import type { AccountView, SavingsDetailView } from '@/features/finance/model'

/**
 * Dev/e2e-only harness for the savings simulator (a presentational modal — pure
 * engines, no mutations). Not shipped in real production builds. Lets the e2e
 * verify independent contribution/compounding frequencies and the modal scroll.
 */
export function SavingsSimHarness() {
  const [open, setOpen] = useState(false)
  const account = { id: 'acc1', name: 'Savings', type: 'savings', currency: 'RON', balance: '10000' } as AccountView
  const detail = { apy: '5', rate_kind: 'APY', compounding: 'monthly', interest_method: 'compound' } as SavingsDetailView

  return (
    <div className="p-6">
      <h1 className="mb-4 text-xl font-semibold">Savings simulator harness</h1>
      <button
        type="button"
        data-testid="open-sim"
        onClick={() => setOpen(true)}
        className="min-h-touch rounded-md bg-primary px-4 py-2 text-primary-contrast"
      >
        Open simulator
      </button>
      <SavingsSimulatorModal open={open} onClose={() => setOpen(false)} account={account} detail={detail} />
    </div>
  )
}
