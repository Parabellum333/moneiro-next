import { useState } from 'react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { CsvMappingForm } from './CsvMappingForm'
import { COMMON_DATE_FORMATS } from '../parsers/dates'
import type { CsvMapping } from '../parsers/csv'

const createSpy = vi.fn().mockResolvedValue({})

vi.mock('@/features/finance/useFinance', () => ({
  useHousehold: () => ({ data: 'hh1' }),
}))
vi.mock('../useProfiles', () => ({
  useImportProfiles: () => ({ data: [] }),
  useCreateProfile: () => ({ mutateAsync: createSpy, isPending: false }),
  useUpdateProfile: () => ({ mutate: vi.fn() }),
  useArchiveProfile: () => ({ mutate: vi.fn() }),
  useRestoreProfile: () => ({ mutate: vi.fn() }),
}))
vi.mock('./SyncProfilesCard', () => ({ SyncProfilesCard: () => null }))

const CSV = 'Date,Description,Amount\n2026-07-23,Coffee,-12.50\n2026-07-24,Salary,1500'

const baseMapping: CsvMapping = {
  hasHeader: true,
  dateFormat: COMMON_DATE_FORMATS[0],
  signMode: 'signed',
  columns: { bookingDate: 0, description: 1, amount: 2 },
}

function Harness() {
  const [mapping, setMapping] = useState<CsvMapping>(baseMapping)
  return (
    <CsvMappingForm
      text={CSV}
      delimiter=","
      mapping={mapping}
      onChange={setMapping}
      accountId="acc1"
      onProfileApplied={() => {}}
      onBack={() => {}}
      onNext={() => {}}
    />
  )
}

describe('CsvMappingForm', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('en')
  })

  it('shows a signed amount column and hides debit/credit in signed mode', () => {
    render(<Harness />)
    expect(screen.getByText('Amount (signed)')).toBeInTheDocument()
    expect(screen.queryByText('Debit (out)')).not.toBeInTheDocument()
  })

  it('swaps to debit/credit columns when the sign mode changes', async () => {
    render(<Harness />)
    await userEvent.selectOptions(screen.getByLabelText('How the amount is expressed'), 'debit_credit')
    expect(screen.getByText('Debit (out)')).toBeInTheDocument()
    expect(screen.getByText('Credit (in)')).toBeInTheDocument()
    expect(screen.queryByText('Amount (signed)')).not.toBeInTheDocument()
  })

  it('saves a profile to the account with the current sign convention', async () => {
    createSpy.mockClear()
    render(<Harness />)
    await userEvent.type(screen.getByLabelText('Profile name'), 'My Bank')
    await userEvent.click(screen.getByRole('button', { name: 'Save profile' }))
    expect(createSpy).toHaveBeenCalledOnce()
    const arg = createSpy.mock.calls[0]![0]
    expect(arg.householdId).toBe('hh1')
    expect(arg.name).toBe('My Bank')
    expect(arg.config.signConvention).toBe('signed')
    expect(arg.config.columnMapping.amount).toBe('Amount')
  })
})
