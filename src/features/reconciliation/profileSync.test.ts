import { describe, expect, it } from 'vitest'
import { planProfileSync } from './profileSync'
import type { LocalProfileView, ServerProfileView } from './profileSync'
import type { ProfileConfig } from './profileMapping'

function cfg(over: Partial<ProfileConfig> = {}): ProfileConfig {
  return {
    delimiter: ',',
    encoding: 'utf-8',
    hasHeader: true,
    dateFormat: 'YYYY-MM-DD',
    decimalSeparator: '.',
    thousandsSeparator: null,
    signConvention: 'signed',
    columnMapping: { bookingDate: 'Date', amount: 'Amount' },
    ...over,
  }
}

const local = (id: string, name: string, over?: Partial<ProfileConfig>): LocalProfileView => ({ id, name, config: cfg(over) })
const server = (name: string, over?: Partial<ProfileConfig>): ServerProfileView => ({ name, config: cfg(over) })

describe('planProfileSync', () => {
  it('creates local profiles not present on the server', () => {
    const plan = planProfileSync([local('1', 'BCR'), local('2', 'ING', { signConvention: 'debit_credit' })], [])
    expect(plan.toCreate.map((p) => p.name)).toEqual(['BCR', 'ING'])
    expect(plan.duplicates).toEqual([])
  })

  it('skips a local profile whose NAME already exists on the server', () => {
    const plan = planProfileSync([local('1', 'BCR', { signConvention: 'debit_credit' })], [server('bcr')])
    expect(plan.toCreate).toEqual([])
    expect(plan.duplicates.map((p) => p.id)).toEqual(['1'])
  })

  it('skips a local profile whose CONFIGURATION already exists on the server', () => {
    const plan = planProfileSync([local('1', 'Different name')], [server('Server name')])
    expect(plan.toCreate).toEqual([])
    expect(plan.duplicates.map((p) => p.id)).toEqual(['1'])
  })

  it('collapses duplicates within the local set', () => {
    const plan = planProfileSync([local('1', 'A'), local('2', 'B')], [])
    // Same config signature (name differs) → only the first is created.
    expect(plan.toCreate.map((p) => p.id)).toEqual(['1'])
    expect(plan.duplicates.map((p) => p.id)).toEqual(['2'])
  })
})
