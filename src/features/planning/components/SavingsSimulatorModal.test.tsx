import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { AccountView } from '@/features/finance/model'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

const mockUseProfileToday = vi.fn(() => '2026-07-10')
vi.mock('@/features/profile/useProfileToday', () => ({
  useProfileToday: () => mockUseProfileToday(),
}))

import { SavingsSimulatorModal } from './SavingsSimulatorModal'

const account: AccountView = {
  id: 'acc-1', name: 'Savings', type: 'savings', currency: 'RON', initial_balance: '0',
  institution: null, include_in_net_worth: true, is_liability: false,
  available_for_spending: true, is_archived: false, balance: '1000', overdraft_limit: null,
}

describe('SavingsSimulatorModal — Premium 1.0 Gate 1b', () => {
  beforeEach(() => {
    mockUseProfileToday.mockReset().mockReturnValue('2026-07-10')
  })

  it('defaults the simulation startDate to useProfileToday() (the household\'s own reporting day)', () => {
    mockUseProfileToday.mockReturnValue('2026-11-30')
    render(<SavingsSimulatorModal open onClose={vi.fn()} account={account} detail={null} />)
    expect(screen.getByLabelText('savings:savings.startDate')).toHaveValue('2026-11-30')
  })

  it('the default startDate is still fully editable — never records a transaction, so this is estimate-only', () => {
    render(<SavingsSimulatorModal open onClose={vi.fn()} account={account} detail={null} />)
    const input = screen.getByLabelText('savings:savings.startDate')
    expect(input).toHaveValue('2026-07-10')
    fireEvent.change(input, { target: { value: '2026-01-01' } })
    expect(input).toHaveValue('2026-01-01')
  })
})
