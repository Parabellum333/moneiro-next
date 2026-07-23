import { useState } from 'react'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { CsvMappingForm } from './CsvMappingForm'
import { loadProfiles } from '../mappingProfiles'
import { COMMON_DATE_FORMATS } from '../parsers/dates'
import type { CsvMapping } from '../parsers/csv'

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
    <CsvMappingForm text={CSV} delimiter="," mapping={mapping} onChange={setMapping} onBack={() => {}} onNext={() => {}} />
  )
}

describe('CsvMappingForm', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('en')
  })
  beforeEach(() => localStorage.clear())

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

  it('saves a mapping profile to local storage', async () => {
    render(<Harness />)
    await userEvent.type(screen.getByLabelText('Profile name'), 'My Bank')
    await userEvent.click(screen.getByRole('button', { name: 'Save profile' }))
    const profiles = loadProfiles()
    expect(profiles).toHaveLength(1)
    expect(profiles[0]!.name).toBe('My Bank')
    expect(profiles[0]!.mapping.signMode).toBe('signed')
  })
})
